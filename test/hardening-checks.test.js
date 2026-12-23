// Нові перевірки Linux (SSH-алгоритми, журнал, hostbased, LoginGraceTime, PermitUserEnvironment, права файлів, сервіси без шифрування).
// Вхідні дані — справжній вивід `sshd -T` і `stat` з Ubuntu 24.04 (OpenSSH 9.6p1) без змін налаштувань.
import test from "node:test";
import assert from "node:assert/strict";
import { runChecks, permProblem } from "../server/checks.js";
import { _test, filePerms, parseSshd } from "../server/facts.js";

const UBUNTU_SSHD = [
  "logingracetime 120",
  "ignorerhosts yes",
  "hostbasedauthentication no",
  "ciphers chacha20-poly1305@openssh.com,aes128-ctr,aes192-ctr,aes256-ctr,aes128-gcm@openssh.com,aes256-gcm@openssh.com",
  "macs umac-64-etm@openssh.com,umac-128-etm@openssh.com,hmac-sha2-256-etm@openssh.com,hmac-sha2-512-etm@openssh.com,hmac-sha1-etm@openssh.com,umac-64@openssh.com,umac-128@openssh.com,hmac-sha2-256,hmac-sha2-512,hmac-sha1",
  "kexalgorithms sntrup761x25519-sha512@openssh.com,curve25519-sha256,curve25519-sha256@libssh.org,ecdh-sha2-nistp256,ecdh-sha2-nistp384,ecdh-sha2-nistp521,diffie-hellman-group-exchange-sha256,diffie-hellman-group16-sha512,diffie-hellman-group18-sha512,diffie-hellman-group14-sha256",
  "loglevel INFO",
  "permituserenvironment no",
];
const UBUNTU_STAT =
  "644:root:root:/etc/passwd 640:root:shadow:/etc/shadow 644:root:root:/etc/group 640:root:shadow:/etc/gshadow 644:root:root:/etc/ssh/sshd_config 600:root:root:/etc/ssh/ssh_host_ecdsa_key 600:root:root:/etc/ssh/ssh_host_ed25519_key 600:root:root:/etc/ssh/ssh_host_rsa_key|";

const facts = ({ sshd = UBUNTU_SSHD, stat = UBUNTU_STAT, ports = "tcp 0.0.0.0:22 sshd" } = {}) =>
  _test.unixFacts(`@@KV@@\nFPERM ${stat}\n@@SSHD@@\nSOURCE sshd -T\n${sshd.join("\n")}\n@@PORTS@@\n${ports}\n@@END@@\n`, "linux");
const check = (f, id) => runChecks(f).find((c) => c.id === id);

test("stock Ubuntu 24.04: the CIS list flags only the 64-bit UMAC MACs; everything else passes", () => {
  const f = facts();
  const c = check(f, "ssh-crypto");
  assert.equal(c.status, "bad");
  assert.match(c.evidence, /MACs: umac-64-etm@openssh.com/);
  assert.match(c.evidence, /MACs: umac-64@openssh.com/);
  assert.doesNotMatch(c.evidence, /Ciphers|KexAlgorithms|umac-128|hmac-sha1-etm/);
  for (const id of ["ssh-loglevel", "ssh-hostbased", "ssh-userenv", "file-perms", "legacy-plain"]) assert.equal(check(f, id).status, "ok", id);
  assert.equal(check(f, "ssh-grace").status, "bad", "LoginGraceTime 120 is above the CIS limit of 60");
});

test("weak ciphers and SHA-1 key exchange are named", () => {
  const sshd = UBUNTU_SSHD.map((l) => (l.startsWith("ciphers") ? "ciphers aes256-ctr,aes128-cbc,3des-cbc" : l.startsWith("kexalgorithms") ? "kexalgorithms curve25519-sha256,diffie-hellman-group1-sha1" : l.startsWith("macs") ? "macs hmac-sha2-256-etm@openssh.com" : l));
  const c = check(facts({ sshd }), "ssh-crypto");
  assert.equal(c.status, "bad");
  assert.match(c.evidence, /Ciphers: aes128-cbc, Ciphers: 3des-cbc, KexAlgorithms: diffie-hellman-group1-sha1/);
});

