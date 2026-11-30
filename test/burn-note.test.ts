import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTtl, shareIdFrom, send, open, revoke } from "../src/burn-note.ts";

const ID = "3f2a9c1e-1b2c-4d5e-8f90-a1b2c3d4e5f6";
const ok = (data: unknown) => ({ data, error: null, meta: { status: 200 } });
const err = (status: number, detail = "nope") => ({ data: null, error: { message: "error", detail }, meta: { status } });

// A fake SDK client that records calls; any method can be overridden.
function fakeClient(over: Record<string, unknown> = {}) {
  const calls: Record<string, unknown[][]> = {};
  const rec = (name: string, result: unknown) => async (...args: unknown[]) => {
    (calls[name] ??= []).push(args);
    return typeof result === "function" ? result(...args) : result;
  };
  const client = {
    secrets: {
      set: rec("set", over.set ?? ok({ id: "secret-1" })),
      delete: rec("delete", ok(null)),
    },
    sharing: {
      create: rec("create", over.create ?? ((_id: string, o: { expires_at: string; max_access_count: number }) =>
        ok({ id: ID, share_url: `https://1claw.co/share/${ID}`, expires_at: o.expires_at, max_access_count: o.max_access_count }))),
      listOutbound: rec("listOutbound", over.listOutbound ?? ok({ shares: [{ id: ID, secret_path: "notes/abc", expires_at: "x" }] })),
      revoke: rec("revoke", over.revoke ?? { data: undefined, error: null, meta: { status: 204 } }),
    },
  };
  return { client: client as never, calls };
}

test("parseTtl accepts m/h/d within 1m..7d and rejects the rest", () => {
  assert.equal(parseTtl("30m"), 1_800_000);
  assert.equal(parseTtl("1h"), 3_600_000);
  assert.equal(parseTtl("7d"), 604_800_000);
  for (const bad of ["0m", "8d", "1w", "", "1.5h", "-1h"]) assert.throws(() => parseTtl(bad), /bad --ttl/);
});

test("shareIdFrom takes a link or a bare ID, rejects junk", () => {
  assert.equal(shareIdFrom(`https://1claw.co/share/${ID.toUpperCase()}?x=1`), ID);
  assert.equal(shareIdFrom(ID), ID);
  assert.throws(() => shareIdFrom("../../v1/vaults"), /not a burn-note link/);
});

test("send stores the note under notes/ and shares it once, expiring together", async () => {
  const { client, calls } = fakeClient();
  const note = await send(client, "vault-1", "hunter2", { ttlMs: 3_600_000, views: 1 });
  const [vault, path, value, opts] = calls.set[0] as [string, string, string, { type: string; expires_at: string }];
  assert.equal(vault, "vault-1");
  assert.match(path, /^notes\/[0-9a-f-]{36}$/);
  assert.equal(value, "hunter2");
  assert.equal(opts.type, "password");
  const [secretId, share] = calls.create[0] as [string, Record<string, unknown>];
  assert.equal(secretId, "secret-1");
  assert.deepEqual(share, { recipient_type: "anyone_with_link", expires_at: opts.expires_at, max_access_count: 1 });
  assert.equal(note.url, `https://1claw.co/share/${ID}`);
  assert.ok(Math.abs(Date.parse(opts.expires_at) - Date.now() - 3_600_000) < 5_000);
});

test("send deletes the stored note if the share cannot be created", async () => {
  const { client, calls } = fakeClient({ create: err(429, "too many shares") });
  await assert.rejects(send(client, "v", "s", { ttlMs: 60_000, views: 1 }), /HTTP 429 - too many shares/);
  assert.equal(calls.delete.length, 1);
});

test("send validates input and stops on 402", async () => {
  await assert.rejects(send(fakeClient().client, "v", "", { ttlMs: 60_000, views: 1 }), /empty secret/);
  await assert.rejects(send(fakeClient().client, "v", "s", { ttlMs: 60_000, views: 11 }), /--views/);
  await assert.rejects(send(fakeClient({ set: err(402) }).client, "v", "s", { ttlMs: 60_000, views: 1 }), /402.*do not retry/);
});

test("open returns the value, then 1Claw's refusal once the note is burned", async () => {
  const urls: string[] = [];
  const reply = (status: number, body?: unknown) => (async (u: string) => {
    urls.push(u);
    return new Response(body ? JSON.stringify(body) : null, { status });
  }) as typeof fetch;
  assert.deepEqual(await open(ID, reply(200, { value: "hunter2", access_count: 1 })), { value: "hunter2" });
  assert.equal(urls[0], `https://api.1claw.co/v1/share/${ID}`);
  assert.deepEqual(await open(ID, reply(403, { detail: "Share link access limit reached" })), { gone: "HTTP 403 - Share link access limit reached" });
  assert.deepEqual(await open(ID, reply(410)), { gone: "HTTP 410" });
  assert.deepEqual(await open(ID, reply(404)), { gone: "HTTP 404" });
  await assert.rejects(open(ID, reply(402)), /402/);
  await assert.rejects(open(ID, reply(429)), /locked/);
  await assert.rejects(open(ID, reply(500)), /HTTP 500/);
});

test("revoke kills the share and deletes its note; refuses unknown IDs", async () => {
  const { client, calls } = fakeClient();
  await revoke(client, "vault-1", `https://1claw.co/share/${ID}`);
  assert.deepEqual(calls.revoke[0], [ID]);
  assert.deepEqual(calls.delete[0], ["vault-1", "notes/abc"]);
  const other = fakeClient({ listOutbound: ok({ shares: [] }) });
  await assert.rejects(revoke(other.client, "v", ID), /no burn-note share/);
  assert.equal(other.calls.revoke, undefined);
});
