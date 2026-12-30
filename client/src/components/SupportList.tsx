import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { getLocale, t, type MessageKey } from "@/i18n/messages";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { useState } from "react";

type SupportStudent = RouterOutputs["teacher"]["support"]["students"][number];

const EXAM_TONE = { HIGH: "danger", MEDIUM: "warning", WATCH: "info", NONE: "neutral" } as const;

/** Computed across every course, so it is kept for five minutes instead of refetched per page. */
export const useSupportList = () => trpc.teacher.support.useQuery(undefined, { staleTime: 5 * 60_000 });

export function SupportRow({ student: s }: { student: SupportStudent }) {
  const joined = (parts: string[]) => new Intl.ListFormat(getLocale(), { type: "unit", style: "short" }).format(parts);
  return (
    <li className="space-y-1.5 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 break-words text-sm font-medium">{s.name || "—"}</span>
        {s.examRisk && <StatusBadge tone={EXAM_TONE[s.examRisk.level]}>{t(`growth.level.${s.examRisk.level}`)}</StatusBadge>}
      </div>
      <ul className="space-y-0.5 text-xs text-foreground-secondary">
        {s.lowAverage !== null && <li className="font-medium text-destructive">{t("ui.support.average", { value: s.lowAverage })}</li>}
        {s.examRisk?.reasons.map((r) => <li key={r.code} className="break-words">{t(`growth.reason.${r.code}`, { value: r.value, topics: (r.topics ?? []).join(", ") })}</li>)}
        {s.courses.map((c) => (
          <li key={c.syllabusId} className="break-words">
            {t("ui.support.course", { title: c.title, reasons: joined(c.reasons.map((r) => t(`sa.reason.${r.code}` as MessageKey, { value: r.value }))) })}
          </li>
        ))}
      </ul>
    </li>
  );
}

export function SupportLegend({ threshold }: { threshold: number }) {
  return (
    <details className="mb-3 text-xs text-muted-foreground">
      <summary className="cursor-pointer rounded text-foreground-secondary">{t("ui.support.explain")}</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>{t("ui.support.legendAverage", { threshold })}</li>
        <li>{t("ui.support.legendExam")}</li>
        <li>{t("ui.support.legendCourse")}</li>
      </ul>
    </details>
  );
}

export function SupportRows({ students, limit = 5 }: { students: SupportStudent[]; limit?: number }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="divide-y">{(all ? students : students.slice(0, limit)).map((s) => <SupportRow key={s.studentId} student={s} />)}</ul>
      {!all && students.length > limit && (
        <Button variant="outline" size="sm" className="mt-3 w-full" onClick={() => setAll(true)}>{t("ui.support.showAll", { count: students.length })}</Button>
      )}
    </>
  );
}
