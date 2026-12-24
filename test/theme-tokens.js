// Токени трьох тем із src/styles.css для тестів контрасту: каскад блоків, var(), прозорість і накладання на фон.
import assert from "node:assert/strict";
import fs from "node:fs";

export const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "");

// Блоки верхнього рівня `селектор { --x: y; }` у порядку появи
const BLOCKS = [...css.matchAll(/^([^\n{}@][^{}]*?)\{([^{}]*)\}/gm)].map(([, sel, body]) => ({ selectors: sel.split(",").map((x) => x.trim()), body }));
function raw(matching) {
  const ranked = BLOCKS.flatMap((b, order) => b.selectors.filter((s) => matching.includes(s)).map((s) => ({ rank: (s.match(/:root|\[/g) || []).length, order, body: b.body })));
  ranked.sort((a, b) => a.rank - b.rank || a.order - b.order);
  const out = {};
  for (const r of ranked) for (const m of r.body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

// #rrggbb, rgb(r g b / a), var(--x) → [r, g, b, a]
export function color(vars, value) {
  let v = value;
  for (let i = 0; i < 10 && v.includes("var("); i++) v = v.replace(/var\(--([a-z0-9-]+)\)/g, (_, n) => vars[n] ?? "?");
  let m = v.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (m) return [...m.slice(1).map((h) => parseInt(h, 16)), 1];
  m = v.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/);
  return m ? [+m[1], +m[2], +m[3], +m[4]] : null;
}
export const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
export const lin = (c) => {
  c /= 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
export const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

export const THEMES = {};
for (const id of ["glass", "calm", "editorial"]) {
  const sel = [":root", ...(id === "glass" || id === "calm" ? ['[data-theme="glass"]', '[data-theme="calm"]'] : []), `[data-theme="${id}"]`];
  // calm успадковує блок glass (спільний список селекторів), editorial перекриває :root
  const match = id === "glass" ? [":root", '[data-theme="glass"]'] : id === "calm" ? [":root", '[data-theme="calm"]'] : sel;
  THEMES[id] = raw(match);
  THEMES[`${id} (eco)`] = raw([...match, ':root[data-eco="on"]']);
}

/** Непрозорий колір токена `name` на картці (або на сторінці) над точкою `spot` картинки. */
export function surfaces(vars, spot) {
  const get = (n) => {
    const c = color(vars, vars[n] ?? `var(--${n})`);
    assert.ok(c, `token --${n} is missing or not a colour: ${vars[n]}`);
    return c;
  };
  const page = over(get("bg-tint"), over(get(spot), get("bg-color")));
  const card = over(get("surface"), page);
  const at = (bg) => {
    if (bg === "surface") return card;
    if (bg === "background") return page;
    if (bg === "ink" || bg === "topbar-bg") return over(get(bg), page);
    if (bg === "modal-bg") return over(get(bg), card);
    return over(get(bg), card);
  };
  return { at, text: (fg, bg) => over(get(fg), at(bg)), get };
}
export const SPOTS = ["bg-peak", "bg-trough"];
