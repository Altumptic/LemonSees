// Статична перевірка Tor-розгортання: torrc, compose-файли, entrypoint. Контейнерів тут не запускаємо.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n"); // Windows checkouts
const active = (s) => s.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#"));

test("torrc: client only, v3 onion, isolation on, SOCKS not open to the world, no single-hop mode", () => {
  const lines = active(read("deploy/tor/torrc"));
  const has = (re) => lines.some((l) => re.test(l));
  assert.ok(has(/^ClientOnly 1$/));
  assert.ok(has(/^HiddenServiceVersion 3$/));
  assert.ok(has(/^SocksPort 0\.0\.0\.0:9050 IsolateSOCKSAuth$/));
  assert.ok(has(/^SocksPolicy reject \*$/), "SOCKS must reject everything not explicitly accepted");
  assert.ok(!has(/HiddenServiceSingleHopMode|HiddenServiceNonAnonymousMode|ORPort|ExitRelay|ControlPort|HiddenServiceAuthorizeClient|NoIsolate/i));
  assert.ok(!has(/^SocksPolicy accept (0\.0\.0\.0|\*)/));
  // кожен accept — лише приватні діапазони
  for (const l of lines.filter((x) => x.startsWith("SocksPolicy accept"))) assert.match(l, /accept (172\.16\.0\.0\/12|10\.0\.0\.0\/8|192\.168\.0\.0\/16)$/);
});

test("compose: the Tor override seeds the proxy for the engine; the base file never publishes Tor or its SOCKS port", () => {
  const base = read("docker-compose.yml");
  const tor = read("docker-compose.tor.yml");
  const strict = read("docker-compose.tor-strict.yml");
  assert.match(base, /GLINKO_SOCKS5: \$\{GLINKO_SOCKS5:-\$\{LEMONSEES_SOCKS5:-\}\}/);
  assert.match(base, /127\.0\.0\.1:5199:5199/);
  assert.ok(!/9050/.test(active(base).join("\n")), "SOCKS port is not mentioned (and so not published) in the base file");
  assert.match(tor, /GLINKO_SOCKS5: tor:9050/);
  assert.match(tor, /authorized_clients\}+:\/etc\/tor\/authorized_clients:ro/);
  assert.ok(!/^\s*ports:/m.test(tor), "the Tor override publishes nothing");
  assert.match(strict, /internal: true/);
  assert.match(strict, /ports: !reset \[\]/);
  assert.match(strict, /networks: \[torside\]/);
});

test("entrypoint: only well-formed v3 client-authorization lines are installed, private permissions", () => {
  const sh = read("deploy/tor/entrypoint.sh");
  assert.ok(!sh.includes("\r"), "LF line endings");
  assert.match(sh, /\^descriptor:x25519:\[A-Z2-7\]\{52\}\$/);
  assert.match(sh, /chmod 700/);
  assert.match(sh, /chmod 600/);
  assert.match(sh, /exec tor -f \/etc\/tor\/torrc/);
  assert.match(read("deploy/tor/Dockerfile"), /ENTRYPOINT \["\/usr\/local\/bin\/entrypoint\.sh"\]/);
});

test("docs: TOR.md keeps the findings table and no absolute anonymity claim", () => {
  const doc = read("docs/security/TOR.md");
  assert.match(doc, /\| Path \| Verdict \| Test \|/);
  assert.ok(!/100% anonym|fully anonymous|military/i.test(doc.replace(/No claim of[^.]*\./i, "")));
});
