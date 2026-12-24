// Перемикач тем: Glass, Calm, Editorial. Кнопка верхньої панелі з меню; той самий список на сторінці налаштувань.
import { Palette } from "lucide-react";
import { MenuItem, MenuLabel, Popover } from "@/components/Popover";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { THEME_IDS, THEME_LABEL, type ThemeId } from "@/lib/themes";

export const THEME_HINT: Record<ThemeId, string> = {
  glass: "Прозоре скло",
  calm: "Спокійна, для довгої роботи",
  editorial: "Як друковане видання",
};

export default function ThemeSwitch({ className }: { className: string }) {
  const { t } = useI18n();
  const { settings, set } = useSettings();
  return (
    <Popover
      align="right"
      width={220}
      label={t("Тема")}
      trigger={(open, toggle) => (
        <button type="button" onClick={toggle} aria-haspopup="dialog" aria-expanded={open} aria-label={`${t("Тема")}: ${THEME_LABEL[settings.theme]}`} title={`${t("Тема")}: ${THEME_LABEL[settings.theme]}`} className={className}>
          <Palette className="h-[18px] w-[18px]" aria-hidden />
        </button>
      )}
    >
      {(close) => (
        <>
          <MenuLabel>{t("Тема")}</MenuLabel>
          {THEME_IDS.map((id) => (
            <MenuItem key={id} active={settings.theme === id} aria-pressed={settings.theme === id} onClick={() => (set({ theme: id }), close())}>
              {THEME_LABEL[id]}
            </MenuItem>
          ))}
          <MenuItem active={settings.eco} aria-pressed={settings.eco} onClick={() => set({ eco: !settings.eco })}>
            {t("Економний режим")}
          </MenuItem>
        </>
      )}
    </Popover>
  );
}
