// Меню (MENU) і таблиця маршрутів (SECTIONS): жодна сторінка не губиться, шляхи #/секція/вкладка не змінилися.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const src = fs.readFileSync(new URL("../src/nav.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const render = fs.readFileSync(new URL("../scripts/render.cjs", import.meta.url), "utf8");

// SECTIONS: секції та їхні вкладки
const sectionsSrc = src.slice(src.indexOf("export const SECTIONS"), src.indexOf("export const GROUPS"));
const paths = [];
let sec = "";
for (const line of sectionsSrc.split("\n")) {
  const s = /^\s{4}id: "([a-z]+)", label:/.exec(line);
  if (s) sec = s[1];
  const t = /^\s{6}\{ id: "([a-z]+)", label:.*load: \(\) => import\("@\/pages\/(\w+)"\)/.exec(line);
  if (t) {
    paths.push(`${sec}/${t[1]}`);
    assert.ok(fs.existsSync(new URL(`../src/pages/${t[2]}.tsx`, import.meta.url)), `page file ${t[2]}.tsx exists`);
  }
}

// MENU
const menuSrc = src.slice(src.indexOf("export const MENU: MenuGroup[]"), src.indexOf("export const MENU_ITEMS"));
const items = [...menuSrc.matchAll(/\{\s*id: "([a-z]+)", label: "([^"]+)", icon: \w+, path: "([a-z/]+)"([\s\S]*?)owns: \[([^\]]*)\]/g)].map((m) => ({
  id: m[1],
  label: m[2],
  path: m[3],
  owns: [...m[5].matchAll(/"([a-z]+\/[a-z]+)"/g)].map((x) => x[1]),
}));

test("the route table is unchanged: 36 pages, all reachable by #/section/tab", () => {
  assert.equal(paths.length, 36);
  for (const p of ["siem/overview", "soar/incidents", "siem/events", "cti/threats", "edr/endpoints", "ndr/traffic", "soar/rules", "soar/playbooks", "edr/vulns", "grc/compliance", "system/settings"])
    assert.ok(paths.includes(p), p);
});

test("render.cjs only opens routes that exist", () => {
  const used = [...render.matchAll(/"#\/([a-z]+\/[a-z]+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 5);
  assert.deepEqual(used.filter((u) => !paths.includes(u)), []);
});

test("the menu has the three groups and eleven items in plain language", () => {
  assert.deepEqual(
    items.map((i) => i.label),
    ["Огляд", "Інциденти", "Журнал подій", "Атаки й загрози", "Сервери й агенти", "Мережа", "Правила виявлення", "Автоматичні дії", "Вразливості", "Стандарти", "Налаштування"],
  );
  assert.ok(/label: "Моніторинг"/.test(menuSrc) && /label: "Захист"/.test(menuSrc) && /label: "Відповідність"/.test(menuSrc));
  const target = Object.fromEntries(items.map((i) => [i.label, i.path]));
  assert.equal(target["Огляд"], "siem/overview");
  assert.equal(target["Інциденти"], "soar/incidents");
  assert.equal(target["Журнал подій"], "siem/events");
  assert.equal(target["Атаки й загрози"], "cti/threats");
  assert.equal(target["Сервери й агенти"], "edr/endpoints");
  assert.equal(target["Мережа"], "ndr/traffic");
  assert.equal(target["Правила виявлення"], "soar/rules");
  assert.equal(target["Автоматичні дії"], "soar/playbooks");
  assert.equal(target["Вразливості"], "edr/vulns");
  assert.equal(target["Стандарти"], "grc/compliance");
  assert.equal(target["Налаштування"], "system/settings");
});

test("every page of every section belongs to exactly one menu item (nothing is lost)", () => {
  const owner = new Map();
  for (const it of items)
    for (const p of it.owns) {
      assert.ok(paths.includes(p), `${it.id} owns unknown page ${p}`);
      assert.ok(!owner.has(p), `${p} is owned by both ${owner.get(p)} and ${it.id}`);
      owner.set(p, it.id);
    }
  assert.deepEqual(paths.filter((p) => !owner.has(p)), [], "orphan pages (not reachable from the menu or its secondary tab row)");
});

test("each menu item opens a page it owns, and that page comes first in the secondary row", () => {
  for (const it of items) {
    assert.ok(paths.includes(it.path), `${it.id}: ${it.path} is a real page`);
    assert.equal(it.owns[0], it.path, `${it.id}: path is first in owns`);
  }
});

test("the other pages of a menu item are a compact control under the page title, never a row above it", () => {
  const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<SectionNavProvider /);
  assert.doesNotMatch(app, /<SectionNav /);
  assert.match(fs.readFileSync(new URL("../src/components/SectionNav.tsx", import.meta.url), "utf8"), /Ще в цьому розділі/);
  for (const f of ["kit.tsx", "ui.tsx"]) assert.match(fs.readFileSync(new URL(`../src/components/${f}`, import.meta.url), "utf8"), /<SectionNav \/>/, f);
});

test("the section list uses the same words as the menu and the page titles", () => {
  assert.match(src, /"siem\/overview": "Огляд безпеки"/);
  assert.match(src, /"cti\/mitre": "Матриця атак"/);
  assert.match(src, /p === item\.path \? item\.label/);
});
