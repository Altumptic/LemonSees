// Різні ОС: гарантія «лише читання» для ВСІХ скриптів, розбір виводу, чесне «невідомо». Справжні системи перевіряє scripts/validate-host.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.SHOK_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ls-platform-"));
const { core } = await import("../server/core/index.js");
const { psArg, encodePs, PS_COMMAND, parseUname, detectOs, runPsJson } = await import("../server/platform.js");
const { parseSshd, isPublicAddr, _test } = await import("../server/facts.js");
const { runChecks, CHECKS } = await import("../server/checks.js");
const { postureReport } = await import("../server/security.js");
const { parseDf } = await import("../server/collector.js");
const { parseStat, parseEtime } = await import("../server/edr.js");
const { peerIp, runTool } = await import("../server/netops.js");
const { rawScript, bsdAuthScript, windowsAuthScript, summarize, parseRaw, countRecentFailed } = await import("../server/threats.js");
const { changedFiles, cleanFimPaths, unixFimScript, windowsFimScript, scanFim, diffFim } = await import("../server/fim.js");
const { keysScript, usageScript, windowsKeysScript, windowsUsageScript } = await import("../server/hygiene.js");
const { ruleApplies, fetchRuleLines, tailLog } = await import("../server/logs.js");
const { ruleCount, RULE_PRESETS } = await import("../server/extensions.js");

/** Усе, що кожен модуль реально надсилає на хост: перехоплюємо exec і збираємо текст скриптів. */
async function capture(osName) {
  const sent = [];
  const conn = {
    ready: true,
    os: osName,
    async exec(cmd, o = {}) {
      sent.push(o.stdin ? Buffer.from(o.stdin, "base64").toString("utf8") : cmd);
      return { code: 0, stdout: "", stderr: "", truncated: false };
    },
  };
  const { Poller } = await import("../server/collector.js");
  const { collectFacts } = await import("../server/facts.js");
  const edr = await import("../server/edr.js");
  const net = await import("../server/netops.js");
  const { collectThreats } = await import("../server/threats.js");
  const { collectHost } = await import("../server/hygiene.js");
  const { detectDatabases } = await import("../server/db.js");
  const quiet = async (fn) => {
    try {
      await fn();
    } catch {
      /* порожній вивід — це помилка збирача, а нам потрібен лише текст скрипту */
    }
  };
  await quiet(() => new Poller(conn, { id: "x", interval: 5 }, () => {}).tick());
  await quiet(() => collectFacts(conn));
  await quiet(() => edr.collectProcesses(conn));
  await quiet(() => edr.collectPersistence(conn));
  await quiet(() => net.collectConnections(conn));
  await quiet(() => collectThreats(conn, false));
  await quiet(() => scanFim(conn, []));
  await quiet(() => collectHost(conn, { id: "x", name: "x" }));
  await quiet(() => detectDatabases(conn));
  for (const source of ["journal", "file", "eventlog"]) if (ruleApplies({ source }, osName)) await quiet(() => fetchRuleLines(conn, { source, path: source === "file" ? "/var/log/a" : "", windowMin: 5 }));
  await quiet(() => tailLog(conn, osName === "windows" ? "eventlog:System" : "/var/log/messages", 50));
  return sent;
}

