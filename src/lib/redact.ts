// Режим приватності: приховує IP, імена хостів і користувачів на екрані (display-only). DOM не змінюється:
// діапазони тексту фарбуються через CSS Custom Highlight API (::highlight(ls-redact)), тож React нічого не помічає.
// Без цього API (старі браузери) маркується елемент-батько атрибутом data-redact (CSS у styles.css).
import { findRedactions } from "./redactCore.js";

const NAME = "ls-redact";
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT"]);
const MAX_NODES = 20000;

type HighlightApi = { highlights: Map<string, unknown> };
const hasHighlights = () => typeof CSS !== "undefined" && "highlights" in CSS && typeof (globalThis as { Highlight?: unknown }).Highlight === "function";

export function startRedaction(getTokens: () => string[]): () => void {
  const marked = new Set<Element>();
  let raf = 0;
  let timer = 0;

  const clearMarks = () => {
    for (const el of marked) el.removeAttribute("data-redact");
    marked.clear();
  };

  const scan = () => {
    const tokens = getTokens();
    const root = document.body;
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        const p = n.parentElement;
        if (!p || SKIP.has(p.tagName) || p.closest("[data-no-redact], .xterm")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const ranges: Range[] = [];
    const parents = new Set<Element>();
    let count = 0;
    for (let n = walker.nextNode(); n && count < MAX_NODES; n = walker.nextNode(), count++) {
      const text = n.nodeValue ?? "";
      const hits = findRedactions(text, tokens);
      if (!hits.length) continue;
      if (n.parentElement) parents.add(n.parentElement);
      for (const [a, b] of hits) {
        const r = document.createRange();
        r.setStart(n, a);
        r.setEnd(n, b);
        ranges.push(r);
      }
    }
    if (hasHighlights()) {
      const H = (globalThis as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight;
      (CSS as unknown as HighlightApi).highlights.set(NAME, new H(...ranges));
    } else {
      clearMarks();
      for (const el of parents) (el.setAttribute("data-redact", ""), marked.add(el));
    }
    // значення полів вводу (імена хостів у формах) не є текстовими вузлами: розмиваємо сам елемент
    for (const el of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=password]):not([type=checkbox]):not([type=radio]):not([type=range]), textarea")) {
      if (el.closest("[data-no-redact]")) continue;
      if (findRedactions(el.value, tokens).length) (el.setAttribute("data-redact", ""), marked.add(el));
      else if (marked.has(el)) (el.removeAttribute("data-redact"), marked.delete(el));
    }
  };

  const schedule = () => {
    if (timer) return;
    timer = window.setTimeout(() => {
      timer = 0;
      raf = requestAnimationFrame(scan);
    }, 120);
  };

  const mo = new MutationObserver(schedule);
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  document.addEventListener("input", schedule, true);
  scan();

  return () => {
    mo.disconnect();
    document.removeEventListener("input", schedule, true);
    if (timer) clearTimeout(timer);
    if (raf) cancelAnimationFrame(raf);
    if (hasHighlights()) (CSS as unknown as HighlightApi).highlights.delete(NAME);
    clearMarks();
  };
}
