// Одноразовий nonce для <style>, який створює бібліотека термінала (xterm). CSP сторінки не має 'unsafe-inline' для стилів:
// двигун підставляє випадковий nonce у <meta name="ls-style-nonce"> і дозволяє лише елементи <style> з ним (див. server/guard.js).
// Модуль має імпортуватися ПЕРШИМ у main.tsx, до коду, який створює стилі.
const meta = document.querySelector<HTMLMetaElement>('meta[name="ls-style-nonce"]');
const nonce = meta?.content ?? "";

// У режимі розробки (Vite) двигун сторінку не віддає: плейсхолдер лишається, і патч не потрібен
if (nonce && !nonce.startsWith("__")) {
  const create = document.createElement.bind(document) as typeof document.createElement;
  document.createElement = ((tag: string, options?: ElementCreationOptions) => {
    const el = create(tag, options);
    if (tag.toLowerCase() === "style") (el as HTMLStyleElement).nonce = nonce;
    return el;
  }) as typeof document.createElement;
}
export {};
