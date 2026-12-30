import { AppShell, Loading, Panel } from "@/components/AppShell";
import { LessonFormDialog } from "@/components/lessons/LessonFormDialog";
import { PageError } from "@/components/PageError";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { API_BASE } from "@/const";
import { t } from "@/i18n/messages";
import { errorText, fmtDateTime, fmtWindow } from "@/lib/format";
import { lessonActions, shownLessonStatus } from "@/lib/lessonStatus";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { toast } from "sonner";
import { useLocation, useParams } from "wouter";
import { confirmLessonCancel, confirmLessonDelete, LessonStatusBadge } from "./LessonsPage";

export function LessonDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const [, nav] = useLocation();
  const utils = trpc.useUtils();
  const detail = trpc.teacher.lessons.get.useQuery({ lessonId: id });
  const connections = trpc.teacher.lessons.connections.status.useQuery();
  const connectedProviders = (connections.data ?? []).filter((c) => c.connected).map((c) => c.provider);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const addNote = trpc.teacher.lessons.addNote.useMutation({
    onSuccess: () => {
      setNote("");
      void utils.teacher.lessons.get.invalidate({ lessonId: id });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const retry = trpc.teacher.lessons.retryMeeting.useMutation({
    onSuccess: () => {
      toast.success(t("lessons.list.retried"));
      void utils.teacher.lessons.get.invalidate({ lessonId: id });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const cancel = trpc.teacher.lessons.cancel.useMutation({
    onSuccess: () => {
      toast.success(t("ui.lesson.cancelled"));
      void utils.teacher.lessons.invalidate();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const del = trpc.teacher.lessons.delete.useMutation({
    onSuccess: () => {
      toast.success(t("lessons.list.deleted"));
      void utils.teacher.lessons.list.invalidate();
      nav("/teacher/lessons");
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (detail.error)
    return (
      <AppShell area="teaching">
        <PageError error={detail.error} backHref="/teacher/lessons" onRetry={() => void detail.refetch()} />
      </AppShell>
    );
  if (!detail.data) return <AppShell area="teaching"><Loading /></AppShell>;
  const { lesson, meeting, notes, attendance, records } = detail.data;
  const can = lessonActions(lesson);
  const status = shownLessonStatus(lesson);

  return (
    <AppShell area="teaching" title={lesson.title}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <LessonStatusBadge status={status} />
          <div className="flex flex-wrap items-center gap-2">
            {can.canEdit && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                {t("lessons.list.edit")}
              </Button>
            )}
            {can.canCancel && (
              <Button variant="outline" size="sm" disabled={cancel.isPending} onClick={() => confirmLessonCancel(lesson, () => cancel.mutate({ lessonId: id }))}>
                {t("lessons.list.cancel")}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={del.isPending}
              onClick={() => confirmLessonDelete(lesson, () => del.mutate({ lessonId: id }))}
            >
              {t("lessons.list.delete")}
            </Button>
          </div>
        </div>

        <Panel title={t("lessons.detail.whenTitle")}>
          <p className="text-sm">{fmtWindow(lesson.startsAt, lesson.endsAt)}</p>
          {status === "ENDED" && <p className="mt-1 text-sm text-muted-foreground">{t("ui.lesson.endedNote")}</p>}
          {meeting?.status === "CREATED" && can.canStart && (
            <Button asChild className="mt-3" size="sm">
              <a href={`${API_BASE}/api/lessons/${lesson.id}/join`}>{t("lessons.detail.startMeeting")}</a>
            </Button>
          )}
          {can.canRetryMeeting && meeting?.status === "FAILED" && (
            <div className="mt-2 space-y-2">
              <p className="text-sm text-destructive">{t("lessons.list.meetingFailed")}</p>
              {meeting.lastError && <p className="break-words text-xs text-muted-foreground">{meeting.lastError}</p>}
              <Button variant="outline" size="sm" disabled={retry.isPending} onClick={() => retry.mutate({ lessonId: id })}>
                {t("lessons.list.retry")}
              </Button>
            </div>
          )}
        </Panel>

        <Panel title={t("lessons.detail.attendanceTitle")}>
          {attendance.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("lessons.detail.noAttendance")}</p>
          ) : (
            <ul className="divide-y text-sm">
              {attendance.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 break-words">{a.name ?? t("ui.lesson.formerUser")}{a.isTeacher && <span className="text-muted-foreground"> · {t("ui.lesson.teacherTag")}</span>}</span>
                  <span className="text-muted-foreground">{a.joinedAt ? fmtDateTime(a.joinedAt) : "—"}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t("lessons.detail.recordsTitle")}>
          {records.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("lessons.detail.noRecords")}</p>
          ) : (
            <ul className="divide-y text-sm">
              {records.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                  <span>{t(`lessons.detail.recordKind.${r.kind}`)}</span>
                  <span className="text-muted-foreground">{t(`lessons.detail.captureStatus.${r.captureStatus}`)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t("lessons.detail.notesTitle")}>
          <div className="space-y-3">
            {notes.map((n) => (
              <div key={n.id} className="rounded-lg bg-muted p-3 text-sm">
                <p className="whitespace-pre-wrap">{n.body}</p>
                <p className="mt-1 text-xs text-muted-foreground">{fmtDateTime(n.createdAt)}{n.visibility === "TEACHER_ONLY" ? ` · ${t("lessons.detail.teacherOnly")}` : ""}</p>
              </div>
            ))}
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("lessons.detail.notePlaceholder")} rows={3} />
            <Button size="sm" disabled={!note.trim() || addNote.isPending} onClick={() => addNote.mutate({ lessonId: id, body: note.trim(), visibility: "SHARED" })}>
              {t("lessons.detail.addNote")}
            </Button>
          </div>
        </Panel>
      </div>
      <LessonFormDialog open={editing} onOpenChange={setEditing} connectedProviders={connectedProviders} lesson={lesson} />
    </AppShell>
  );
}
