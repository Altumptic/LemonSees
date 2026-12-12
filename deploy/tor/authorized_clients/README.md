# Onion client authorization (optional)

Put one `<name>.auth` file per client here. Each file is one line, the client's **public** key:

```
descriptor:x25519:<52 characters of base32, no padding>
```

Generate the key pair on the client side (see "Client Authorization" in the Tor onion-services documentation), give
the client the private half, keep only the public line here. Restart the tor container to apply
(`docker compose ... restart tor`). Deleting a file revokes that client after the next restart.
Files that do not match the format are skipped and reported in the container log.
