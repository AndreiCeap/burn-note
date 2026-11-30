// Live check against the real 1Claw API: ONECLAW_SMOKE=1 node --env-file=.env --test test/smoke.test.ts
// Cost: about 5 API calls and 1 share.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@1claw/sdk";
import { send, open } from "../src/burn-note.ts";

test("smoke: a 1-view note opens once, then 1Claw refuses it", { skip: process.env.ONECLAW_SMOKE !== "1" }, async () => {
  const client = createClient({ baseUrl: process.env.ONECLAW_BASE_URL || "https://api.1claw.co", apiKey: process.env.ONECLAW_AGENT_API_KEY });
  const vaultId = process.env.ONECLAW_VAULT_ID!;
  const value = `smoke-${crypto.randomUUID()}`;
  const note = await send(client, vaultId, value, { ttlMs: 5 * 60_000, views: 1 });
  assert.deepEqual(await open(note.id), { value });
  assert.ok("gone" in (await open(note.id)));
});
