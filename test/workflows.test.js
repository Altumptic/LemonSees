// Ланцюг постачання: кожна стороння дія закріплена повним SHA, а скрипти встановлення залежностей у збірці не запускаються.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const dir = new URL("../.github/workflows/", import.meta.url);
const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => [f, fs.readFileSync(new URL(f, dir), "utf8").split(/\r?\n/)]);

test("every third-party GitHub Action is pinned by a full commit SHA", () => {
  assert.ok(files.length >= 4);
  for (const [f, lines] of files)
    for (const l of lines) {
      const use = /^\s*(?:-\s+)?uses:\s*([^\s#]+)/.exec(l)?.[1];
      if (use && !use.startsWith("./")) assert.match(use, /@[0-9a-f]{40}$/, `${f}: ${use}`);
    }
});

test("workflows never run the install scripts of dependencies", () => {
  for (const [f, lines] of files) for (const l of lines) if (/\bnpm ci\b/.test(l) && !l.trim().startsWith("#")) assert.match(l, /--ignore-scripts/, `${f}: ${l.trim()}`);
});

test("the desktop build switches off what would let others run code inside Glinko", () => {
  const { electronFuses } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).build;
  for (const k of ["runAsNode", "enableNodeOptionsEnvironmentVariable", "enableNodeCliInspectArguments", "grantFileProtocolExtraPrivileges"]) assert.equal(electronFuses[k], false, k);
});

test("the release workflow pushes and attests the image under both names, from one build, and keeps the old name first", () => {
  const rel = fs.readFileSync(new URL("release.yml", dir), "utf8").replace(/\r\n/g, "\n"); // a Windows checkout may turn the line ends into CRLF
  assert.match(rel, /IMAGE: ghcr\.io\/altumptic\/lemonsees\n/);
  assert.match(rel, /IMAGE_GLINKO: ghcr\.io\/altumptic\/glinko\n/);
  assert.equal((rel.match(/docker build /g) || []).length, 1, "one build only: both names must carry the same digest");
  assert.ok(rel.indexOf("subject-name: ${{ env.IMAGE }}") < rel.indexOf("subject-name: ${{ env.IMAGE_GLINKO }}"));
  assert.match(rel, /digest differs between the two names/);
  assert.match(rel, /\*-\*\) ;; \*\) docker tag "\$IMAGE:\$VERSION" "\$IMAGE_GLINKO:latest"/, "a pre-release never becomes latest under the new name either");
});
