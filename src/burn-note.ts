#!/usr/bin/env node
// burn-note: a one-time, self-expiring secret link backed by a 1Claw vault share.
import { createClient } from "@1claw/sdk";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const BASE = process.env.ONECLAW_BASE_URL || "https://api.1claw.co";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const MAX_TTL_MS = 7 * 24 * 3600_000;

type Res<T> = { data: T | null; error: { message: string; detail?: string } | null; meta?: { status?: number } };
type Client = ReturnType<typeof createClient>;
type Share = { id: string; secret_path?: string; access_count?: number; max_access_count?: number; expires_at: string; is_expired?: boolean };

function ok<T>(res: Res<T>, what: string): T {
  if (!res.error && res.data !== null) return res.data;
  const status = res.meta?.status;
  if (status === 402) throw new Error(`${what}: HTTP 402 (quota or payment). Stopping, do not retry.`);
  throw new Error(`${what}: ${status ? `HTTP ${status} - ` : ""}${res.error?.detail || res.error?.message || "no data"}`);
}

/** "30m" | "1h" | "2d" -> milliseconds, between 1 minute and 7 days. */
export function parseTtl(s: string): number {
  const m = /^(\d+)([mhd])$/.exec(s.trim());
  const ms = m ? Number(m[1]) * { m: 60_000, h: 3600_000, d: 86400_000 }[m[2] as "m" | "h" | "d"] : NaN;
  if (!(ms >= 60_000 && ms <= MAX_TTL_MS)) throw new Error(`bad --ttl "${s}": use e.g. 30m, 1h, 2d (1m to 7d)`);
  return ms;
}

/** Accepts a share URL or a bare share ID and returns the ID. */
export function shareIdFrom(input: string): string {
  const id = UUID.exec(input)?.[0];
  if (!id) throw new Error("not a burn-note link or share ID");
  return id.toLowerCase();
}

export async function send(client: Client, vaultId: string, value: string, opts: { ttlMs: number; views: number }) {
  if (!value) throw new Error("empty secret");
  if (!(Number.isInteger(opts.views) && opts.views >= 1 && opts.views <= 10)) throw new Error("--views must be 1 to 10");
  const expires_at = new Date(Date.now() + opts.ttlMs).toISOString();
  const path = `notes/${randomUUID()}`;
  // The stored secret expires with the link, so nothing outlives the note.
  const secret = ok(await client.secrets.set(vaultId, path, value, { type: "password", expires_at }), "store note");
  const share = await client.sharing.create(secret.id, { recipient_type: "anyone_with_link", expires_at, max_access_count: opts.views });
  if (share.error) await client.secrets.delete(vaultId, path); // no orphaned secret if sharing fails
  const s = ok(share, "create share link");
  return { id: s.id, url: s.share_url, expires_at: s.expires_at, views: s.max_access_count };
}

/** Public read: no 1Claw account needed. Once the note is burned or expired, 1Claw refuses and `gone` says why. */
export async function open(input: string, fetchFn: typeof fetch = fetch): Promise<{ value: string } | { gone: string }> {
  const res = await fetchFn(`${BASE}/v1/share/${shareIdFrom(input)}`);
  const body = await res.json().catch(() => ({}));
  if (res.ok) return { value: body.value };
  if (res.status === 402) throw new Error("open: HTTP 402 (quota or payment). Stopping, do not retry.");
  if (res.status === 429) throw new Error("open: HTTP 429 - share locked or rate limited");
  // Live API: a used-up link is 403 "Share link access limit reached"; the docs list 404/410.
  if ([403, 404, 410].includes(res.status)) return { gone: `HTTP ${res.status}${body.detail ? ` - ${body.detail}` : ""}` };
  throw new Error(`open: HTTP ${res.status}`);
}

export async function list(client: Client): Promise<Share[]> {
  return (ok(await client.sharing.listOutbound(), "list shares").shares ?? []) as Share[];
}

/** Kills the link and deletes the stored note. */
export async function revoke(client: Client, vaultId: string, input: string) {
  const id = shareIdFrom(input);
  const path = (await list(client)).find((s) => s.id === id)?.secret_path;
  if (!path?.startsWith("notes/")) throw new Error("no burn-note share with that ID");
  const res = await client.sharing.revoke(id);
  if (res.error) ok(res, "revoke share");
  await client.secrets.delete(vaultId, path);
}

async function readSecret(): Promise<string> {
  if (!process.stdin.isTTY) {
    let s = "";
    for await (const chunk of process.stdin) s += chunk;
    return s.replace(/\r?\n$/, "");
  }
  process.stdout.write("Secret (input hidden): ");
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  (rl as unknown as { _writeToOutput: () => void })._writeToOutput = () => {}; // no echo of typed characters
  const v = await rl.question("");
  rl.close();
  process.stdout.write("\n");
  return v;
}

async function connect() {
  const apiKey = process.env.ONECLAW_AGENT_API_KEY;
  if (!apiKey) throw new Error("set ONECLAW_AGENT_API_KEY (see .env.example)");
  const client = createClient({ baseUrl: BASE, apiKey });
  const vaultId = process.env.ONECLAW_VAULT_ID || ok(await client.vault.list(), "list vaults").vaults[0]?.id;
  if (!vaultId) throw new Error("the agent can see no vault: set ONECLAW_VAULT_ID");
  return { client, vaultId };
}

function flag(args: string[], name: string, def: string): string {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
}

const USAGE = `usage:
  burn-note send [--ttl 1h] [--views 1]   reads the secret from a hidden prompt (or stdin), prints a link
  burn-note open <link|id>               prints the secret once; afterwards 1Claw refuses it
  burn-note list                         your links: views used, expiry, status
  burn-note revoke <link|id>             kills a link early and deletes the note`;

async function main(argv: string[]) {
  const [cmd, ...args] = argv;
  if (cmd === "open" && args[0]) {
    const note = await open(args[0]);
    if ("gone" in note) {
      console.error(`This note is gone: already read, revoked or expired. 1Claw says: ${note.gone}`);
      process.exitCode = 2;
    } else console.log(note.value);
  } else if (cmd === "send") {
    const ttlMs = parseTtl(flag(args, "--ttl", "1h"));
    const views = Number(flag(args, "--views", "1"));
    const { client, vaultId } = await connect();
    const note = await send(client, vaultId, await readSecret(), { ttlMs, views });
    console.log(`Link (${note.views} view${note.views > 1 ? "s" : ""}, expires ${note.expires_at}):\n  ${note.url}`);
    console.log(`Or in a terminal: burn-note open ${note.id}`);
  } else if (cmd === "list") {
    const { client } = await connect();
    const rows = await list(client);
    for (const s of rows) {
      const used = s.max_access_count && (s.access_count ?? 0) >= s.max_access_count;
      const status = used ? "burned" : s.is_expired ? "expired" : "live";
      console.log(`${s.id}  ${s.access_count ?? 0}/${s.max_access_count ?? "∞"} views  ${status.padEnd(7)}  expires ${s.expires_at}`);
    }
    if (!rows.length) console.log("no links yet");
  } else if (cmd === "revoke" && args[0]) {
    const { client, vaultId } = await connect();
    await revoke(client, vaultId, args[0]);
    console.log("Revoked: the link is dead and the note is deleted.");
  } else {
    console.log(USAGE);
    process.exitCode = cmd ? 1 : 0;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === (await import("node:fs")).realpathSync(process.argv[1])) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`burn-note: ${e.message}`);
    process.exit(1);
  });
}
