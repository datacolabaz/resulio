import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n/messages";
import { isFiltered, type ListQuery, type ListSort } from "@/lib/listFilter";
import { Search } from "lucide-react";

const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm text-foreground sm:w-auto";

/** Search box, group and status filters and the order, above a list of cards. */
export function ListFilterBar({
  query,
  onChange,
  groups,
  statuses = [],
  sorts,
  shown,
  total,
}: {
  query: ListQuery;
  onChange: (next: ListQuery) => void;
  groups: readonly { id: string; name: string }[];
  statuses?: readonly { value: string; label: string }[];
  sorts: readonly ListSort[];
  shown: number;
  total: number;
}) {
  const set = (patch: Partial<ListQuery>) => onChange({ ...query, ...patch });
  return (
    <div role="search" className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
      <div className="relative col-span-2 min-w-0 sm:w-64">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input type="search" className="pl-9" value={query.search} onChange={(e) => set({ search: e.target.value })} placeholder={t("common.search")} aria-label={t("common.search")} />
      </div>
      {groups.length > 0 && (
        <select className={`${selectClass} sm:max-w-56`} aria-label={t("ui.filter.group")} value={query.groupId} onChange={(e) => set({ groupId: e.target.value })}>
          <option value="">{t("ui.filter.allGroups")}</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      )}
      {statuses.length > 0 && (
        <select className={selectClass} aria-label={t("ui.filter.status")} value={query.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="">{t("ui.filter.allStatuses")}</option>
          {statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      )}
      <select className={selectClass} aria-label={t("ui.filter.sort")} value={query.sort} onChange={(e) => set({ sort: e.target.value as ListSort })}>
        {sorts.map((s) => <option key={s} value={s}>{t(`ui.sort.${s}`)}</option>)}
      </select>
      {isFiltered(query) && (
        <span className="col-span-2 flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          {t("ui.filter.shown", { shown, total })}
          <Button size="sm" variant="ghost" onClick={() => onChange({ ...query, search: "", groupId: "", status: "" })}>{t("ui.filter.reset")}</Button>
        </span>
      )}
    </div>
  );
}
