import { AppShell, EmptyState, Loading, Panel } from "@/components/AppShell";
import { confirmThen } from "@/components/ConfirmDialog";
import { LessonFormDialog } from "@/components/lessons/LessonFormDialog";
import { PageError } from "@/components/PageError";
import { StatusBadge, type Tone } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/messages";
import { errorText, fmtWindow } from "@/lib/format";
import { lessonActions, shownLessonStatus } from "@/lib/lessonStatus";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import type { LessonStatus, MeetingProvider } from "@shared/lessonIntegration";
import { useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

type ListedLesson = RouterOutputs["teacher"]["lessons"]["list"][number];

const LESSON_TONE: Record<LessonStatus, Tone> = { SCHEDULED: "info", LIVE: "success", ENDED: "neutral", CANCELLED: "danger" };

export function LessonStatusBadge({ status }: { status: LessonStatus }) {
  return <StatusBadge tone={LESSON_TONE[status]}>{t(`lessons.status.${status}`)}</StatusBadge>;
}

type LessonRef = { title: string; startsAt: Date; endsAt: Date };
const lessonSubject = (l: LessonRef) => ({ name: l.title, detail: fmtWindow(l.startsAt, l.endsAt) });

export const confirmLessonCancel = (l: LessonRef, run: () => void) =>
  confirmThen({ title: t("ui.lesson.cancelTitle"), subject: lessonSubject(l), body: t("ui.lesson.cancelBody"), confirmLabel: t("ui.lesson.cancelYes") }, run);

export const confirmLessonDelete = (l: LessonRef, run: () => void) =>
  confirmThen({ title: t("ui.lesson.deleteTitle"), subject: lessonSubject(l), body: t("lessons.list.deleteConfirm"), confirmLabel: t("ui.lesson.deleteYes") }, run);

function meetingNote(meetingStatus: "PENDING" | "CREATED" | "FAILED" | null, lastError?: string | null) {
  if (meetingStatus === "CREATED" || meetingStatus === null) return null;
  if (meetingStatus === "FAILED")
    return (
      <div className="space-y-1 rounded-lg bg-danger-surface px-3 py-2 text-sm text-destructive">
        <p>{t("lessons.list.meetingFailed")}</p>
        {lastError && <p className="break-words text-xs opacity-80">{lastError}</p>}
      </div>
    );
  return <p className="rounded-lg bg-warning-surface px-3 py-2 text-sm text-warning">{t("lessons.list.meetingPending")}</p>;
}

export function LessonsPage() {
  const utils = trpc.useUtils();
  const list = trpc.teacher.lessons.list.useQuery();
  const connections = trpc.teacher.lessons.connections.status.useQuery();
  const [dialog, setDialog] = useState<"closed" | "new" | ListedLesson>("closed");
  const cancel = trpc.teacher.lessons.cancel.useMutation({
    onSuccess: () => {
      toast.success(t("ui.lesson.cancelled"));
      void utils.teacher.lessons.list.invalidate();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const del = trpc.teacher.lessons.delete.useMutation({
    onSuccess: () => {
      toast.success(t("lessons.list.deleted"));
      void utils.teacher.lessons.list.invalidate();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const retry = trpc.teacher.lessons.retryMeeting.useMutation({
    onSuccess: () => {
      toast.success(t("lessons.list.retried"));
      void utils.teacher.lessons.list.invalidate();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const connectedProviders: MeetingProvider[] = (connections.data ?? []).filter((c) => c.connected).map((c) => c.provider);

  return (
    <AppShell area="teaching">
      <div className="space-y-5">
        <div className="flex justify-end">
          <Button onClick={() => setDialog("new")}>{t("lessons.list.new")}</Button>
        </div>

        {list.isLoading ? (
          <Loading />
        ) : list.error ? (
          <PageError error={list.error} backHref="/teacher" backLabel={t("ui.missing.home")} onRetry={() => void list.refetch()} />
        ) : !list.data?.length ? (
          <EmptyState title={t("lessons.list.empty")} body={t("lessons.list.emptyBody")} action={<Button onClick={() => setDialog("new")}>{t("lessons.list.new")}</Button>} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {list.data.map((lesson) => {
              const can = lessonActions(lesson);
              return (
              <Panel key={lesson.id} title={lesson.title} action={<LessonStatusBadge status={shownLessonStatus(lesson)} />}>
                <div className="space-y-2 text-sm">
                  <p className="text-foreground-secondary">{fmtWindow(lesson.startsAt, lesson.endsAt)}</p>
                  {can.canRetryMeeting && meetingNote(lesson.meeting?.status ?? null, lesson.meeting?.lastError)}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button asChild variant="secondary" size="sm">
                      <Link href={`/teacher/lessons/${lesson.id}`}>{t("lessons.list.openDetail")}</Link>
                    </Button>
                    {can.canRetryMeeting && lesson.meeting?.status === "FAILED" && (
                      <Button variant="outline" size="sm" disabled={retry.isPending} onClick={() => retry.mutate({ lessonId: lesson.id })}>
                        {t("lessons.list.retry")}
                      </Button>
                    )}
                    {can.canEdit && (
                      <Button variant="outline" size="sm" onClick={() => setDialog(lesson)}>
                        {t("lessons.list.edit")}
                      </Button>
                    )}
                    {can.canCancel && (
                      <Button variant="outline" size="sm" disabled={cancel.isPending} onClick={() => confirmLessonCancel(lesson, () => cancel.mutate({ lessonId: lesson.id }))}>
                        {t("lessons.list.cancel")}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={del.isPending}
                      onClick={() => confirmLessonDelete(lesson, () => del.mutate({ lessonId: lesson.id }))}
                    >
                      {t("lessons.list.delete")}
                    </Button>
                  </div>
                </div>
              </Panel>
              );
            })}
          </div>
        )}
      </div>
      <LessonFormDialog
        open={dialog !== "closed"}
        onOpenChange={(o) => !o && setDialog("closed")}
        connectedProviders={connectedProviders}
        lesson={dialog === "closed" || dialog === "new" ? null : dialog}
      />
    </AppShell>
  );
}
