// Command names: the new Glinko names exist next to the old LemonSees ones; every bin target and launcher exists.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

test("every bin entry points at an existing file", () => {
  for (const [name, target] of Object.entries(pkg.bin)) assert.ok(fs.existsSync(path.join(root, target)), `${name} -> ${target}`);
});

test("old command names are kept and the new ones share their targets", () => {
  assert.equal(pkg.bin.lemonsees, "server/lemonsees.js");
  assert.equal(pkg.bin["lemonsees-check"], "server/cli.js");
  assert.equal(pkg.bin.glinko, pkg.bin.lemonsees);
  assert.equal(pkg.bin["glinko-check"], pkg.bin["lemonsees-check"]);
});

test("launchers: old ones stay, new wrappers exist and delegate to them", () => {
  for (const f of ["lemonsees.sh", "LemonSees.bat", "glinko.sh", "Glinko.bat"]) assert.ok(fs.existsSync(path.join(root, f)), f);
  assert.match(fs.readFileSync(path.join(root, "glinko.sh"), "utf8"), /lemonsees\.sh/);
  assert.match(fs.readFileSync(path.join(root, "Glinko.bat"), "utf8"), /LemonSees\.bat/);
});
