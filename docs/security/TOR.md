# Tor, concealment and network privacy

`TOR-CAPABLE` and `FAIL-CLOSED` in Strata terms. What it does, and what it does not.

## Route Glinko through Tor (outbound)

*Settings → Security & network*: proxy type SOCKS5, host `127.0.0.1`, port `9050` (Tor daemon) or `9150` (Tor Browser).
Leave the kill switch **on** (default). Choosing one of the two Tor presets also turns **Only through a proxy** on, but only
when Tor was not already set and SSH and outbound requests go through the proxy. Otherwise (Tor set up earlier, or a port of
your own) turn it on yourself, best before you add the first server. Then:

- SSH to your servers, the update check, geo-IP, uptime monitors, HTTP integrations and TCP/TLS syslog all go through the proxy.
- Hostnames are sent to the proxy as names (SOCKS5 address type 3), so this machine does not resolve your servers' names.
- If Tor is down, connections fail. There is no clearnet fallback for HTTP, syslog or SSH with the kill switch on.
- UDP syslog cannot go through Tor or a SOCKS5/HTTP proxy. While the proxy is active it is refused with an error; use TCP or TLS.
- `.onion` addresses are never tried directly: without a proxy the connection fails before any name lookup.
- Restoring a backup keeps the proxy already set on this computer, and a proxy or bastion of a single server together with
  the kill switch. Where this computer's proxy carries SSH, per-server proxies from the backup are not taken. Where only
  single servers have proxies here, or only **Only through a proxy** is on, a proxy in the backup is added.
- Your settings win also when they send SSH direct: with *SSH through proxy* off, servers from the backup that have no
  proxy of their own are reached directly, like the others.
- Glinko does not read `HTTP_PROXY`. If you start Node with its own environment proxy (`NODE_USE_ENV_PROXY=1`), web
  requests that would otherwise go direct still use it. SSH, syslog and integrations with certificate checking turned off
  do not. The kill switch knows nothing about that proxy.
- A redirect to a `.onion` name is checked the same way as the address you entered.
- If your whole system already goes through Tor (Tails, Whonix, a transparent proxy), still set the SOCKS proxy for `.onion`
  addresses.
- Not hidden by Tor: what you type as a user name, the SSH key you offer (a default personal key links your servers to each
  other), and the language of comments inside the read-only scripts.

### Stream isolation

For every target host Glinko sends its own SOCKS5 username (`lsiso-` plus 16 hex characters of an HMAC of the host name
under a random key that lives only in the process memory) and a constant password. Tor's `IsolateSOCKSAuth` (on by default)
puts streams with different SOCKS credentials on different circuits, so two of your servers are not carried by one
circuit, and the identifiers change on every restart. If you set a proxy login yourself, it is used as given and there is no
per-host isolation. For a non-Tor SOCKS5 proxy that rejects unknown logins, turn *Separate circuit per host* off in
*Settings → Privacy* (`isolateStreams` in the API). HTTP CONNECT proxies get no isolation. Circuits are not isolated by
destination port: one host, one circuit.

### Seeding from the environment (Docker, headless)

`GLINKO_SOCKS5=host:port` (optional `socks5://` or `socks5h://` prefix, IPv6 as `[::1]:9050`) sets the proxy at start and
turns the kill switch, "Only through a proxy", "SSH through proxy" and "outbound through proxy" on. These fields are then locked: `PUT /api/network`
keeps them, the UI shows them as managed by the environment, and a malformed value stops the engine at start instead of
running unprotected. The start is written to the audit log (`network.env`).

## Docker Compose

Three files, used together:

| Command | Result |
|---|---|
| `docker compose up -d` | engine on `127.0.0.1:5199`, direct network |
| `docker compose -f docker-compose.yml -f docker-compose.tor.yml up -d --build` | adds the `tor` sidecar, sets `GLINKO_SOCKS5=tor:9050`, publishes the UI as a v3 onion service |
| `... -f docker-compose.tor-strict.yml` | the engine joins only an `internal` network with the Tor sidecar: no route to the internet, no published port. The UI is reachable only through the onion address (Compose 2.24+ for `!reset`) |

