// A small fleet of real servers on your own computer, to try Glinko on something other than the demo data (docs/GUIDE.md).
//
//   node scripts/lab.mjs up        three Ubuntu servers with systemd and sshd, and one "attacker" machine
//   node scripts/lab.mjs attack    real wrong passwords from the attacker, then one right one; a changed file; a new SSH key
//   node scripts/lab.mjs down      removes the containers, the network, the images and the keys
//
// Needs Docker. The servers listen on 127.0.0.1 only. systemd needs privileged containers: use a computer you trust, not a shared server.
// The attack goes only to the containers of this lab; the script takes no address on purpose.
import { execFile, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import ssh2 from "ssh2";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "lab-data");
const NET = "glinko-lab";
const LABEL = "com.altumptic.glinko.lab=1";
const SERVERS = [
  { name: "web-01", port: 2201, image: "ubuntu:24.04", packages: "nginx-light", weak: false },
  { name: "db-01", port: 2202, image: "ubuntu:22.04", packages: "redis-server", weak: false },
  { name: "files-01", port: 2203, image: "ubuntu:24.04", packages: "vsftpd", weak: true },
];
const ATTACKER = "attacker";
const box = (name) => `glinko-lab-${name}`;

const docker = (args, options = {}) => execFileSync("docker", args, { encoding: "utf8", stdio: ["pipe", "pipe", "inherit"], maxBuffer: 64e6, ...options }).trim();
const inside = (name, script, options) => docker(["exec", ...(options?.input === undefined ? [] : ["-i"]), box(name), "sh", "-c", script], options);
const list = (what) => docker([...what, "--filter", `label=${LABEL}`, "-q"]).split("\n").filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function dockerfile({ image, packages, weak }) {
  return `FROM ${image}
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends systemd systemd-sysv dbus openssh-server iproute2 procps ${packages} >/dev/null
# The account Glinko uses: no sudo, but in the two groups that may read the logs
RUN useradd -m -s /bin/bash -G adm,systemd-journal glinko && useradd -m -s /bin/bash deploy
COPY --chown=glinko:glinko --chmod=600 key.pub /home/glinko/.ssh/authorized_keys
RUN chown glinko:glinko /home/glinko/.ssh && chmod 700 /home/glinko/.ssh
RUN printf 'PasswordAuthentication yes\\nPermitRootLogin ${weak ? "yes" : "no"}\\nMaxAuthTries 6\\nMaxStartups 50:30:100\\n' > /etc/ssh/sshd_config.d/10-lab.conf
RUN systemctl disable ssh.socket 2>/dev/null; systemctl enable ssh.service; rm -f /run/nologin; true
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
`;
}