test("every Unix collector is read-only: nothing writes, deletes, kills, changes settings or downloads", async () => {
  for (const name of ["linux", "darwin", "freebsd", "openbsd"]) {
    const scripts = await capture(name);
    assert.ok(scripts.length >= 10, `${name}: only ${scripts.length} scripts captured`);
    for (const s of scripts) {
      // Вміст awk і sed у лапках — не команди оболонки; перенаправлення дозволені лише в /dev/null, 2>&1 і fd програми
      const shell = s.replace(/\b(awk|sed) (?:-[^'\n]*)?'[^']*'/g, "$1").replace(/(grep|find|printf|echo)([^\n|;]*?)'[^']*'/g, "$1$2").replaceAll("getent passwd", "getent");
      const redirects = shell.replace(/\d?>\s*\/dev\/null/g, "").replace(/\d>&\d/g, "").replace(/<\s*\/dev\/null/g, "");
      assert.ok(!/[^-=<>\d]>{1,2}\s*["$/a-zA-Z]/.test(redirects), `${name}: writes to a file: ${/.{40}>{1,2}\s*["$/a-zA-Z].{20}/.exec(redirects)?.[0]}`);
      for (const bad of [/(^|[\s;|&(])(rm|mv|cp|dd|tee|chmod|chown|truncate|mkdir|touch|ln|kill|pkill|killall|reboot|shutdown|useradd|userdel|usermod|passwd|curl|wget|scp|eval)\s/m, /sed\s+-i/, /systemctl\s+(start|stop|restart|enable|disable|mask)/, /\b(apt|apt-get|dnf|yum|apk|pkg|zypper)\s+(-\S+\s+)*(install|remove|upgrade|update)\b(?!\S*[^\n]*(-s|--just-print|--simulate|-n))/]) {
        assert.ok(!bad.test(shell), `${name}: ${bad} matched: ${bad.exec(shell)?.[0]?.trim()}`);
      }
    }
  }
});

test("every Windows collector is read-only, and no helper function is shadowed by a built-in alias", async () => {
  const scripts = await capture("windows");
  assert.ok(scripts.length >= 10, `only ${scripts.length} scripts captured`);
  // Псевдонім PowerShell має перевагу над функцією з тим самим імʼям: `function H` мовчки виконував би Get-History
  const ALIASES = new Set("ac asnp cat cd cfs clc clear clhy cli clp cls clv cnsn compare copy cp cpi cpp curl cvpa dbp del diff dir dnsn ebp echo epal epcsv epsn erase etsn exsn fc fhx fl foreach ft fw gal gbp gc gci gcm gcs gdr ghy gi gjb gl gm gmo gp gps gpv group gsn gsnp gsv gu gv gwmi h history icm iex ihy ii ipal ipcsv ipmo ipsn irm ise iwmi iwr kill lp ls man md measure mi mount move mp mv nal ndr ni nmo nsn nv ogv oh popd ps pushd pwd r rbp rcjb rcsn rd rdr ren ri rjb rm rmdir rmo rni rnp rp rsn rsnp rujb rv rvpa rwmi sajb sal saps sasv sbp sc select set shcm si sl sleep sls sort sp spjb spps spsv start sujb sv swmi tee trcm type wget where wjb write".split(" "));
  for (const s of scripts) {
    for (const [, fn] of s.matchAll(/\bfunction\s+([A-Za-z][\w-]*)/g)) assert.ok(!ALIASES.has(fn.toLowerCase()), `function ${fn} is hidden by an alias`);
    for (const bad of [/\b(Set|New|Remove|Add|Clear|Stop|Start|Restart|Enable|Disable|Rename|Move|Copy|Register|Unregister|Invoke|Install|Uninstall|Update)-(?!Object\b|Sleep\b|Variable\b|Type\b)[A-Za-z]+/, /\bOut-File\b/, /\bDownload(String|File|Data)\b/, /\[IO\.File\]::(Write|Delete|Move|Copy|Append|Create)/i, /\biex\b/, /\breg(\.exe)?\s+(add|delete)\b/i, /\bsc(\.exe)?\s+(config|create|delete|stop|start)\b/i]) {
      const m = bad.exec(s);
      assert.ok(!m, `${bad} matched: ${m?.[0]} … ${s.slice(Math.max(0, (m?.index ?? 0) - 40), (m?.index ?? 0) + 60)}`);
    }
  }
});

test("PowerShell transport: the command line is constant and short, values travel only as base64", () => {
  assert.ok(PS_COMMAND.length < 2000, "cmd.exe limit is 8191");
  assert.match(PS_COMMAND, /^powershell -NoProfile -NonInteractive -EncodedCommand [A-Za-z0-9+/=]+$/);
  const evil = "'; Remove-Item C:\\ -Recurse; $(whoami) `n \"“’‘ Ї";
  const arg = psArg(evil);
  assert.match(arg, /^\(\[Text\.Encoding\]::UTF8\.GetString\(\[Convert\]::FromBase64String\('[A-Za-z0-9+/=]*'\)\)\)$/);
  assert.equal(Buffer.from(/'([^']*)'/.exec(arg)[1], "base64").toString("utf8"), evil);
  assert.equal(Buffer.from(encodePs("ї"), "base64").toString("utf8"), "ї");
});

test("values from the analyst stay inside quotes or are rejected", async () => {
  const win = [];
  const conn = { os: "windows", exec: async (c, o) => (win.push(Buffer.from(o.stdin, "base64").toString("utf8")), { stdout: "", stderr: "", code: 0 }) };
  for (const t of ["a;b", "-n", "$(id)", "a b", "`id`", "a'b", "a|b"]) await assert.rejects(runTool(conn, "ping", t), undefined, t);
  await runTool(conn, "ping", "host-marker-7");
  assert.ok(!win[0].includes("host-marker-7"), "the target is never plain text in the script");
  await assert.rejects(tailLog(conn, "eventlog:Sys'tem", 50));
  const nix = { os: "linux", exec: async () => ({ stdout: "", stderr: "", code: 0 }) };
  for (const p of ["/etc/shadow", "/var/log/../../etc/shadow", "/var/log/a;id", "/var/log/a b"]) await assert.rejects(tailLog(nix, p, 50), undefined, p);
  // /root/.ssh/authorized_keys для звичайного акаунта: закрита не найближча тека, а /root. Це «невідомо», а не «файлу немає»
  assert.match(unixFimScript("linux"), /while ! \[ -d "\$d" \]/);
  assert.match(unixFimScript("linux", ["/srv/it's"]), /'\/srv\/it'\\''s'/);
  assert.ok(!windowsFimScript(["C:/a'b.txt"]).includes("a'b"));
  assert.deepEqual(cleanFimPaths(["/etc/a", "relative", "/etc/../x", "C:\\x\\y.ini", "/a|b", "/a\nb", "/etc/a", 5, null]), ["/etc/a", "C:/x/y.ini"]);
  assert.match(windowsAuthScript({ hours: "1; x", maxLines: "y" }), /AddHours\(-48\)/);
  assert.ok(!bsdAuthScript("darwin", { hours: "1; reboot" }).includes("reboot"));
});

test("operating system detection; an unknown system is an error, never silently Linux", async () => {
  assert.equal(parseUname("Linux\n"), "linux");
  assert.equal(parseUname("Darwin"), "darwin");
  assert.equal(parseUname("DragonFly"), "freebsd");
  assert.equal(parseUname("MINGW64_NT-10.0-26100"), "windows");
  assert.equal(parseUname("'uname' is not recognized as an internal or external command"), null);
  await assert.rejects(detectOs({ exec: async () => ({ stdout: "", stderr: "", code: 127 }) }));
});

test("broken or empty output from a Windows host is an error, not an empty clean result", async () => {
  const conn = (stdout) => ({ os: "windows", exec: async () => ({ stdout, stderr: "", code: 0 }) });
  await assert.rejects(runPsJson(conn(""), "x"));
  await assert.rejects(runPsJson(conn('{"a":'), "x"));
  assert.deepEqual(await runPsJson(conn('\uFEFF{"a":1}\r\n'), "x"), { a: 1 });
  assert.throws(() => _test.unixFacts("@@KV@@\nADMIN yes\n", "linux"), undefined, "cut off before the end marker");
});

// ---- факти і перевірки ----

test("missing data is unknown, never ok", () => {
  for (const name of ["linux", "darwin", "freebsd", "openbsd"]) {
    const f = _test.unixFacts("@@KV@@\n@@SSHD@@\nSOURCE none\n@@PORTS@@\nNONE\n@@END@@\n", name);
    const wrong = runChecks(f).filter((c) => c.status === "ok");
    assert.deepEqual(wrong.map((c) => c.id), [], `${name}: ok without data`);
    const p = postureReport(f, null);
    assert.equal(p.failedLogins, null);
    assert.equal(p.portsKnown, false);
  }
  assert.equal(runChecks({ os: "linux" }).some((c) => c.evidence === "check failed to run"), false);
});

test("sshd: the first value wins, Match blocks are not global, defaults only when the file was read", () => {
  const s = parseSshd(["PermitRootLogin no", "PermitRootLogin yes", "# PasswordAuthentication no", "Match User x", "PasswordAuthentication no"], "file");
  assert.equal(s.set.permitrootlogin, "no");
  assert.equal(s.set.passwordauthentication, "yes", "the default, not the value from Match");
  assert.deepEqual(parseSshd(["PermitRootLogin no"], "none").set, {});
  assert.equal(parseSshd(["permitrootlogin without-password"], "sshd -T").set.permitrootlogin, "prohibit-password");
  assert.equal(parseSshd(["permitrootlogin no"], "sshd -T").set.x11forwarding, undefined, "no guessing next to sshd -T");
});

test("a firewall that is off is reported as off (the word inactive contains active)", () => {
  const facts = (fw) => _test.unixFacts(`@@KV@@\nFW ${fw}\n@@SSHD@@\nSOURCE none\n@@PORTS@@\nNONE\n@@END@@\n`, "linux");
  const status = (fw) => runChecks(facts(fw)).find((c) => c.id === "firewall").status;
  assert.equal(status("ufw inactive"), "bad");
  assert.equal(status("ufw active"), "ok");
  assert.equal(postureReport(facts("ufw inactive")).firewall.active, false);
});

test("public addresses", () => {
  for (const a of ["0.0.0.0", "*", "[::]", "::", "8.8.8.8", "[2001:db8::1]"]) assert.equal(isPublicAddr(a), true, a);
  for (const a of ["127.0.0.1", "[::1]", "10.1.2.3", "192.168.1.1", "172.16.0.1", "172.31.0.1", "100.64.0.1", "[fe80::1%eth0]", "[fd00::1]"]) assert.equal(isPublicAddr(a), false, a);
  assert.equal(isPublicAddr("172.32.0.1"), true);
});

test("Windows facts: a profile with the firewall off, BitLocker states, no default guesses", () => {
  const f = _test.windowsFacts({ pretty: "Майкрософт Windows 11 Pro", fw: [{ name: "Domain", on: true, inbound: "Block" }, { name: "Public", on: false, inbound: "Allow" }], bitlocker: 5, rdpDenied: 0, rdpNla: 0, noPassword: null });
  assert.equal(f.pretty, "Windows 11 Pro");
  assert.equal(f.firewall.active, false);
  assert.deepEqual(f.firewall.off, ["Public"]);
  assert.deepEqual(f.fwInboundAllow, ["Public"]);
  assert.equal(f.diskEnc, false, "suspended protection is not protection");
  assert.equal(runChecks(f).find((c) => c.id === "win-rdp").status, "bad");
  assert.equal(_test.windowsFacts({}).diskEnc, null);
  assert.equal(_test.windowsFacts({}).ports, null);
});

test("check identifiers are unique and every check names its systems", () => {
  assert.equal(new Set(CHECKS.map((c) => c.id)).size, CHECKS.length);
  for (const c of CHECKS) assert.ok(c.os.length && ["critical", "high", "medium", "low"].includes(c.severity), c.id);
});

// ---- розбір ----

test("df: percent as df shows it, pseudo file systems skipped, spaces in mount points", () => {
  const d = parseDf(["/dev/sda1 1000 900 50 95% /", "tmpfs 100 1 99 1% /run", "overlay 1000 1 9 1% /var/lib/docker/overlay2/x/merged", "/dev/sdb1 1000 100 900 10% /mnt/My Disk", "/dev/sda1 1000 900 50 95% /srv/bind"]);
  assert.deepEqual(d.map((x) => [x.mount, x.pct]), [["/", 95], ["/mnt/My Disk", 10]]);
});

test("processes: names with spaces and brackets, BSD elapsed time", () => {
  const p = parseStat("42 (tmux: server (1)) S 1 42 42 0 -1 4194304 100 0 0 0 250 50 0 0 20 0 1 0 12345 1000000 500 18446744073709551615");
  assert.equal(p.comm, "tmux: server (1)");
  assert.deepEqual([p.pid, p.ppid, p.ticks, p.start, p.rss], [42, 1, 300, 12345, 500]);
  assert.equal(parseStat("garbage"), null);
  assert.equal(parseEtime("2-03:04:05"), 183845);
  assert.equal(parseEtime("04:05"), 245);
});

test("peer addresses without port, brackets, zone and IPv4-mapped prefix", () => {
  assert.equal(peerIp("1.2.3.4:443"), "1.2.3.4");
  assert.equal(peerIp("[2001:db8::1]:443"), "2001:db8::1");
  assert.equal(peerIp("[::ffff:1.2.3.4]:22"), "1.2.3.4");
  assert.equal(peerIp("[fe80::1%eth0]:22"), "fe80::1");
});

// ---- журнали входів ----

const NOW = Date.parse("2026-12-18T12:00:00Z");
const L = (min, text) => `${new Date(NOW - min * 60000).toISOString().slice(0, 19)}+0000 host sshd[1]: ${text}`;

test("an unreadable login log gives null, a readable quiet one gives 0", async () => {
  const conn = (src, lines = "") => ({ os: "linux", exec: async () => ({ stdout: `@@NOW@@ ${NOW / 1000} +0000\n@@SRC@@ ${src}\n${lines}`, stderr: "", code: 0, truncated: false }) });
  assert.equal(await countRecentFailed(conn("denied")), null);
  assert.equal(await countRecentFailed(conn("ok")), 0);
  assert.equal(await countRecentFailed(conn("ok", L(5, "Failed password for root from 1.2.3.4 port 5 ssh2"))), 1);
  assert.equal(parseRaw(`@@NOW@@ ${NOW / 1000} +0000\r\n@@SRC@@ denied\r\nx\r\n`).source, "denied");
});

test("summary without the core counts only the requested window", () => {
  const text = [L(10, "Failed password for root from 1.2.3.4 port 5 ssh2"), L(20, "Failed password for invalid user admin from 1.2.3.4 port 5 ssh2"), L(60 * 30, "Failed password for root from 1.2.3.4 port 5 ssh2"), L(5, "Accepted publickey for bob from 10.0.0.2 port 5 ssh2"), "not a log line Failed password for x from 9.9.9.9 port 1"].join("\n");
  const r = summarize(text, { nowMs: NOW, windowHours: 24 });
  assert.equal(r.total, 2);
  assert.deepEqual(r.attackers.map((a) => [a.ip, a.count, a.users]), [["1.2.3.4", 2, 2]]);
  assert.deepEqual(r.accepted, [{ ip: "10.0.0.2", count: 1, user: "bob", method: "publickey" }]);
  assert.equal(r.hourly.reduce((a, b) => a + b, 0), 2);
});

test("Windows sign-ins produce lines both analysers understand", { skip: !core.available() && "core not built" }, () => {
  const text = Array.from({ length: 12 }, (_, i) => L(30 - i, "Failed password for Administrator from 203.0.113.9 port 50000 ssh2")).concat(L(5, "Accepted rdp for Administrator from 203.0.113.9 port 50001 ssh2")).join("\n");
  const rep = core.auth(text, { now_ms: NOW, tz_offset_min: 0, window_hours: 48, suspect_threshold: 10 });
  assert.equal(rep.total, 12);
  assert.equal(rep.accepted[0].method, "rdp");
  assert.equal(rep.suspects.length, 1, "a success after a series of failures is suspicious for RDP too");
  assert.equal(summarize(text, { nowMs: NOW }).total, 12);
});

// ---- FIM ----

test("losing access to a file is not a deletion; a real deletion is", async () => {
  const conn = (stdout) => ({ os: "linux", exec: async () => ({ stdout: stdout + "\n@@END@@", stderr: "", code: 0 }) });
  const base = { at: 1, files: [...(await scanFim(conn("F|/etc/passwd|aa|1|644|root|1\nF|/root/.bashrc|bb|1|644|root|1\nF|/etc/gone|cc|1|644|root|1")))] };
  const r = diffFim(await scanFim(conn("F|/etc/passwd|aa|1|644|root|1\nU|/root/.bashrc\nM|/etc/gone")), base);
  assert.deepEqual(r.unreadable, ["/root/.bashrc"]);
  assert.deepEqual(r.files.filter((f) => f.status !== "ok" && f.status !== "unchanged").map((f) => f.path), ["/etc/gone"]);
  await assert.rejects(scanFim({ os: "linux", exec: async () => ({ stdout: "F|/etc/passwd|aa|1|644|root|1", stderr: "", code: 0 }) }, []), undefined, "cut off output");
});

// ---- правила ----

test("rules run only where their log exists; a blind rule says so", async () => {
  assert.equal(ruleApplies({ source: "eventlog" }, "linux"), false);
  assert.equal(ruleApplies({ source: "journal" }, "windows"), false);
  const rule = { source: "eventlog", path: "Security", pattern: "EventID=1102 ", threshold: 1, windowMin: 60, groupBy: "none" };
  assert.equal(await ruleCount({ os: "linux" }, rule), null);
  if (!core.available()) return;
  const now = Math.floor(Date.now() / 1000);
  const conn = (out) => ({ os: "windows", exec: async () => ({ stdout: out, stderr: "", code: 0 }) });
  const line = `${new Date(now * 1000 - 60000).toISOString().slice(0, 19)}+0000 Security Microsoft-Windows-Eventlog EventID=1102 Level=4: Журнал аудиту очищено`;
  assert.deepEqual(await ruleCount(conn(`@@NOW@@ ${now} +0000\r\n@@SRC@@ ok\r\n${line}\r\n`), rule), { count: 1, readable: true });
  assert.deepEqual(await ruleCount(conn(`@@NOW@@ ${now} +0000\r\n@@SRC@@ denied Security\r\n`), rule), { count: 0, readable: false });
  await assert.rejects(ruleCount(conn(""), rule), undefined, "no answer is an error, not zero");
  for (const p of RULE_PRESETS) assert.ok(!core.rules("", [{ id: "x", pattern: p.pattern, threshold: 1, window_min: 5 }])?.error, p.name);
});

test("scripts are bounded", () => {
  assert.match(rawScript(), /tail -n 400000/);
  assert.match(bsdAuthScript("freebsd"), /tail -n 400000/);
  assert.match(windowsAuthScript(), /-MaxEvents 50000/);
  for (const s of [keysScript("ab", "darwin"), windowsKeysScript("ab")]) assert.match(s, /262144/);
  assert.match(usageScript("ab", "freebsd"), /tail -n 200000/);
  assert.match(windowsUsageScript("ab"), /-MaxEvents 200000/);
});

test("macOS: every reader of the unified log asks for Info messages, where sshd writes logins", async () => {
  const fs = await import("node:fs");
  for (const f of ["threats.js", "logs.js", "hygiene.js"]) {
    const src = fs.readFileSync(new URL(`../server/${f}`, import.meta.url), "utf8");
    for (const m of src.matchAll(/\$S log show (\S+)/g)) assert.equal(m[1], "--info", f);
  }
  assert.match(bsdAuthScript("darwin"), /log show --info /);
});

test("posixCommand: one line, no character that zsh, fish or csh reads in its own way, and sh gets the exact script", async () => {
  const { posixCommand } = await import("../server/platform.js");
  const { spawnSync } = await import("node:child_process");
  const script = "a='it'\\''s'; printf '%s|' \"$a\" \"!x\" 'back\\\\slash' 'Київ' \"$(echo `echo in`)\" '100%'\nfor f in /no/such/*; do echo \"$f\"; done\ncat";
  const c = posixCommand(script);
  const inner = /^exec \/bin\/sh -c 'eval "\$\(printf %b "([^"]*)"\)"'$/.exec(c)?.[1];
  assert.match(inner ?? "'", /^(?:[A-Za-z0-9 _.\/:=-]|\\0[0-7]{3})*$/);
  const sh = process.platform === "win32" ? "C:/Program Files/Git/bin/sh.exe" : "/bin/sh";
  const run = (s) => spawnSync(sh, ["-s"], { input: s, encoding: "utf8" });
  if (process.platform !== "win32") {
    const r = spawnSync(sh, ["-c", c], { input: "stdin stays free", encoding: "utf8" });
    assert.equal(r.stdout, "it's|!x|back\\\\slash|Київ|in|100%|/no/such/*\nstdin stays free");
  } else if (run("echo 1").status === 0) {
    const r = run(c.replace("exec /bin/sh -c", "sh -c") + "\n");
    assert.match(r.stdout, /^it's\|!x\|back\\\\slash\|Київ\|in\|100%\|\/no\/such\/\*\n/);
  }
});

test("PowerShell input is one line and stays open: an EOF stalls the neighbouring command on Windows OpenSSH", async () => {
  let seen;
  const conn = { async exec(command, opts) { seen = { command, opts }; return { stdout: "{}", stderr: "", code: 0 }; } };
  await runPsJson(conn, "'a'\n'b'");
  assert.equal(seen.opts.keepStdin, true);
  assert.match(seen.opts.stdin, /^[A-Za-z0-9+/=]+\n$/);
  const boot = Buffer.from(seen.command.split(" ").pop(), "base64").toString("utf16le");
  assert.ok(boot.includes("[Console]::In.ReadLine()") && !boot.includes("ReadToEnd"));
});

test("an empty port list is unknown, not zero open ports", () => {
  for (const name of ["linux", "darwin", "freebsd"]) assert.equal(_test.unixFacts("@@KV@@\n@@SSHD@@\nSOURCE none\n@@PORTS@@\n@@END@@\n", name).ports, null);
  assert.equal(_test.windowsFacts({ ports: [] }).ports, null);
});

test("an incident names only the files that changed, not files that never existed on this host", async () => {
  const base = { at: 1, files: [{ path: "/etc/hosts", sha256: "aa", mode: "644", owner: "root" }, { path: "/etc/gone", sha256: "bb", mode: "644", owner: "root" }, { path: "/etc/rc.local", sha256: "", mode: "", owner: "", missing: true }] };
  const scan = await scanFim({ os: "linux", exec: async () => ({ stdout: "F|/etc/hosts|cc|1|644|root|1\nM|/etc/gone\nM|/etc/rc.local\n@@END@@", stderr: "", code: 0 }) }, []);
  const report = diffFim(scan, base);
  assert.deepEqual(changedFiles(report, base).map((f) => f.path).sort(), ["/etc/gone", "/etc/hosts"]);
  assert.equal(report.changed, 2);
});