Without the strict file the engine container still has a normal network route; the protection is the application-level kill
switch (tested), not the network. With the strict file the network enforces it too.

### Onion service (inbound)

```bash
echo "GLINKO_TOKEN=$(openssl rand -hex 24)" > .env
docker compose -f docker-compose.yml -f docker-compose.tor.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.tor.yml exec tor cat /var/lib/tor/lemonsees/hostname   # xxxxxxxx.onion
```

Then add the hostname to `GLINKO_ALLOWED_HOSTS` in `.env` and run the same `up -d`. Without it the Host check rejects the
request: that is the DNS-rebinding guard working. Sign in with the token. Plain HTTP over an onion service is end-to-end
encrypted by Tor, but the token still travels to the service: use a long random one.

Back up the `tor-data` volume to keep the same address; delete it to get a new one.

### Optional client authorization (v3)

`HiddenServiceAuthorizeClient` is the v2 mechanism and is not used. For v3 services Tor reads one line per client from
`<HiddenServiceDir>/authorized_clients/<name>.auth`: `descriptor:x25519:<base32 public key>` (as documented by the Tor Project,
"Client Authorization"). Put those files in `deploy/tor/authorized_clients/` (or set `GLINKO_ONION_CLIENTS` to another
directory); it is mounted read-only, and `deploy/tor/entrypoint.sh` copies only well-formed lines into the hidden-service
directory with the private permissions Tor requires, then starts Tor. Restart the `tor` container to apply; deleting a file revokes
that client after the restart. The client keeps the private half (`ClientOnionAuthDir`, or the Tor Browser key prompt). Without
the key the service cannot be reached at all.

### torrc hardening

