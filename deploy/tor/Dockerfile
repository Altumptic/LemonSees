# Tor sidecar for LemonSees: publishes the web UI as an onion service (v3) and offers a SOCKS5 port to LemonSees itself.
# Built from Alpine's own `tor` package; no third-party image is trusted.
FROM alpine:3.22
RUN apk add --no-cache tor && adduser -D -u 1001 toruser && mkdir -p /var/lib/tor/lemonsees && chown -R toruser /var/lib/tor && chmod 700 /var/lib/tor/lemonsees
COPY torrc /etc/tor/torrc
USER toruser
VOLUME ["/var/lib/tor/lemonsees"]
CMD ["tor", "-f", "/etc/tor/torrc"]
