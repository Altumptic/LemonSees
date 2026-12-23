// Сервер, що обриває TCP до рукостискання SSH: ssh2 тоді повідомляє про помилку двічі (обрив сокета і «Connection lost
// before handshake»). Друга подія без слухача зупиняла весь двигун, разом зі спостереженням за рештою серверів.
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { HostConnection } from "../server/ssh.js";
import { getNetConfig, setNetConfig } from "../server/netproxy.js";

test("a server that resets the connection before the handshake is an error, not a crash of the engine", async (t) => {
  setNetConfig(getNetConfig()); // до читання налаштувань мережі будь-яке підключення заборонене
  let hits = 0;
  const srv = net.createServer((c) => {
    hits++;
    c.on("error", () => {});
    c.once("data", () => c.resetAndDestroy()); // клієнт уже надіслав свою версію
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => srv.close());
  const crashes = [];
  const onCrash = (e) => crashes.push(e.message);
  process.on("uncaughtException", onCrash);
  t.after(() => process.off("uncaughtException", onCrash));

  const statuses = [];
  const conn = new HostConnection({ id: "h_reset", host: "127.0.0.1", port: srv.address().port, user: "u", authType: "password", password: "x" }, (_id, status) => statuses.push(status));
  t.after(() => conn.dispose());
  await assert.rejects(conn.connect());
  await new Promise((r) => setTimeout(r, 200)); // друга подія приходить із закриттям сокета
  assert.ok(hits > 0);
  assert.equal(statuses.at(-1), "error");
  assert.deepEqual(crashes, []);
});
