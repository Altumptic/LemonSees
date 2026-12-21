// «+ Фільтр»: невеликий поповер із додатковими умовами (пошук, стан, походження, лише прострочені).
import { useI18n } from "@/lib/i18n";
import { Popover } from "@/components/Popover";
import { Button, FilterButton } from "@/components/kit";
import { NO_FILTERS, activeFilterCount, type Filters } from "./logic";
import { STATUSES, STATUS_LABEL } from "./shared";

const field = "min-h-[36px] w-full rounded-[var(--r-btn)] border border-[var(--control-border)] bg-[var(--surface)] px-3 text-[13.5px]";

export function ExtraFilters({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  const { t } = useI18n();
  // Лічильник без важливості й сервера: вони мають власні кнопки поруч.
  const n = activeFilterCount({ ...value, sev: "all", host: "all" });
  const set = (p: Partial<Filters>) => onChange({ ...value, ...p });
  return (
    <Popover
      width={320}
      trigger={(open, toggle) => (
        <FilterButton
          label={n ? "Фільтри" : "Фільтр"}
          value={n ? String(n) : undefined}
          dashed={!n}
          active={n > 0}
          onClick={toggle}
          aria-haspopup="dialog"
          aria-expanded={open}
        />
      )}
    >
      {(close) => (
        <div role="group" aria-label={t("Додаткові фільтри")} className="space-y-3 p-2">
          <label className="block">
            <span className="mb-1 block text-[13px] text-muted-foreground">{t("Пошук за назвою, ID чи IP")}</span>
            <input value={value.q} onChange={(e) => set({ q: e.target.value })} maxLength={80} autoComplete="off" className={field} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[13px] text-muted-foreground">{t("Стан")}</span>
            <select value={value.status} onChange={(e) => set({ status: e.target.value })} className={field}>
              <option value="all">{t("усі")}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(STATUS_LABEL[s])}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[13px] text-muted-foreground">{t("Походження")}</span>
            <select value={value.origin} onChange={(e) => set({ origin: e.target.value as Filters["origin"] })} className={field}>
              <option value="all">{t("усі")}</option>
              <option value="auto">{t("створені Glinko автоматично")}</option>
              <option value="manual">{t("створені вручну")}</option>
            </select>
          </label>
          <label className="flex min-h-[34px] cursor-pointer items-center gap-2.5 text-[13.5px]">
            <input type="checkbox" checked={value.overdueOnly} onChange={(e) => set({ overdueOnly: e.target.checked })} className="h-[18px] w-[18px] accent-[var(--primary)]" />
            {t("Лише ті, що порушують строк реакції")}
          </label>
          <div className="flex justify-between gap-2 border-t border-[var(--hairline-soft)] pt-3">
            <Button onClick={() => onChange({ ...NO_FILTERS, sev: value.sev, host: value.host })} disabled={!n}>
              {t("Скинути")}
            </Button>
            <Button variant="dark" onClick={close}>
              {t("Готово")}
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}
