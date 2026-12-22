// WCAG 2.2 AA: контраст пар «текст на поверхні» у світлій (Clay) і темній темі, прямо з токенів src/styles.css.
// Нова пара тексту й фону має потрапити сюди, інакше тест не побачить, що її зламали.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");

function block(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `no block ${selector}`);
  return css.slice(start, css.indexOf("\n}", start));
}
function tokens(selector) {
  const out = {};
  for (const m of block(selector).matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2];
  return out;
}
const THEMES = {
  light: tokens(":root"),
  dark: { ...tokens(":root"), ...tokens(':root[data-theme="dark"]') },
};

const lin = (c) => {
  c /= 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (hex) => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const over = (fg, bg, alpha) => "#" + rgb(fg).map((c, i) => Math.round(c * alpha + rgb(bg)[i] * (1 - alpha)).toString(16).padStart(2, "0")).join("");

// Текст: ≥ 4.5:1
const TEXT_PAIRS = [
  // основний і другорядний текст на всіх поверхнях
  ...["background", "surface", "ink", "surface-raised", "code-bg", "topbar-bg", "row-selected", "alert-crit-bg", "alert-warn-bg", "hairline-soft", "live-bg"].map((bg) => ["foreground", bg]),
  ...["background", "surface", "ink", "surface-raised", "code-bg", "topbar-bg", "row-selected", "hairline-soft"].map((bg) => ["muted-foreground", bg]),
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
  ["primary-foreground", "info"],
  ["primary-foreground", "success"],
  ["primary-foreground", "warning"],
  ["primary-foreground", "c5"],
  ["dark-action-foreground", "dark-action"],
  ["dark-action-foreground", "dark-action-hover"],
  ["cta-foreground", "cta-hover"],
  ["log-fg", "log-bg"],
  ["log-muted", "log-bg"],
];

for (const [theme, t] of Object.entries(THEMES))
  test(`${theme}: text pairs reach 4.5:1`, () => {
    const bad = [];
    for (const [fg, bg] of TEXT_PAIRS) {
      assert.ok(t[fg] && t[bg], `${theme}: token --${fg} or --${bg} is missing or not a #rrggbb colour`);
      const r = ratio(t[fg], t[bg]);
      if (r < 4.5) bad.push(`--${fg} ${t[fg]} on --${bg} ${t[bg]} = ${r.toFixed(2)}`);
    }
    assert.deepEqual(bad, []);
  });

for (const [theme, t] of Object.entries(THEMES))
  test(`${theme}: the call-to-action keeps the brand fill (accepted ~4.0:1 exception) and its hover reaches 4.5:1`, () => {
    // Accepted exception (DESIGN.md): the brand fill #C4643A with white is ~4.0:1; only the hover state must reach AA.
    assert.ok(ratio(t["cta-foreground"], t["cta"]) >= 3.9, `cta ${ratio(t["cta-foreground"], t["cta"]).toFixed(2)}`);
    assert.ok(ratio(t["cta-foreground"], t["cta-hover"]) >= 4.5, `cta-hover ${ratio(t["cta-foreground"], t["cta-hover"]).toFixed(2)}`);
    assert.ok(lum(t["cta-hover"]) < lum(t["cta"]), "hover is darker than the fill");
  });

for (const [theme, t] of Object.entries(THEMES))
  test(`${theme}: control borders, checkboxes and the warning icon reach 3:1`, () => {
    for (const bg of ["surface", "background", "surface-raised"]) assert.ok(ratio(t["control-border"], t[bg]) >= 3, `control-border on ${bg} ${ratio(t["control-border"], t[bg]).toFixed(2)}`);
    assert.ok(ratio(t["on-warning"], t["warning"]) >= 3, `warning icon ${ratio(t["on-warning"], t["warning"]).toFixed(2)}`);
  });

// Елементи інтерфейсу й графіки: ≥ 3:1 до поверхні (WCAG 1.4.11)
for (const [theme, t] of Object.entries(THEMES))
  test(`${theme}: focus ring and data colours reach 3:1 on cards`, () => {
    const bad = [];
    for (const bg of ["surface", "background", "ink", "topbar-bg"]) {
      const ring = over(t["primary"], t[bg], 0.8); // --ring = primary на 80 %
      if (ratio(ring, t[bg]) < 3) bad.push(`ring on ${bg} ${ratio(ring, t[bg]).toFixed(2)}`);
    }
    // --chart-suspicious (#D9884F, задано брендом) дає ~2.8:1 на білому: це заливка стовпчика, значення завжди дублюються числом/легендою,
    // тому тут перевіряємо лише кольори, що несуть самостійний смисл (заблоковано, добре).
    for (const c of ["chart-blocked", "chart-good"]) {
      const r = ratio(t[c], t["surface"]);
      if (r < 3) bad.push(`--${c} on surface ${r.toFixed(2)}`);
    }
    assert.deepEqual(bad, []);
  });

test("the base interface font is 13.5px", () => {
  assert.match(css, /--ui-size:\s*13\.5px/);
  assert.match(css, /font-size:\s*var\(--ui-size\)/);
});
