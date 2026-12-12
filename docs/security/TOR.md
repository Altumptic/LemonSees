# Tor and concealment

`TOR-CAPABLE` and `FAIL-CLOSED` in Strata terms. What it does, and what it does not.

## Route LemonSees through Tor (outbound)

*Settings → Network*: proxy type SOCKS5, host `127.0.0.1`, port `9050` (Tor daemon) or `9150` (Tor Browser). Leave the kill
switch **on** (default). Then:

- SSH to your servers, the update check, geo-IP and integrations all go through the proxy.
- Hostnames are resolved by the proxy (remote DNS): this machine does not resolve your servers' names.
- If Tor is down, connections fail. There is no clearnet fallback (`test/security.test.js`).

Limits: the route hides the analyst's IP from the monitored servers. It does not hide that traffic goes to Tor from your
network provider, and Tor exits cannot reach hosts that only exist on a private network (use a bastion for those).
An SSH login through Tor looks like a Tor exit address in the server's `auth.log`; allow-list it knowingly.

## Publish the web UI as an onion service (inbound)

```bash
echo "LEMONSEES_TOKEN=$(openssl rand -hex 24)" > .env
docker compose --profile tor up -d --build
docker compose exec tor cat /var/lib/tor/lemonsees/hostname      # xxxxxxxx.onion
```

Then add the hostname to `LEMONSEES_ALLOWED_HOSTS` in `.env` and run `docker compose up -d`. Without it the Host check
rejects the request: that is the DNS-rebinding guard working. Sign in with the token. Plain HTTP over an onion service is
end-to-end encrypted by Tor, but the token still travels to the service: use a long random one.

Back up `tor-data` to keep the same address; delete it to get a new one. For access control per client, add
`HiddenServiceAuthorizeClient`-style v3 client authorization (`authorized_clients/` in the hidden-service directory) as in the Tor manual.

## What this is not

Not anonymity for the monitored servers, not a VPN, not protection against a compromised analyst machine. No claim of
"100% anonymous" is made, and none should be.