test("algorithm lists are unknown when only the config file was read (defaults depend on the OpenSSH version)", () => {
  const f = _test.unixFacts("@@KV@@\n@@SSHD@@\nSOURCE file\nPermitRootLogin no\n@@PORTS@@\nNONE\n@@END@@\n", "linux");
  assert.equal(check(f, "ssh-crypto").status, "unknown");
  assert.equal(check(f, "ssh-loglevel").status, "ok", "LogLevel default INFO applies when the whole file was read");
});

test("sshd settings: VERBOSE passes, QUIET fails; hostbased or rhosts fail; user environment fails", () => {
  const set = (k, v) => UBUNTU_SSHD.map((l) => (l.startsWith(k + " ") ? `${k} ${v}` : l));
  assert.equal(check(facts({ sshd: set("loglevel", "VERBOSE") }), "ssh-loglevel").status, "ok");
  assert.equal(check(facts({ sshd: set("loglevel", "QUIET") }), "ssh-loglevel").status, "bad");
  assert.equal(check(facts({ sshd: set("hostbasedauthentication", "yes") }), "ssh-hostbased").status, "bad");
  assert.equal(check(facts({ sshd: set("ignorerhosts", "no") }), "ssh-hostbased").status, "bad");
  assert.equal(check(facts({ sshd: set("permituserenvironment", "yes") }), "ssh-userenv").status, "bad");
  assert.equal(check(facts({ sshd: set("logingracetime", "60") }), "ssh-grace").status, "ok");
  assert.match(check(facts({ sshd: set("logingracetime", "0") }), "ssh-grace").evidence, /unlimited/);
});

test("file permissions: CIS rules, RHEL ssh_keys group allowed, wrong owner flagged", () => {
  const p = (mode, user, group, path) => permProblem({ mode: parseInt(mode, 8), user, group, path });
  assert.equal(p("644", "root", "root", "/etc/passwd"), null);
  assert.match(p("666", "root", "root", "/etc/passwd"), /writable/);
  assert.match(p("644", "root", "shadow", "/etc/shadow"), /640/);
  assert.equal(p("000", "root", "root", "/etc/shadow"), null, "RHEL ships /etc/shadow as 000");
  assert.equal(p("640", "root", "ssh_keys", "/etc/ssh/ssh_host_ed25519_key"), null);
  assert.match(p("640", "root", "root", "/etc/ssh/ssh_host_ed25519_key"), /private host key/);
  assert.match(p("644", "deploy", "root", "/etc/ssh/sshd_config"), /owner/);
  assert.equal(check(facts({ stat: "644:root:root:/etc/passwd 644:root:root:/etc/shadow|" }), "file-perms").status, "bad");
});

test("stat output: parsed, junk ignored, nothing readable is unknown", () => {
  assert.deepEqual(filePerms("600:root:root:/etc/ssh/ssh_host_rsa_key junk 7777:x|"), [{ mode: 0o600, user: "root", group: "root", path: "/etc/ssh/ssh_host_rsa_key" }]);
  assert.equal(filePerms("|"), null);
  assert.equal(filePerms(undefined), null);
  assert.equal(check(facts({ stat: "|" }), "file-perms").status, "unknown");
});

test("plaintext services: only on all interfaces, telnet and FTP named, syslog on udp/514 is not rsh", () => {
  assert.equal(check(facts({ ports: "tcp 0.0.0.0:23 inetd\ntcp 127.0.0.1:21 vsftpd" }), "legacy-plain").evidence, "plaintext services on all interfaces: telnet tcp/23 (inetd)");
  assert.equal(check(facts({ ports: "udp 0.0.0.0:514 rsyslogd\ntcp 0.0.0.0:22 sshd" }), "legacy-plain").status, "ok");
  assert.equal(check(facts({ ports: "udp 0.0.0.0:69 in.tftpd" }), "legacy-plain").status, "bad");
});

test("sshd -T values keep the order and case rules of parseSshd", () => {
  assert.equal(parseSshd(["LogLevel VERBOSE"], "sshd -T").set.loglevel, "verbose");
});
