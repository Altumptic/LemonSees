# Tor sidecar for LemonSees: publishes the web UI as an onion service (v3) and offers a SOCKS5 port to LemonSees itself.
# Built from Alpine's own `tor` package; no third-party image is trusted.
FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
RUN apk add --no-cache tor && adduser -D -u 1001 toruser && mkdir -p /var/lib/tor/lemonsees && chown -R toruser /var/lib/tor && chmod 700 /var/lib/tor/lemonsees
COPY torrc /etc/tor/torrc
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod 755 /usr/local/bin/entrypoint.sh
USER toruser
VOLUME ["/var/lib/tor/lemonsees"]
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
