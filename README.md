# burn-note

> **Threat:** a password pasted in chat stays readable forever. **Result:** a 1Claw share that opens once, then 1Claw itself refuses.

**Send a password as a link that works once.** The secret goes into a [1Claw](https://1claw.co) vault, and 1Claw's
sharing API hands out a link that allows **one view** and **expires in an hour**. On the second open, 1Claw itself refuses.
Nothing is pasted into Slack, nothing lingers in chat history, and the recipient needs no account.

![burn-note demo: a one-view link is sent, opened once, then refused by 1Claw](docs/demo.gif)

```
$ echo "db-pass: correct-horse-battery" | burn-note send --ttl 1h
Link (1 view, expires 2026-11-30T18:16:51.118Z):
  https://api.1claw.co/v1/share/ec4dcd3b-ea99-4b23-8ffb-1a4e6debe279
Or in a terminal: burn-note open ec4dcd3b-ea99-4b23-8ffb-1a4e6debe279

$ burn-note open ec4dcd3b-ea99-4b23-8ffb-1a4e6debe279
db-pass: correct-horse-battery

$ burn-note open ec4dcd3b-ea99-4b23-8ffb-1a4e6debe279
This note is gone: already read, revoked or expired. 1Claw says: HTTP 403 - Share link access limit reached

$ burn-note revoke fc0309bb-30bc-4f13-ba41-9316021616a5
Revoked: the link is dead and the note is deleted.
$ burn-note open fc0309bb-30bc-4f13-ba41-9316021616a5
This note is gone: already read, revoked or expired. 1Claw says: HTTP 404 - Share link not found or expired

$ burn-note list
ec4dcd3b-ea99-4b23-8ffb-1a4e6debe279  1/1 views  burned   expires 2026-11-30T18:16:51.118Z
```

(Real output from the live API. The demo values are dummies.)

## How 1Claw is used

| What | File | 1Claw endpoint |
|---|---|---|
| Scoped agent: read/write/delete on `notes/**` only, one vault, 5-minute tokens | setup below | `POST /v1/auth/agent-token`, path policy |
| Store the note; the stored secret expires with the link | `src/burn-note.ts` `send()` | `PUT /v1/vaults/:id/secrets/notes/<uuid>` with `expires_at` |
| One-time link | `src/burn-note.ts` `send()` | `POST /v1/secrets/:id/share` with `anyone_with_link`, `max_access_count`, `expires_at` |
| Open with no account; 1Claw enforces the view limit | `src/burn-note.ts` `open()` | public `GET /v1/share/:id` (403 once used up, 404 once revoked or expired) |
| See your links and their views | `src/burn-note.ts` `list()` | `GET /v1/shares/outbound` |
| Kill a link early and delete the note | `src/burn-note.ts` `revoke()` | `DELETE /v1/share/:id`, `DELETE /v1/vaults/:id/secrets/*` |

The view counting and expiry happen inside 1Claw, not in this CLI, so a recipient can't get around them by using `curl`.

## Usage

```
burn-note send [--ttl 1h] [--views 1]   reads the secret from a hidden prompt (or stdin), prints a link
burn-note open <link|id>               prints the secret once; afterwards 1Claw refuses it
burn-note list                         your links: views used, expiry, status
burn-note revoke <link|id>             kills a link early and deletes the note
```

- `--ttl` takes `30m`, `1h` or `2d` (1 minute to 7 days). `--views` takes 1 to 10.
- The secret is never taken from the command line, so it doesn't end up in shell history.
- The recipient can open the link in a browser or with `curl`, or use `burn-note open`. Opening needs no key.

## Setup

Node 22.18+ (it runs the `.ts` files directly).

```bash
npm install
# As the human owner (1claw login), create a vault and a scoped agent:
1claw vault create burn-note                                  # note the vault ID
1claw agent create burn-note --token-ttl 300 --vault-ids <vault-id>   # prints the agent ID and its ocv_ key once
1claw policy create --vault <vault-id> --principal-type agent --principal-id <agent-id> \
  --path 'notes/**' --permissions read,write,delete
cp .env.example .env    # paste the agent key and vault ID
npm run burn-note -- send
```

`1claw agent create` also gives a new agent a default policy in your `default` vault. Delete it
(`1claw policy list --vault <default-vault-id>`, then `1claw policy delete`) so the agent can only reach `notes/**`.

## Tests

- `npm test`: unit tests with a mocked 1Claw client and `fetch`. No network.
- `npm run smoke`: one live check against the real API (sends a 1-view note, opens it twice, expects the refusal). About 5 API calls and 1 share.
