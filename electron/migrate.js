// Перенесення конфігу зі старого імені застосунку (ШОК), щоб оновлення не втрачало хости. Після «Стерти всі дані»
// не повторюється: інакше стерті сервери та ключ сховища поверталися б зі старої теки.
import fs from "node:fs";
import path from "node:path";

const ERASED = ".erased";

export function markErased(configDir) {
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(configDir, ERASED), "");
}

export function migrateOldConfig(appData, configDir) {
  if (fs.existsSync(path.join(configDir, "hosts.json")) || fs.existsSync(path.join(configDir, ERASED))) return;
  for (const oldName of ["shok-monitor", "SHOK"]) {
    const oldDir = path.join(appData, oldName, "config");
    if (!fs.existsSync(path.join(oldDir, "hosts.json"))) continue;
    fs.mkdirSync(configDir, { recursive: true });
    for (const f of fs.readdirSync(oldDir)) {
      try {
        fs.copyFileSync(path.join(oldDir, f), path.join(configDir, f));
      } catch {
        /* файл, який не копіюється, не зупиняє перенесення решти */
      }
    }
    return;
  }
}
