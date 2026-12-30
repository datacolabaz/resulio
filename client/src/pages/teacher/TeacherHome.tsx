import { AssessmentActivity } from "@/components/ActivityCards";
import { AppShell, EmptyState, ErrorNote, Loading, Panel, StatCard } from "@/components/AppShell";
import { PageError } from "@/components/PageError";
import { StatusBadge } from "@/components/StatusBadge";
import { SupportLegend, SupportRows, useSupportList } from "@/components/SupportList";
import { WhatsNewCards } from "@/components/WhatsNew";
import { TeacherHomeSyllabi } from "@/components/syllabus/CrossLinks";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/messages";
import { fmtWindow, liveLabel, typeLabel } from "@/lib/format";
import { liveStatus } from "@/lib/status";
import { trpc } from "@/lib/trpc";
import { Link } from "wouter";

const linkClass = "text-sm text-link underline-offset-4 hover:underline";

export default function TeacherHome() {
  const dash = trpc.teacher.dashboard.useQuery();
  const groups = trpc.teacher.groups.list.useQuery();
  const pending = trpc.teacher.results.pendingReviews.useQuery({});
  const support = useSupportList();
  const d = dash.data;

  return (
    <AppShell area="teaching">
      {dash.error && !d ? (
        <PageError error={dash.error} backHref="/teacher" backLabel={t("ui.missing.home")} onRetry={() => void dash.refetch()} />
      ) : !d ? (
        <Loading />
      ) : (
        <div className="space-y-6">
          <WhatsNewCards area="teaching" />
          <AssessmentActivity />
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard
              label={t("home.activeGroups")}
              value={groups.data?.length ?? "…"}
              hint={!groups.data ? undefined : t("common.studentsCount", { count: groups.data.reduce((s, g) => s + g.studentCount, 0) })}
            />
            <StatCard label={t("home.upcomingExams")} value={d.upcoming.length} hint={t("home.draftsCount", { count: d.drafts })} />
            <StatCard label={t("home.averageScore")} value={d.resultCount ? `${d.averageScore}%` : "—"} hint={t("ui.average.hint")} />
            <StatCard label={t("home.toReview")} value={pending.data?.length ?? "…"} />
          </div>
          <div className="grid gap-6 xl:grid-cols-3">
            <Panel className="xl:col-span-2" title={t("home.activeAndUpcoming")} action={<Link href="/teacher/assessments" className={linkClass}>{t("common.all")}</Link>}>
              {d.upcoming.length === 0 ? (
                d.examCount > 0 ? (
                <EmptyState
                  title={t("ui.home.noActiveExams")}
                  body={t("ui.home.noActiveExamsBody", { count: d.examCount })}
                  action={
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button asChild variant="outline"><Link href="/teacher/assessments">{t("ui.home.allExams")}</Link></Button>
                      <Button asChild><Link href="/teacher/assessments/new">{t("nav.newExam")}</Link></Button>
                    </div>
                  }
                />
                ) : (
                <EmptyState
                  title={t("home.noExams")}
                  body={t("home.noExamsBody")}
                  action={
                    <Button asChild>
                      <Link href="/teacher/assessments/new">{t("nav.newExam")}</Link>
                    </Button>
                  }
                />
                )
              ) : (
                <ul className="divide-y">
                  {d.upcoming.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <Link href={`/teacher/assessments/${a.id}`} className="min-w-0 flex-1 hover:underline">
                        <div className="break-words font-medium">{a.title}</div>
                        <div className="text-xs text-muted-foreground">{typeLabel(a.type)} · {fmtWindow(a.startAt, a.endAt)}</div>
                      </Link>
                      <StatusBadge {...liveStatus(a.liveStatus)}>{liveLabel(a.liveStatus)}</StatusBadge>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title={t("ui.support.title")}>
              {support.error ? (
                <ErrorNote error={support.error} />
              ) : !support.data ? (
                <Loading />
              ) : (
                <>
                  <SupportLegend threshold={support.data.threshold} />
                  {support.data.students.length ? <SupportRows students={support.data.students} /> : <p className="text-sm text-muted-foreground">{t("ui.support.none")}</p>}
                </>
              )}
            </Panel>
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            <Panel className="xl:col-span-2" title={t("home.recentResults")} action={<Link href="/teacher/results" className={linkClass}>{t("common.all")}</Link>}>
              {d.recentResults.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("home.noRecentResults")}</p>
              ) : (
                <ul className="divide-y">
                  {d.recentResults.map((r) => (
                    <li key={r.id}>
                      <Link href={`/teacher/results/${r.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:underline">
                        <span className="min-w-0 break-words">{r.studentName} · <span className="text-muted-foreground">{r.assessmentTitle}</span></span>
                        <span className="font-semibold">{r.percentage}%</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title={t("home.weakTopics")}>
              {d.weakTopics.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t(d.topicsJudged ? "analytics.noWeakTopics" : "home.notEnoughData")}</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {d.weakTopics.map((tp) => (
                    <li key={tp.topic} className="flex justify-between gap-3"><span className="min-w-0 break-words">{tp.topic}</span><span className="font-semibold">{tp.accuracyPercentage}%</span></li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
          <TeacherHomeSyllabi />
        </div>
      )}
    </AppShell>
  );
}
