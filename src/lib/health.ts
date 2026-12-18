/** Назва активної тривоги про стан хоста: "disk:/data" → «Диск /data». */
const NAMES: Record<string, string> = { cpu: "Процесор", mem: "Памʼять", swap: "Swap", disk: "Диск", inode: "Inode", offline: "Немає звʼязку" };

export function alertText(key: string, t: (s: string) => string): string {
  const i = key.indexOf(":");
  const name = i < 0 ? key : key.slice(0, i);
  return `${t(NAMES[name] ?? name)}${i < 0 ? "" : ` ${key.slice(i + 1)}`}`;
}
