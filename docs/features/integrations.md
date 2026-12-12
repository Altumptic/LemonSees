# Integrations

Integrations are optional. LemonSees works fully without any of them. Nothing is configured by default, and nothing is sent anywhere until the analyst adds an integration and enables it (Integrations page). This document is the source for the in-app outbound-destinations inventory (Privacy page, `GET /api/security/outbound`); the inventory lists every enabled integration with its destination **host** (never the path or a key, because webhook URLs contain secrets).

Code: `server/integrations.js` (catalog, senders, Wazuh reader), `server/extensions.js` (routes, 5-minute Wazuh poll), `test/integrations.test.js` (mock-server tests).

## Common rules

- **Secrets** (`apiKey`, `token`, `password`, `secret`, `webhookUrl`, `routingKey`) are stored sealed in the vault (`integrations.json`), returned to the UI only as `••••••`, and a masked value sent back keeps the stored one. Error messages shown in the UI or written to status have all configured secret values removed (`redact`), even if the remote server echoes them back.
- **Transport**: every HTTP request goes through `netFetch`, so the configured proxy / Tor and the kill switch apply: with a proxy set and unreachable, the request fails instead of going direct (tested). Exception: **Syslog (CEF)** opens plain UDP/TCP/TLS sockets itself and does **not** use the proxy or the kill switch. Do not rely on the proxy for syslog traffic.
- **"Allow self-signed certificate"** (`insecure`) disables TLS verification for that one integration. It is honoured only when no proxy is configured. Default: off.
- **Limits**: 15 s timeout per request; responses are read with a size cap (1 MiB; 8 MiB for Wazuh) and are aborted when exceeded; Wazuh requests do not follow redirects (so the `Authorization` header cannot be forwarded to another host); ntfy and Matrix do not follow redirects either.
- **Events** forwarded by outbound integrations: `incident`, `downtime`, `fim`, filtered by the integration's minimum severity. The **Test** button sends one test event regardless of filters.
- URLs for Wazuh, ntfy and Matrix must be `http(s)`, must not contain `user:pass@`, and are validated when saved.

## Outbound integrations (events leave the machine)

What each one sends is the event: severity, kind, title, text (incident detail), host name, timestamp. Incident text can contain IP addresses and user names seen in logs.