async function up() {
  if (list(["ps", "-a"]).length) throw new Error("The lab already exists. Remove it first: node scripts/lab.mjs down");
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const key = ssh2.utils.generateKeyPairSync("ed25519", { comment: "glinko@lab" });
  if (ssh2.utils.parseKey(key.private) instanceof Error) throw new Error("ssh2 made an unreadable key; run the command again");
  const password = `Lab-${crypto.randomBytes(9).toString("hex")}`;
  fs.writeFileSync(path.join(DIR, "key"), key.private, { mode: 0o600 });
  fs.writeFileSync(path.join(DIR, "key.pub"), `${key.public}\n`);
  fs.writeFileSync(path.join(DIR, "password"), password, { mode: 0o600 });

  docker(["network", "create", "--label", LABEL, NET]);
  const attacker = "FROM ubuntu:24.04\nRUN apt-get update -qq && apt-get install -y -qq --no-install-recommends openssh-client sshpass >/dev/null\nCMD [\"sleep\", \"infinity\"]\n";
  console.log("Building four machines (about a minute the first time) …");
  await Promise.all(
    [...SERVERS.map((s) => [s.name, dockerfile(s)]), [ATTACKER, attacker]].map(([name, text]) => {
      const run = promisify(execFile)("docker", ["build", "-q", "--label", LABEL, "-t", box(name), "-f", "-", DIR]);
      run.child.stdin.end(text);
      return run;
    }),
  );
  for (const s of SERVERS) {
    docker(["run", "-d", "--label", LABEL, "--name", box(s.name), "--hostname", s.name, "--network", NET, "--network-alias", s.name, "-p", `127.0.0.1:${s.port}:22`, "--privileged", "--cgroupns=private", "--tmpfs", "/run", "--tmpfs", "/run/lock", box(s.name)]);
    inside(s.name, "chpasswd", { input: `deploy:${password}\n` });
  }
  docker(["run", "-d", "--init", "--label", LABEL, "--name", box(ATTACKER), "--network", NET, box(ATTACKER)]);

  for (const s of SERVERS) {
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      ready = await new Promise((resolve) => {
        const c = new ssh2.Client();
        c.on("ready", () => (c.end(), resolve(true))).on("error", () => resolve(false));
        c.connect({ host: "127.0.0.1", port: s.port, username: "glinko", privateKey: key.private, readyTimeout: 5000 });
      });
      if (!ready) await sleep(1000);
    }
    if (!ready) throw new Error(`${s.name} does not accept the key. See: docker logs ${box(s.name)}`);
  }
  console.log(`\nThe lab is ready. Add these hosts in Glinko (user "glinko", SSH key "${path.join(DIR, "key")}"):\n`);
  for (const s of SERVERS) console.log(`  ${s.name.padEnd(9)} address 127.0.0.1  port ${s.port}  (${s.image})`);
  console.log("\nThen: node scripts/lab.mjs attack");
}

async function attack() {
  if (!list(["ps"]).length) throw new Error("The lab is not running. Start it: node scripts/lab.mjs up");
  const password = fs.readFileSync(path.join(DIR, "password"), "utf8");
  const login = (server, user) =>
    `sshpass -d 0 ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o PreferredAuthentications=password -o NumberOfPasswordPrompts=1 ${user}@${server} true`;
  // The password goes through standard input, so it is not in the process list
  const tryLogin = async (server, user, pass) => {
    const run = promisify(execFile)("docker", ["exec", "-i", box(ATTACKER), "sh", "-c", login(server, user)]);
    run.child.stdin.end(`${pass}\n`);
    try {
      await run;
      return true;
    } catch (e) {
      if (/Permission denied/.test(e.stderr)) return false;
      throw new Error(`The login to ${server} did not get an answer: ${e.stderr || e.message}`);
    }
  };
  const plan = [
    ["web-01", ["root", "admin", "test", "oracle", "postgres", "ubuntu", "git", "deploy", "deploy", "deploy", "deploy", "deploy"]],
    ["files-01", ["root", "root", "root", "ftp", "backup"]],
  ];
  const guess = async ([server, users]) => {
    for (const user of users) if (await tryLogin(server, user, `wrong-${crypto.randomBytes(4).toString("hex")}`)) throw new Error("a wrong password was accepted");
    console.log(`${server}: ${users.length} wrong passwords, all refused`);
  };
  await Promise.all(plan.map(guess));
  if (!(await tryLogin("web-01", "deploy", password))) throw new Error("web-01 refused the right password");
  console.log("web-01: then the right password for deploy, accepted");
  inside("web-01", "echo '203.0.113.66 updates.example.com' >> /etc/hosts");
  console.log("web-01: /etc/hosts changed");
  const extra = ssh2.utils.generateKeyPairSync("ed25519", { comment: "unknown@laptop" });
  inside("db-01", "cat >> /home/glinko/.ssh/authorized_keys", { input: `${extra.public}\n` });
  console.log("db-01: a new SSH key added to the account glinko");
}

function down() {
  for (const id of list(["ps", "-a"])) docker(["rm", "-f", id]);
  for (const id of list(["network", "ls"])) docker(["network", "rm", id]);
  for (const id of new Set(list(["images"]))) docker(["rmi", "-f", id]);
  fs.rmSync(DIR, { recursive: true, force: true });
  console.log("The lab is removed.");
}

const command = { up, attack, down }[process.argv[2]];
if (!command) {
  console.error("Usage: node scripts/lab.mjs up | attack | down");
  process.exit(2);
}
try {
  await command();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