`ClientOnly 1` (never a relay or directory mirror), `SocksPolicy` accepts only private ranges and rejects the rest, the SOCKS port is
not published to the host, no `ControlPort`, no `HiddenServiceSingleHopMode`/`HiddenServiceNonAnonymousMode` (those give up the
server's anonymity for speed), `AvoidDiskWrites 1`, logs to stderr only. Entry guards keep Tor's defaults.

## Findings: every outbound path

Audit of `server/`, `electron/` and the compose files for sockets, `fetch`, `dgram`, `dns`, `http.request` and the `ssh2` client.
`test/tor-privacy.test.js` also contains an inventory test that fails when a new file opens sockets or calls `fetch`
outside the audited files, so a new path cannot be added silently.

| Path | Verdict | Test |
|---|---|---|
| SSH to a host (`ssh.js` → `sshSocket`) | Through the proxy; name sent as SOCKS5 domain; no clearnet fallback with the kill switch on. With the kill switch **off** a failing proxy falls back to direct: that is the explicit opt-out | `SOCKS5: a hostname reaches the proxy…`, `proxy down: SSH socket is refused…` |
| First connection after a start | **Leak found and fixed in 3.9.1:** hosts were started before the proxy settings were read, so each start opened one direct connection per host. Now nothing connects before the settings are read | `engine start: … not even the first connection goes direct` |
| No proxy set yet, or a proxy that covers only one host | Direct by design, unless *Only through a proxy* is on. An uptime monitor uses the global proxy, not the one of a single host | `only through a proxy: …` |
| Damaged network settings | **Fixed in 3.9.1:** *Only through a proxy* turns itself on | `engine start: damaged network settings…` |
| SSH per-host proxy | Same dialer and kill switch. Ignored while `GLINKO_SOCKS5` sets the route: one server's proxy could otherwise replace it | `proxy down: SSH socket is refused…`, `env-locked route: a proxy saved on one server…` |
| Backup restore | **Leak found and fixed:** the network settings of a backup replaced the current ones, so a backup made without a proxy made every server reconnect directly | `a restore does not weaken the route…`, `engine: restoring a full backup…` |
| `PUT /api/network` with some fields missing | **Fixed:** missing fields fell back to "off". Now they keep their value | `engine: a partial network update…` |
| SSH connection still being made when the route changes | **Leak found and fixed:** it completed on the old route and stayed open | `a connection still being made is dropped…` |
| `.onion` names without a proxy | **Fixed:** the name went to the local resolver. Now refused before any lookup | `.onion without a proxy…` |
| SSH through a bastion | The bastion connection itself uses the first two rows; the final hop is opened by the bastion (it resolves the name, not this machine). Not separately tested | covered by the rows above only |
| Update check (`updates.js`) | `netFetch`; only on a button press; proxy failure is an error | `proxy down: outbound HTTP never reaches…` |
| Geo-IP (`geoip.js`) | `netFetch`; opt-in | same |
| Uptime monitors (`uptime.js`), egress check | `netFetch` | same |
| HTTP integrations, Wazuh (`integrations.js`) | `netFetch`. "Accept self-signed" is honoured only when no proxy is configured; with a proxy the certificate is always verified | same, `stream isolation: outbound HTTP…` |
| Syslog TCP/TLS | **Leak found and fixed:** it opened `net.connect`/`tls.connect` directly, with a local DNS lookup, ignoring the proxy. Now `connectOutbound`: proxy when active, name resolved by the proxy, no direct fallback | `syslog TCP/TLS: goes through the proxy…`, `syslog TCP: proxy down…` |
| Syslog UDP | **Leak found and fixed:** UDP with a local DNS lookup, ignoring the proxy. Now refused while a proxy is active (UDP cannot ride SOCKS5/Tor here) | `syslog UDP: … with a proxy it is refused…` |
| HTTP CONNECT dialer | **Fixed:** the host was written into the CONNECT line unchecked (header injection through a crafted host name); now validated, IPv6 bracketed, response size capped | `HTTP CONNECT proxy: …header injection is refused` |
| SOCKS5 dialer, IPv6 literals | **Fixed:** an IPv6 literal was sent as a fake domain (ATYP 3); now ATYP 4. Names over 255 bytes, empty hosts and bad ports are refused before anything is sent | `IPv4 literal uses ATYP 1, IPv6 literal uses ATYP 4`, `a domain longer than 255 bytes…` |
| Stream isolation | **Was absent.** Now one SOCKS5 login per target host | `stream isolation: …` (4 tests) |
| DB adapters (`db.js`) | Listen on `127.0.0.1` and reach the database through an SSH tunnel; the only HTTP request goes to `127.0.0.1` | inventory test |
| Agents (`agent.js`) | Pull mode runs over SSH. Push mode is the monitored host calling the engine: inbound, not an engine connection (the host must be able to reach the engine; with Tor that means the onion address, which the host cannot resolve without Tor) | n/a |
| What messages say about this computer | **Fixed:** syslog, Splunk and Datadog carried the machine's host name; PostgreSQL with no user set sent the local account name and read `PG*` variables; the MongoDB driver's greeting described the operating system. Now `glinko`, only the typed values, and `unknown` | `syslog, Splunk and Datadog-style payloads…`, `PostgreSQL with no user set…` |
| Push agent address | Where the route to a server is hidden (proxy or bastion), only an `.onion` or local address is written, unless the analyst ticks the box. Agents installed earlier keep their address | `push mode does not write a direct address…`, `push mode: a server behind a bastion…` |
| Headless check (`cli.js`) | Talks to the local engine only | inventory test |
| Electron shell | Loads `127.0.0.1` only. **Leak found and fixed in 3.9.1:** Electron asked Google for a spell-check dictionary at start (`test/electron-privacy.test.js`). A link the analyst clicks opens in the system browser, outside Glinko and outside its proxy. Links printed by a monitored server in the terminal do not open; the address is only shown | n/a |
| "SSH/outbound through proxy" switched off | Direct by design when the analyst turns it off. With `GLINKO_SOCKS5` these switches are locked on | `env-locked network…`, `engine: GLINKO_SOCKS5 seeds Tor routing…` |
| Proxy host name itself | If the proxy is configured by name (for example `tor`), this machine resolves that one name. It is the proxy's address, not a target | n/a |
| DNS for targets | Never resolved here while a proxy is active: there is no `dns.lookup` in the engine; names go to the proxy | `SOCKS5: a hostname reaches the proxy…` (`.invalid` names would fail locally) |

## Fingerprint of the web mode

- No `X-Powered-By`.
- Before sign-in `GET /api/info` returns only `{ "auth", "authed" }`. Version, commit, build time, channel, platform and core
  status appear after sign-in (and in local mode without a token, where the caller is the analyst). The update check does not use this endpoint.
- Unknown paths, wrong methods and unreadable request bodies get a short JSON body (`{"error":"Not found"}`, `Bad request`, …):
  no `Cannot GET /x`, no framework name, no stack or file paths. A missing file under a path with an extension is a 404,
  not the application page.
- What is **not** hidden: the Host/Origin rules answer `421`/`403` with their own short messages, the TLS certificate (if you enable TLS)
  and the shape of the single-page application are visible to anyone who can reach the port. This reduces trivial
  fingerprinting; it is not stealth.

## Privacy mode for screenshots

*Settings → Workflow → Privacy mode*, or the eye button in the top bar, hides IP addresses, host names, host addresses and SSH
user names of your configured hosts, your profile name and the user folder in file paths on screen, and blurs the terminal. It is display-only: the text stays in the page
(select-all and copy still work) and a screen reader still reads it; nothing is changed on the server or in exports. It recognises IPv4/IPv6
addresses by pattern and your configured host names, addresses and users by value; a name that appears only in remote data
(an attacker's user name, another file path, a key comment) is not recognised. Check a screenshot before you publish it. The choice is stored in the browser (`localStorage`).

## What Tor does and does not hide

Hides: the analyst's IP address from the monitored servers and from the third-party services Glinko calls; the engine's
location from someone who only sees the onion address.

Does not hide:

- From your network provider: that you use Tor (unless you add a bridge).
- From the monitored servers: they see a Tor exit address in `auth.log`, or the onion hop if they are onion services. An allow-list
  must account for it. Servers on private networks are not reachable from an exit: use a bastion that is reachable.
- From the destination: that someone is logging in, the SSH client banner and the host key exchange. Host keys stay pinned, so a malicious exit cannot silently swap a server.
- Timing and volume correlation by a network-level adversary; a compromised analyst machine; anything you paste into another app.
- Circuits are chosen by Tor; stream isolation separates your targets from each other, it does not make them unlinkable to
  an adversary who already controls both ends.
- The third-party services you enable (Datadog, Telegram, …) still learn what you send them.

Not a VPN and not anonymity for the monitored servers. No claim of "100% anonymous" is made, and none should be.

## What is tested and what is not

Node tests run the proxy code against local fake SOCKS5 and HTTP proxies and a real engine process. CI
([`scripts/smoke-tor.sh`](../../scripts/smoke-tor.sh)) builds the Tor image, starts the strict setup and checks that the engine reaches
the Tor port, cannot open a connection to the internet, publishes no port, and that the onion address exists.

The real Tor network is checked by [`scripts/validate-tor.mjs`](../../scripts/validate-tor.mjs) (workflow `tor.yml`). The engine runs
in its own system group, and a firewall rejects and counts every packet of that group that is not local. An SSH server on the same
machine is monitored through its onion address. First run that passed: 2026-12-23,
[GitHub Actions](https://github.com/Altumptic/Glinko/actions/runs/51219540644). First metrics came after 12 seconds; the counter
stayed at **0 packets** before a proxy was set, during a scan, after a restart with saved servers, and while Tor was stopped. A
control step first proves that the counter sees a direct connection and a DNS query.

**Not tested:** client authorization with a real client, the web interface opened in Tor Browser, and an SSH server on the open
internet reached through a Tor exit.