| Integration | Fields | Destination host(s) | Notes |
|---|---|---|---|
| Datadog | `site`, `apiKey`, `tags` | `api.<site>`, `http-intake.logs.<site>` | Events API and Logs intake. |
| Slack | `webhookUrl` | host of the webhook URL | Incoming Webhook. |
| Microsoft Teams | `webhookUrl` | host of the webhook URL | MessageCard. |
| Telegram | `token`, `chatId` | `api.telegram.org` | Bot token is part of the request URL (Telegram's API design). |
| Webhook (HMAC) | `url`, `secret` | host of `url` | JSON POST, `X-LemonSees-Signature: sha256=<hmac>` when a secret is set. |
| Splunk HEC | `url`, `token`, `index`, `insecure` | host of `url` | |
| Elastic / OpenSearch | `url`, `index`, `apiKey`, `insecure` | host of `url` | One document per event. |
| Syslog (CEF) | `host`, `port`, `protocol` | `host:port` (udp / tcp / tls) | Bypasses the proxy (see above). |
| PagerDuty | `routingKey` | `events.pagerduty.com` | Events API v2. |
| **ntfy** | `url`, `token` (optional), `insecure` | host of `url` | See below. |
| **Matrix** | `homeserver`, `roomId`, `token`, `insecure` | host of `homeserver` | See below. |

### ntfy

Self-hostable push notifications. `url` is the full topic URL, for example `https://ntfy.example.com/lemonsees`. LemonSees publishes as JSON to the **server root** (`POST https://ntfy.example.com/`) with `topic`, `title`, `message`, `priority` and `tags` (ntfy "Publish as JSON"), so non-ASCII text is not squeezed into HTTP headers. `token` is an optional ntfy access token sent as `Authorization: Bearer <token>`.

- Priority: critical 5, high 4, medium 3, low 2, info 1. Tags: `lemonsees` and the severity.
- ntfy's message limit is 4096 bytes (longer text becomes an attachment); LemonSees cuts the message at 3500 bytes on a character boundary.
- **What leaves the machine**: title, text and host name, to the ntfy server you choose. The public `ntfy.sh` is a third-party service; a self-hosted server keeps the data on your network. The topic name acts as a shared secret on servers without access control: use a long random topic or an access token.

### Matrix

Posts an `m.text` message into one room through the Client-Server API: `PUT {homeserver}/_matrix/client/v3/rooms/{roomId}/send/m.room.message/{txnId}` with `Authorization: Bearer <access token>`. `roomId` must be a room **ID** (`!abc:example.org`), not an alias. `txnId` is a fresh UUID per event. The token is sent in the header only, never in the URL. Messages are cut at 8000 bytes (the Matrix event limit is 65536 bytes).

- LemonSees does not do end-to-end encryption: the message is sent in clear to the homeserver. Operators of the homeserver can read messages in unencrypted rooms. Use a room and a bot account you control.
- **What leaves the machine**: title, text and host name, to the homeserver you choose.

## Inbound integration: Wazuh (read-only)

LemonSees reads from an existing Wazuh. It never changes Wazuh: no agent restart, no rule or group change, no active response, no writes. This is a reader, not a replacement and not a Wazuh-compatible product; no equivalence is claimed.

| Field | Meaning |
|---|---|
| `apiUrl` | Wazuh server API, for example `https://manager:55000` |
| `user`, `password` | API user (give it the least privilege that allows listing agents; not verified per role) |
| `indexerUrl` (optional) | Wazuh indexer, for example `https://indexer:9200` |
| `indexerUser`, `secret` | Indexer credentials; if empty, `user` / `password` are used |
| `minLevel` | Minimum rule level for alerts, 1 to 15 (default 7) |
| `insecure` | Accept a self-signed certificate (Wazuh installs with self-signed certificates by default) |

What is called (only towards the hosts you entered):

1. `POST {apiUrl}/security/user/authenticate?raw=true` with HTTP Basic credentials. With `raw=true` the body is the JWT; the JSON form (`data.token`) is also accepted. This is a login, not a data change. The token lives `auth_token_exp_timeout` seconds (default 900 per the Wazuh API spec); every import takes a fresh token, and an import takes seconds.
2. `GET {apiUrl}/agents?limit=500&offset=N&sort=id&select=id,name,ip,status,os.name,os.version,version,lastKeepAlive,group`, repeated with `offset` until `total_affected_items` is reached. Wazuh defaults to `limit=500` (maximum 100000, 500 recommended), so fleets over 500 agents are paged. LemonSees imports at most 20000 agents per run and marks the result `truncated` beyond that (up to 40 requests per run; the Wazuh API rate limit is 300 requests per minute by default).
3. If `indexerUrl` is set: `POST {indexerUrl}/wazuh-alerts-*/_search` (HTTP Basic), size 200, last 24 hours, `rule.level >= minLevel`, sorted by `timestamp` descending. Fields read: `timestamp`, `rule.level`, `rule.id`, `rule.description`, `rule.mitre.id`, `rule.mitre.tactic`, `agent.id`, `agent.name`, `agent.ip`, `data.srcip`, `full_log` (cut at 400 characters).

Behaviour:

- Runs every 5 minutes (first run 20 s after start) for enabled Wazuh integrations, and when you press Test or Refresh. Data is kept in memory only (Wazuh page); it is not written to disk.
- Alerts with level 12 or higher create a LemonSees incident once per Wazuh alert id (the de-duplication set is capped at 5000 ids).
- Missing or malformed fields become empty values; a response that is not JSON, has an unexpected shape, is larger than 8 MiB, or returns an HTTP error is reported as an error (status on the integration) and imports nothing from that call.
- **Severity mapping** is LemonSees' own (Wazuh has levels, not severity names): level 13 to 15 critical, 10 to 12 high, 7 to 9 medium, 4 to 6 low, 0 to 3 info. The Wazuh level scale is documented under Ruleset, Rules classification (documentation.wazuh.com).
- **What leaves the machine**: only credentials to your own Wazuh hosts. Nothing is sent to third parties.

Not verified against a live Wazuh in this repository: behaviour was checked against the published API spec (v4.9) and the index template, and with the mock servers in `test/integrations.test.js`. Version differences (for example, indexer field mappings on other 4.x releases) have not been tested.

## Adding an integration

1. Add an entry to `CATALOG` in `server/integrations.js` (and the same entry in `src/lib/demoExt.ts` and the `IntegrationType` union in `src/lib/types.ts`).
2. Add a sender to `SENDERS` that uses `http()` (never raw `fetch`), passes `secrets`, and validates URLs with `assertHttpUrl`.
3. Add it to `integrationDestinations` (host only) and to the table above. `test/integrations.test.js` fails if a catalog type has no inventory entry.
4. Add UI labels (`src/pages/Integrations.tsx`) and EN and PL strings in `src/lib/i18n.ts`.
5. Add tests against a local mock server, including a test that a server echoing the credentials does not leak them.
