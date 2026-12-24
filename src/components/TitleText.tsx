// Заголовок сторінки: тонкий, з жирнішим ключовим словом (останнє слово назви; у назві з одного слова — вона вся).
export default function TitleText({ text }: { text: string }) {
  const at = text.trimEnd().lastIndexOf(" ");
  if (at < 0) return <span className="key">{text}</span>;
  return (
    <>
      {text.slice(0, at + 1)}
      <span className="key">{text.slice(at + 1)}</span>
    </>
  );
}
