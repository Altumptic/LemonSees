// WCAG 2.2 AA: контраст пар «текст на поверхні» в темах Glass, Calm і Editorial (і в економному режимі), прямо з токенів src/styles.css.
// Поверхні напівпрозорі, тож кожна пара рахується поверх фону: картинка (найсвітліша й найтемніша точки) → тонування → картка → вкладена поверхня.
// Нова пара тексту й фону має потрапити сюди, інакше тест не побачить, що її зламали.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { THEMES, SPOTS, css, color, lum, ratio, surfaces } from "./theme-tokens.js";


// Текст: ≥ 4.5:1
const TEXT_PAIRS = [
  // основний і другорядний текст на всіх поверхнях
  ...["background", "surface", "ink", "surface-raised", "code-bg", "topbar-bg", "modal-bg", "row-selected", "alert-crit-bg", "alert-warn-bg", "hairline-soft", "live-bg"].map((bg) => ["foreground", bg]),
  ...["background", "surface", "ink", "surface-raised", "code-bg", "topbar-bg", "modal-bg", "row-selected", "hairline-soft"].map((bg) => ["muted-foreground", bg]),
  ...["surface", "modal-bg"].map((bg) => ["caption", bg]), // підписи --caption лише на картках і в меню
  ["fg-display", "background"],
  ["fg-display", "surface"],
  ["fg-display", "ink"],
  ["text-disabled", "surface"],
  ["text-disabled", "background"],
  // посилання й акцент
  ...["background", "surface", "surface-raised", "topbar-bg", "code-bg", "row-selected"].map((bg) => ["primary", bg]),
  ...["background", "surface", "surface-raised"].map((bg) => ["link", bg]),
  // смислові кольори в тексті
  ...["background", "surface", "surface-raised", "topbar-bg", "code-bg"].flatMap((bg) => ["success", "warning", "danger", "info", "sev-high"].map((c) => [c, bg])),
  ["success", "live-bg"],
  ["warning", "alert-warn-bg"],
  // теги важливості
  ["sev-critical-fg", "sev-critical"],
  ["sev-high-fg", "sev-high-bg"],
  ["sev-med-fg", "sev-med-bg"],
  ["sev-low-fg", "sev-low-bg"],
  ["sev-info-fg", "sev-info-bg"],
  // кнопки, аватари, темний блок журналу
  ["primary-foreground", "primary"],
  ["primary-foreground", "primary-hover"],
  ...[1, 2, 3, 4, 5].map((n) => ["primary-foreground", `avatar-${n}`]),
  ["dark-action-foreground", "dark-action"],
  ["dark-action-foreground", "dark-action-hover"],
  ["cta-foreground", "cta"],
  ["cta-foreground", "cta-hover"],
  ["log-fg", "log-bg"],
  ["log-muted", "log-bg"],
];

for (const [theme, vars] of Object.entries(THEMES))
  test(`${theme}: text pairs reach 4.5:1`, () => {
    const bad = [];
    for (const spot of SPOTS) {
      const { at, text } = surfaces(vars, spot);
      for (const [fg, bg] of TEXT_PAIRS) {
        const r = ratio(text(fg, bg), at(bg));
        if (r < 4.5) bad.push(`--${fg} on --${bg} (${spot}) = ${r.toFixed(2)}`);
      }
    }
    assert.deepEqual(bad, []);
  });

// Елементи інтерфейсу й графіки: ≥ 3:1 до поверхні (WCAG 1.4.11)
for (const [theme, vars] of Object.entries(THEMES))
  test(`${theme}: control borders, focus ring, warning icon and data colours reach 3:1`, () => {
    const bad = [];
    for (const spot of SPOTS) {
      const { at, text, get } = surfaces(vars, spot);
      for (const bg of ["surface", "background"]) {
        for (const c of ["control-border", "primary"]) if (ratio(text(c, bg), at(bg)) < 3) bad.push(`${c} on ${bg} (${spot}) ${ratio(text(c, bg), at(bg)).toFixed(2)}`);
      }
      for (const c of ["chart-blocked", "chart-good"]) if (ratio(text(c, "surface"), at("surface")) < 3) bad.push(`${c} (${spot}) ${ratio(text(c, "surface"), at("surface")).toFixed(2)}`);
      if (ratio(get("on-warning"), get("warning")) < 3) bad.push("on-warning");
    }
    assert.deepEqual(bad, []);
  });

test("the three themes, the chart palettes and the base font are as specified", () => {
  const list = (id) => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => THEMES[id][`c${n}`]);
  const dark = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
  assert.deepEqual(list("glass"), dark);
  assert.deepEqual(list("calm"), dark);
  assert.deepEqual(list("editorial"), ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"]);
  assert.equal(THEMES.glass["card-alpha"], "0.52");
  assert.equal(THEMES.calm["card-alpha"], "0.74");
  assert.equal(THEMES.editorial["card-alpha"], "0.86");
  assert.equal(THEMES["glass (eco)"]["card-blur"], "none");
  assert.equal(THEMES["glass (eco)"]["card-alpha"], "0.88");
  assert.match(css, /--ui-size:\s*13\.5px/);
  assert.match(css, /font-size:\s*var\(--ui-size\)/);
});

test("the wallpaper stays within the two colours the contrast is computed against", () => {
  let svg = fs.readFileSync(new URL("../public/wallpaper.svg", import.meta.url), "utf8");
  let prev;
  do {
    prev = svg;
    svg = svg.replace(/<!--[\s\S]*?-->/g, "");
  } while (svg !== prev);
  const { get } = surfaces(THEMES.glass, "bg-peak");
  const [hi, lo] = [lum(get("bg-peak")), lum(get("bg-trough"))];
  const outside = [...svg.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]).filter((c) => { const l = lum(color({}, c)); return l > hi + 0.005 || l < lo - 0.005; });
  assert.deepEqual(outside, []);
});
