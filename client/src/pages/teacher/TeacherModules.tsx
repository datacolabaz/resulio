import { confirmThen } from "@/components/ConfirmDialog";
import { PlaceBadge } from "@/components/ActivityBlocks";
import { AppShell, EmptyState, Loading, Panel, Pill } from "@/components/AppShell";
import { MultiFileUpload } from "@/components/FileUpload";
import { CompactGroupStudentPicker, useGroupStudentTargets } from "@/components/GroupStudentPicker";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { MaterialFormDialog, type MaterialInitial } from "@/components/materials/MaterialFormDialog";
import { MaterialLinkButton, MaterialMeta } from "@/components/materials/MaterialMeta";
import { SummaryDialog } from "@/components/questionBank/SummaryDialog";
import { draftFromQuestion, QuestionEditor } from "@/components/QuestionEditor";
import { StatusBadge } from "@/components/StatusBadge";
import { ShareBox, ShareFunnelSummary } from "@/components/ShareBox";
import { MaterialUsageBadge, useMaterialSyllabusUsage } from "@/components/syllabus/CrossLinks";
import { SubmissionReview } from "@/components/SubmissionReview";
import { TaskEngagementList } from "@/components/TaskEngagementList";
import { SqlLabConfigSection } from "@/components/tasks/SqlLab";
import { TaskAiTextDialog, TaskQuizSection } from "@/components/tasks/TaskQuiz";
import { TaskTypeChooser } from "@/components/tasks/TaskTypeChooser";
import { ListFilterBar } from "@/components/ListFilterBar";
import { PageError } from "@/components/PageError";
import { Button } from "@/components/ui/button";
import { EMPTY_QUERY, filterList } from "@/lib/listFilter";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { QuestionPreview } from "@/components/questionBank/QuestionPreview";
import { bankLabel, SectionPicker, SectionSelect, TopicManagerDialog, TopicSelect, useTopics } from "@/components/questionBank/Topics";
import { t } from "@/i18n/messages";
import { errorText, fmtDateTime, fromLocalInput, questionTypeLabel, subscriptionLabel, toLocalInput } from "@/lib/format";
import { recipientsPayload } from "@/lib/groupStudentSelection";
import { fileDownloadUrl } from "@/lib/uploadFile";
import { trpc } from "@/lib/trpc";
import { QUESTION_TYPES } from "@shared/assessment";
import { ChevronDown, ChevronRight, Download, Eye, FileUp, FolderTree, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

const fieldLabel = "text-foreground-secondary";
const filterSelect = "rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground";

type TaskAccessMode = "PUBLIC" | "GROUPS";

function AccessModePicker({ value, onChange }: { value: TaskAccessMode; onChange: (v: TaskAccessMode) => void }) {
  const options: Array<{ mode: TaskAccessMode; label: string; hint: string }> = [
    { mode: "PUBLIC", label: t("modules.accessPublic"), hint: t("modules.accessPublicHint") },
    { mode: "GROUPS", label: t("modules.accessGroups"), hint: t("modules.accessGroupsHint") },
  ];
  return (
    <fieldset>
      <legend className="mb-1 text-sm text-foreground-secondary">{t("modules.accessTitle")}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.mode}
            className={`flex cursor-pointer gap-2 rounded-lg border p-2.5 text-sm ${value === o.mode ? "border-link bg-muted" : "border-border"}`}
          >
            <input type="radio" name="task-access-mode" className="mt-0.5 accent-link" checked={value === o.mode} onChange={() => onChange(o.mode)} />
            <span className="min-w-0">
              <span className="block font-medium">{o.label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{o.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Open-link vs. selected-groups badge on a task card. */
function AccessBadge({ accessMode, groupIds, groupNames }: { accessMode: TaskAccessMode; groupIds: string[]; groupNames: Map<string, string> }) {
  if (accessMode === "PUBLIC") return <Pill>{t("modules.accessBadgePublic")}</Pill>;
  const names = groupIds.map((id) => groupNames.get(id)).filter((n): n is string => !!n);
  return <Pill className="max-w-full break-words">{t("modules.accessBadgeGroups", { groups: names.join(", ") || "—" })}</Pill>;
}

interface AssignmentInitial {
  id: string;
  title: string;
  description: string;
  instructions: string;
  deadline: Date | string;
  groupIds: string[];
  studentIds: number[];
  attachments: Array<{ fileId: string; name: string; size: number }>;
  accessMode: TaskAccessMode;
}

/** Prefilled text for a brand-new task, handed over from the standalone AI chooser flow
 *  (see TaskCreateChooser) -- distinct from `initial`, which means "editing an existing task"
 *  and carries an id, groups, attachments, etc. A draft only ever carries these three fields. */
type AssignmentDraft = { title: string; description: string; instructions: string };

function AssignmentFormDialog({
  open,
  onOpenChange,
  initial,
  draft,
  taskTypeHint,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initial?: AssignmentInitial;
  draft?: AssignmentDraft;
  /** Set only on a brand-new task started from TaskTypeChooser's Quiz/Kod cards -- narrows the
   *  Advanced-options section below to just the matching one instead of showing both. Has no
   *  effect once `initial` was already there to begin with (editing an existing task always
   *  shows everything it has, whatever it mixes). */
  taskTypeHint?: "QUIZ" | "CODE";
  /** Fires once, right after a brand-new task's first save, instead of closing the dialog --
   *  only when `taskTypeHint` is set. The parent then keeps this same dialog open and switches it
   *  into "editing" that task, so the teacher lands directly on the quiz/SQL section with a real
   *  taskId, instead of the dialog closing and having to be reopened from the list. */
  onCreated?: (initial: AssignmentInitial) => void;
}) {
  const utils = trpc.useUtils();
  const [f, setF] = useState({
    title: initial?.title ?? draft?.title ?? "",
    description: initial?.description ?? draft?.description ?? "",
    instructions: initial?.instructions ?? draft?.instructions ?? "",
    deadline: initial ? toLocalInput(initial.deadline) : "",
    attachments: (initial?.attachments ?? []).map((a) => ({ ...a, mimeType: "" })),
    accessMode: initial?.accessMode ?? ("PUBLIC" as TaskAccessMode),
  });
  // A restricted task ignores individual students, so leftovers from open-link days don't reopen as picks.
  const targets = useGroupStudentTargets(initial && { groupIds: initial.groupIds, studentIds: initial.accessMode === "GROUPS" ? [] : initial.studentIds });
  const groupsOnly = f.accessMode === "GROUPS";
  const done = () => { void utils.teacher.tasks.list.invalidate(); onOpenChange(false); };
  const create = trpc.teacher.tasks.create.useMutation({ onError: (e) => toast.error(errorText(e)) });
  const update = trpc.teacher.tasks.update.useMutation({ onError: (e) => toast.error(errorText(e)) });
  const keyQ = trpc.teacher.tasks.answerKey.useQuery({ taskId: initial?.id }, { enabled: open, refetchOnWindowFocus: false });
  const [answerKey, setAnswerKey] = useState<string | null>(null);
  const [keyFromAi, setKeyFromAi] = useState(false);
  const [notifyStudents, setNotifyStudents] = useState(true);
  const keyText = answerKey ?? keyQ.data?.text ?? "";
  useEffect(() => {
    if (open) return;
    setAnswerKey(null);
    setKeyFromAi(false);
    setNotifyStudents(true);
  }, [open]);
  const [aiTextOpen, setAiTextOpen] = useState(false);
  const saveKey = trpc.teacher.tasks.saveAnswerKey.useMutation();
  const draftKey = trpc.teacher.tasks.draftAnswerKey.useMutation({
    onSuccess: (r) => {
      setAnswerKey(r.text);
      setKeyFromAi(true);
      toast.success(t("modules.answerKeyAiDone"));
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const keyAvailable = !!keyQ.data?.available;
  const showAiDraftBadge = keyFromAi || (keyQ.data?.source === "AI_DRAFT" && answerKey === null);
  // Saving the form marks an AI draft as reviewed.
  const keyNeedsSave = keyAvailable && (keyText.trim() !== (keyQ.data?.text ?? "").trim() || keyQ.data?.source === "AI_DRAFT");
  const deadline = fromLocalInput(f.deadline);
  const missingGroups = groupsOnly && !targets.selection.groupIds.length;
  // Advanced section stays collapsed on a brand-new task (nothing to review yet), opens by itself
  // when editing one that already has something worth seeing in it, and is forced open the moment
  // AI-generated text lands in "Təlimat" below, so a teacher who just used the AI dialog (e.g. to
  // generate a set number of open questions) actually sees what was produced instead of it hiding.
  const hasAdvancedContent = !!initial || keyAvailable || !notifyStudents || f.instructions.trim().length > 0 || !!taskTypeHint;
  const [advancedOpen, setAdvancedOpen] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (hasAdvancedContent) setAdvancedOpen("advanced");
  }, [hasAdvancedContent]);
  useEffect(() => {
    if (!open) setAdvancedOpen(undefined);
  }, [open]);
  const submit = async () => {
    if (!deadline) return;
    const attachments = f.attachments.map(({ fileId, name, size }) => ({ fileId, name, size }));
    const recipients = recipientsPayload(targets.selection, targets.students, { kept: targets.kept, groupsOnly });
    const payload = {
      title: f.title,
      description: f.description,
      instructions: f.instructions,
      deadline,
      ...recipients,
      attachments,
      accessMode: f.accessMode,
    };
    let row: { id: string };
    try {
      row = initial ? await update.mutateAsync({ id: initial.id, patch: payload, notifyStudents }) : await create.mutateAsync({ ...payload, notifyStudents });
    } catch {
      return;
    }
    if (keyNeedsSave && (initial || keyText.trim())) {
      try {
        await saveKey.mutateAsync({ taskId: row.id, text: keyText });
      } catch {
        toast.error(t("modules.answerKeySaveFailed"));
      }
    }
    // First save of a Quiz/Kod-tapşırığı task: hand the now-real taskId back instead of closing,
    // so the parent can keep this dialog open, switched into editing that task -- landing the
    // teacher directly on the section they picked the card for.
    if (!initial && taskTypeHint && onCreated) {
      onCreated({ id: row.id, title: f.title, description: f.description, instructions: f.instructions, deadline, groupIds: recipients.groupIds, studentIds: recipients.studentIds, attachments, accessMode: f.accessMode });
      return;
    }
    done();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="flex-row items-center justify-between gap-2">
          <DialogTitle>
            {taskTypeHint && initial
              ? t(taskTypeHint === "QUIZ" ? "modules.quizContinueTitle" : "modules.codeContinueTitle")
              : initial
                ? t("modules.editTaskTitle")
                : t("modules.newTaskTitle")}
          </DialogTitle>
          {/* An already-existing task can still ask AI to rewrite its text in place. A brand-new
             one picks AI vs. manual up front in TaskCreateChooser, so this button isn't repeated
             here -- that was the second AI/upload entry point teachers found confusing. */}
          {initial && <Button type="button" size="sm" variant="outline" onClick={() => setAiTextOpen(true)}><Sparkles className="h-4 w-4" aria-hidden /> {t("modules.aiTextButton")}</Button>}
        </DialogHeader>
        <DialogBody className="grid content-start gap-3">
          <label className="text-sm"><span className={fieldLabel}>{t("common.required", { label: t("common.name") })}</span><Input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <div>
            <p className={`mb-1 text-sm ${fieldLabel}`}>{t("modules.attachments")}</p>
            <MultiFileUpload context="task-attachment" value={f.attachments} onChange={(attachments) => setF({ ...f, attachments })} />
          </div>
          <label className="text-sm"><span className={fieldLabel}>{t("common.description")}</span><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          <label className="text-sm"><span className={fieldLabel}>{t("common.required", { label: t("modules.deadline") })}</span><Input required type="datetime-local" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></label>

          <div className="grid gap-2 rounded-lg border p-3">
            <AccessModePicker value={f.accessMode} onChange={(accessMode) => setF({ ...f, accessMode })} />
            <CompactGroupStudentPicker
              groups={targets.groups}
              students={targets.students}
              value={targets.selection}
              onChange={targets.setSelection}
              groupsOnly={groupsOnly}
              keptCount={targets.kept.length}
              hints={groupsOnly ? { whole: t("modules.taskGroupsOnlyHint"), partial: t("modules.taskGroupsOnlyHint") } : { whole: t("modules.taskGroupWhole"), partial: t("modules.taskGroupPartial") }}
            />
            {missingGroups && <p role="alert" className="text-xs text-destructive">{t("modules.accessGroupsRequired")}</p>}
          </div>

          <Accordion type="single" collapsible value={advancedOpen} onValueChange={(v) => setAdvancedOpen(v || undefined)}>
            <AccordionItem value="advanced" className="rounded-lg border px-3 last:border-b">
              <AccordionTrigger className="py-3">
                <span className="text-left">
                  <span className="block text-sm font-medium">{t("modules.advancedOptions")}</span>
                  <span className="block text-xs font-normal text-muted-foreground">{t("modules.taskAdvancedOptionsHint")}</span>
                </span>
              </AccordionTrigger>
              <AccordionContent className="grid gap-4">
                <label className="text-sm">
                  <span className={fieldLabel}>{t("modules.instructionsField")}</span>
                  <Textarea rows={3} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} />
                </label>

                <div className="text-sm">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="task-answer-key" className={fieldLabel}>{t("modules.answerKey")}</label>
                    {showAiDraftBadge && <StatusBadge tone="warning">{t("modules.answerKeyAiDraftBadge")}</StatusBadge>}
                  </div>
                  <Textarea
                    id="task-answer-key"
                    rows={5}
                    maxLength={8000}
                    disabled={!keyAvailable || draftKey.isPending}
                    placeholder={t("modules.answerKeyPlaceholder")}
                    value={keyText}
                    onChange={(e) => setAnswerKey(e.target.value)}
                  />
                  {keyQ.data && !keyAvailable && <p className="mt-1 text-xs text-muted-foreground">{t("modules.answerKeyUnavailable")}</p>}
                  {keyAvailable && (
                    <>
                      <p className="mt-1 text-xs text-muted-foreground">{t("modules.answerKeyHelp")}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!keyQ.data?.aiEnabled || f.title.trim().length < 2 || draftKey.isPending}
                          onClick={() => {
                            const generate = () =>
                              draftKey.mutate({
                                title: f.title,
                                description: [f.description, f.instructions].filter(Boolean).join("\n\n"),
                                attachments: f.attachments.map(({ fileId, name }) => ({ fileId, name })),
                              });
                            if (keyText.trim()) confirmThen(t("modules.answerKeyReplaceConfirm"), generate);
                            else generate();
                          }}
                        >
                          <Sparkles className="mr-1 h-4 w-4" />
                          {draftKey.isPending ? t("modules.answerKeyAiWorking") : t("modules.answerKeyAi")}
                        </Button>
                        {!keyQ.data?.aiEnabled && <span className="text-xs text-muted-foreground">{t("aiReview.disabledNote")}</span>}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{t("modules.answerKeyDatasetNote")}</p>
                    </>
                  )}
                </div>

                {(!taskTypeHint || taskTypeHint === "QUIZ") &&
                  (initial ? <TaskQuizSection taskId={initial.id} /> : <p className="text-xs text-muted-foreground">{t("modules.quizSaveFirst")}</p>)}

                {(!taskTypeHint || taskTypeHint === "CODE") &&
                  (initial ? <SqlLabConfigSection taskId={initial.id} /> : <p className="text-xs text-muted-foreground">{t("modules.quizSaveFirst")}</p>)}

                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 accent-link" checked={notifyStudents} onChange={(e) => setNotifyStudents(e.target.checked)} />
                  <span className="min-w-0">
                    <span className="block">{t("modules.notifyStudents")}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{t(initial ? "modules.notifyStudentsHintEdit" : "modules.notifyStudentsHint")}</span>
                  </span>
                </label>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
          <Button
            disabled={f.title.trim().length < 2 || !deadline || missingGroups || !targets.ready || create.isPending || update.isPending || saveKey.isPending || draftKey.isPending}
            onClick={() => void submit()}
          >
            {t("modules.saveAndShare")}
          </Button>
        </DialogFooter>
      </DialogContent>
      {initial && (
        <TaskAiTextDialog
          open={aiTextOpen}
          onOpenChange={setAiTextOpen}
          onApply={(r) => setF({ ...f, title: r.title, description: r.description, instructions: r.instructions })}
        />
      )}
    </Dialog>
  );
}

/**
 * Shown the moment a teacher clicks "Yeni tapşırıq", before the real form opens. Teachers found
 * the old flow confusing: the plain creation form itself had a small "AI ilə yarat" button buried
 * in its header, on top of the form's own file-attachment field right below it -- two unrelated
 * upload/AI touchpoints in one screen. This splits them into two separate first steps instead:
 * pick AI or manual up front, and the form you land on afterwards only has the one you chose.
 */
function TaskCreateChooser({ open, onOpenChange, onPickAi, onPickManual }: { open: boolean; onOpenChange: (v: boolean) => void; onPickAi: () => void; onPickManual: () => void }) {
  const options: Array<{ icon: typeof Sparkles; label: string; hint: string; onClick: () => void }> = [
    { icon: Sparkles, label: t("modules.createChooserAiOption"), hint: t("modules.createChooserAiHint"), onClick: onPickAi },
    { icon: FileUp, label: t("modules.createChooserManualOption"), hint: t("modules.createChooserManualHint"), onClick: onPickManual },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{t("modules.createChooserTitle")}</DialogTitle></DialogHeader>
        <DialogBody className="grid gap-3 sm:grid-cols-2">
          {options.map((o) => (
            <button
              key={o.label}
              type="button"
              className="flex flex-col items-start gap-2 rounded-lg border border-border p-4 text-left text-sm transition-colors hover:border-link hover:bg-muted"
              onClick={o.onClick}
            >
              <o.icon className="h-5 w-5 text-link" aria-hidden />
              <span className="font-medium">{o.label}</span>
              <span className="text-xs text-muted-foreground">{o.hint}</span>
            </button>
          ))}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Hover card on the card-level "N nəfər görüb" badge: who, by name. Lazily fetches the full
 * per-student engagement breakdown only once the tooltip actually opens (not one query per card
 * up front -- `engagementSummaryQ` above already covers the glance-level count for every card).
 */
function TaskViewersTooltip({ taskId, children }: { taskId: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const engagementQ = trpc.teacher.tasks.engagement.useQuery({ id: taskId }, { enabled: open });
  const viewers = (engagementQ.data?.students ?? []).filter((s) => s.openedAt);
  const names = viewers.map((s) => s.name ?? s.email ?? `#${s.studentId}`);
  const shown = names.slice(0, 8);
  const more = names.length - shown.length;
  const anonymousOpens = engagementQ.data?.anonymous.opens ?? 0;
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <span className="cursor-default">{children}</span>
      </TooltipTrigger>
      <TooltipContent className="max-w-[16rem]">
        {!engagementQ.data ? (
          <span>{t("modules.viewersLoading")}</span>
        ) : (
          <div className="space-y-0.5">
            {shown.length === 0 && anonymousOpens === 0 ? (
              <div>{t("modules.engagementSummaryNone")}</div>
            ) : (
              shown.map((name, i) => <div key={i} className="break-words">{name}</div>)
            )}
            {more > 0 && <div className="opacity-70">{t("modules.viewersMore", { count: more })}</div>}
            {anonymousOpens > 0 && <div className="opacity-70">{t("modules.viewersAnonymous", { count: anonymousOpens })}</div>}
          </div>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

/** Places 1–3 by first submission time (resubmissions don't count). */
function submissionPlaces(subs: Array<{ id: string; firstSubmittedAt: Date | null; submittedAt: Date | null }>) {
  const timed = subs
    .map((s) => ({ id: s.id, at: s.firstSubmittedAt ?? s.submittedAt }))
    .filter((s): s is { id: string; at: Date } => !!s.at)
    .sort((x, y) => new Date(x.at).getTime() - new Date(y.at).getTime());
  return new Map(timed.slice(0, 3).map((s, i) => [s.id, i + 1]));
}

const isOverdue = (deadline: Date | null) => !!deadline && deadline.getTime() < Date.now();

export function AssignmentsPage() {
  const utils = trpc.useUtils();
  const list = trpc.teacher.tasks.list.useQuery();
  const students = trpc.teacher.students.useQuery();
  const studentByI = new Map((students.data ?? []).map((s) => [s.id, s]));
  const groupsQ = trpc.teacher.groups.list.useQuery();
  const groupNames = new Map((groupsQ.data ?? []).map((g) => [g.id, g.name]));
  const [query, setQuery] = useState(EMPTY_QUERY);
  const shownTasks = filterList(list.data ?? [], query, (a) => ({
    text: [a.title, a.description, ...a.groupIds.map((id) => groupNames.get(id) ?? "")].join(" "),
    title: a.title,
    groupIds: a.groupIds,
    status: isOverdue(a.deadline) ? "overdue" : "open",
    createdAt: a.createdAt,
    due: a.deadline,
  }));
  // Glance-level "N görüb / N yükləyib" shown directly on every card, no click needed: one bulk
  // query for the whole list instead of a per-card lazy fetch.
  const engagementSummaryQ = trpc.teacher.tasks.engagementSummary.useQuery();
  const engagementSummaryOf = new Map((engagementSummaryQ.data ?? []).map((s) => [s.taskId, s]));
  const [typeChooserOpen, setTypeChooserOpen] = useState(false);
  const [createChooserOpen, setCreateChooserOpen] = useState(false);
  const [aiCreateOpen, setAiCreateOpen] = useState(false);
  // A brand-new task in progress: `draft` from the AI chooser, `hint` from the Quiz/Kod cards
  // (see TaskTypeChooser), and `initial` filled in by AssignmentFormDialog's onCreated once the
  // first save has actually happened -- the same object just gains that field, so the dialog
  // stays open and switches from "creating" to "editing" the task it just made.
  const [creating, setCreating] = useState<{ draft?: AssignmentDraft; hint?: "QUIZ" | "CODE"; initial?: AssignmentInitial } | null>(null);
  const [materialCreateOpen, setMaterialCreateOpen] = useState(false);
  const [editing, setEditing] = useState<AssignmentInitial | null>(null);
  const [shareId, setShareId] = useState<string | null>(null);
  const [submissionsId, setSubmissionsId] = useState<string | null>(null);
  const reviewsQ = trpc.teacher.tasks.reviews.useQuery(
    { taskId: submissionsId ?? "" },
    { enabled: !!submissionsId, refetchInterval: (q) => (q.state.data?.reviews.some((r) => r.status === "PENDING" && !r.stale) ? 4000 : false) },
  );
  const reviewBySubmission = new Map((reviewsQ.data?.reviews ?? []).map((r) => [r.submissionId, r]));
  // A finished review may have auto-graded its submission; reload the grades shown on the cards.
  const pendingReviews = (reviewsQ.data?.reviews ?? []).filter((r) => r.status === "PENDING").length;
  const lastPending = useRef(pendingReviews);
  useEffect(() => {
    if (pendingReviews < lastPending.current) void utils.teacher.tasks.list.invalidate();
    lastPending.current = pendingReviews;
  }, [pendingReviews, utils]);
  const refreshReviews = () => { void utils.teacher.tasks.list.invalidate(); void reviewsQ.refetch(); };
  const setAutoGrade = trpc.teacher.tasks.setAutoGrade.useMutation({
    onSuccess: () => void reviewsQ.refetch(),
    onError: (e) => toast.error(errorText(e)),
  });
  const engagementQ = trpc.teacher.tasks.engagement.useQuery(
    { id: shareId ?? submissionsId ?? "" },
    { enabled: !!shareId || !!submissionsId, refetchInterval: 30_000 },
  );
  const remove = trpc.teacher.tasks.remove.useMutation({
    onSuccess: () => void utils.teacher.tasks.list.invalidate(),
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <AppShell area="teaching">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button onClick={() => setTypeChooserOpen(true)}>{t("modules.newTask")}</Button>
        </div>
        {!!list.data?.length && (
          <ListFilterBar
            query={query}
            onChange={setQuery}
            groups={groupsQ.data ?? []}
            statuses={[{ value: "open", label: t("ui.filter.open") }, { value: "overdue", label: t("ui.filter.overdue") }]}
            sorts={["newest", "oldest", "due", "title"]}
            shown={shownTasks.length}
            total={list.data.length}
          />
        )}
        {list.isLoading ? <Loading /> : list.error ? (
          <PageError error={list.error} backHref="/teacher" backLabel={t("ui.missing.home")} onRetry={() => void list.refetch()} />
        ) : !list.data?.length ? (
          <EmptyState title={t("modules.noTasks")} body={t("modules.noTasksBody")} />
        ) : !shownTasks.length ? (
          <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">{t("ui.filter.noMatches")}</p>
        ) : (
          <div className="grid items-start gap-4 md:grid-cols-2">
            {shownTasks.map((a) => (
              <Panel
                key={a.id}
                title={a.title}
                action={
                  <button
                    type="button"
                    className="cursor-pointer disabled:cursor-default"
                    aria-label={t("modules.viewSubmissions")}
                    onClick={() => setSubmissionsId(submissionsId === a.id ? null : a.id)}
                  >
                    <Pill>{t("modules.submissions", { count: a.submissions.length })}</Pill>
                  </button>
                }
              >
                <p className="break-words text-sm text-foreground-secondary">{a.description}</p>
                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {t("modules.deadlineValue", { date: fmtDateTime(a.deadline) })}
                  {isOverdue(a.deadline) && <StatusBadge tone="neutral">{t("ui.filter.overdue")}</StatusBadge>}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <AccessBadge accessMode={a.accessMode} groupIds={a.groupIds} groupNames={groupNames} />
                  {a.answerKeyState === "AI_DRAFT" && (
                    <button type="button" className="cursor-pointer" onClick={() => setEditing(a)}>
                      <StatusBadge tone="warning">{t("modules.answerKeyAiDraftBadge")}</StatusBadge>
                    </button>
                  )}
                  {a.answerKeyState === "GENERATING" && <span className="text-xs text-muted-foreground">{t("modules.answerKeyGenerating")}</span>}
                </div>
                {(() => {
                  const summary = engagementSummaryOf.get(a.id);
                  if (!summary) return null;
                  if (!summary.viewedCount && !summary.downloadCount) {
                    return <p className="mt-2 text-xs text-muted-foreground">{t("modules.engagementSummaryNone")}</p>;
                  }
                  return (
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <TaskViewersTooltip taskId={a.id}>
                        <span className="flex items-center gap-1">
                          <Eye className="h-3.5 w-3.5" aria-hidden />
                          {t("modules.engagementSummaryViewed", { count: summary.viewedCount })}
                        </span>
                      </TaskViewersTooltip>
                      {summary.downloadCount > 0 && (
                        <span className="flex items-center gap-1">
                          <Download className="h-3.5 w-3.5" aria-hidden />
                          {t("modules.engagementSummaryDownloaded", { count: summary.downloadCount })}
                        </span>
                      )}
                    </div>
                  );
                })()}
                {a.attachments.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {a.attachments.map((file) => (
                      <li key={file.fileId}>
                        <a href={fileDownloadUrl(file.fileId)} className="rounded-lg border border-border bg-muted px-2 py-1 text-xs text-link underline-offset-2 hover:underline">
                          {file.name}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {submissionsId === a.id && a.submissions.length > 0 && (
                  <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
                    {a.submissions.map((s) => {
                      const student = studentByI.get(s.studentId);
                      const place = submissionPlaces(a.submissions).get(s.id);
                      return (
                        <li key={s.id} className="p-2.5 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="flex min-w-0 flex-wrap items-center gap-2">
                              <span className="min-w-0 break-words font-medium">{student?.name ?? student?.email ?? `#${s.studentId}`}</span>
                              {place && <PlaceBadge place={place} />}
                            </span>
                            {s.status === "LATE" ? <StatusBadge tone="warning">{t("student.late")}</StatusBadge> : <StatusBadge tone="success">{t("student.onTime")}</StatusBadge>}
                          </div>
                          {s.submittedAt && <p className="mt-1 text-xs text-muted-foreground">{t("modules.submittedAt", { date: fmtDateTime(s.submittedAt) })}</p>}
                          {s.files.length > 0 && (
                            <ul className="mt-1.5 flex flex-wrap gap-1.5">
                              {s.files.map((file) => (
                                <li key={file.fileId}>
                                  <a href={fileDownloadUrl(file.fileId)} className="rounded-lg border border-border bg-muted px-2 py-1 text-xs text-link underline-offset-2 hover:underline">
                                    {file.name}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          )}
                          <SubmissionReview
                            key={`${s.id}:${s.gradedAt ?? ""}`}
                            submission={s}
                            review={reviewBySubmission.get(s.id)}
                            autoGrade={!!reviewsQ.data?.autoGrade.enabled}
                            onChanged={refreshReviews}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
                {submissionsId === a.id && a.submissions.length > 0 && reviewsQ.data && !reviewsQ.data.ai.enabled && (
                  <p className="mt-2 text-xs text-muted-foreground">{t("aiReview.disabledNote")}</p>
                )}
                {submissionsId === a.id && reviewsQ.data?.ai.enabled && (
                  <div className="mt-2 text-xs">
                    <label className="flex items-center gap-2" title={t("aiReview.autoGradeHelp")}>
                      <input
                        type="checkbox"
                        className="accent-link"
                        disabled={setAutoGrade.isPending || !reviewsQ.data.autoGrade.available}
                        checked={reviewsQ.data.autoGrade.enabled}
                        onChange={(e) => setAutoGrade.mutate({ taskId: a.id, enabled: e.target.checked })}
                      />
                      {t("aiReview.autoGrade")}
                    </label>
                    {!reviewsQ.data.autoGrade.available && <p className="mt-1 text-muted-foreground">{t("aiReview.autoGradeUnavailable")}</p>}
                  </div>
                )}
                {submissionsId === a.id && <TaskEngagementList data={engagementQ.data} />}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setShareId(shareId === a.id ? null : a.id)}>{t("common.share")}</Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(a)}>{t("common.edit")}</Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:bg-danger-surface hover:text-destructive"
                    disabled={remove.isPending}
                    onClick={() => confirmThen(t("modules.deleteTaskConfirm"), () => remove.mutate({ id: a.id }))}
                  >
                    {t("common.delete")}
                  </Button>
                </div>
                {shareId === a.id && (
                  <div className="mt-3">
                    <ShareBox
                      path={`/task/${a.shareCode}`}
                      fileName={`resulio-task-${a.shareCode}`}
                      tracking={{ targetType: "TASK", targetId: a.shareCode, campaign: "task_share" }}
                      onTracked={() => void engagementQ.refetch()}
                    />
                    <ShareFunnelSummary data={engagementQ.data?.funnel} showSubmitted />
                  </div>
                )}
              </Panel>
            ))}
          </div>
        )}
      </div>
      <TaskTypeChooser
        open={typeChooserOpen}
        onOpenChange={setTypeChooserOpen}
        onPick={(type) => {
          setTypeChooserOpen(false);
          if (type === "ADI") setCreateChooserOpen(true);
          else if (type === "QUIZ") setCreating({ hint: "QUIZ" });
          else if (type === "CODE") setCreating({ hint: "CODE" });
          else setMaterialCreateOpen(true);
        }}
      />
      <TaskCreateChooser
        open={createChooserOpen}
        onOpenChange={setCreateChooserOpen}
        onPickManual={() => { setCreateChooserOpen(false); setCreating({}); }}
        onPickAi={() => { setCreateChooserOpen(false); setAiCreateOpen(true); }}
      />
      <TaskAiTextDialog
        open={aiCreateOpen}
        onOpenChange={setAiCreateOpen}
        onApply={(r) => { setAiCreateOpen(false); setCreating({ draft: r }); }}
      />
      {creating && (
        <AssignmentFormDialog
          open
          onOpenChange={(v) => { if (!v) setCreating(null); }}
          draft={creating.draft}
          initial={creating.initial}
          taskTypeHint={creating.hint}
          onCreated={(created) => setCreating((c) => (c ? { ...c, initial: created } : c))}
        />
      )}
      {editing && <AssignmentFormDialog open onOpenChange={(v) => !v && setEditing(null)} initial={editing} />}
      {materialCreateOpen && <MaterialFormDialog open onOpenChange={setMaterialCreateOpen} />}
    </AppShell>
  );
}

export function LibraryPage() {
  return (
    <AppShell area="teaching">
      <Tabs defaultValue={new URLSearchParams(window.location.search).get("tab") === "materials" ? "materials" : "bank"} className="min-h-screen">
        <TabsList>
          <TabsTrigger value="bank">{t("modules.questionBank")}</TabsTrigger>
          <TabsTrigger value="materials">{t("nav.materials")}</TabsTrigger>
        </TabsList>
        <TabsContent value="bank" className="pt-3"><QuestionBankTab /></TabsContent>
        <TabsContent value="materials" className="pt-3"><MaterialsTab /></TabsContent>
      </Tabs>
    </AppShell>
  );
}

function QuestionBankTab() {
  const utils = trpc.useUtils();
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [source, setSource] = useState("");
  const [topicId, setTopicId] = useState("");
  const topics = useTopics();
  const topicList = topics.data ?? [];
  const bank = trpc.teacher.questions.bank.useQuery({
    search: search || undefined,
    type: (type || undefined) as never,
    source: (source || undefined) as never,
    topicId: topicId || undefined,
  });
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [newSection, setNewSection] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Changing any filter changes which rows are even on screen, so a selection made under the old
  // filter must not silently carry over to the new one -- the teacher could tick "select all" while
  // filtered to one section, narrow the filter to a different section expecting a fresh checklist,
  // and still act on the FIRST section's ids without that filtered view ever showing them again.
  // Clearing on every filter change keeps "what's selected" always matching "what's currently shown".
  useEffect(() => setSelected(new Set()), [search, type, source, topicId]);
  const [topicsOpen, setTopicsOpen] = useState(false);
  // Collapsed by default -- a bank of 10-15 questions used to mean 10-15 screens of options to
  // scroll past just to find one. Each row now shows only its stem + tags until clicked open.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleExpanded = (id: string) => setExpanded((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const done = () => {
    setEditing(null);
    void utils.teacher.questions.bank.invalidate();
    void utils.teacher.questionTopics.list.invalidate();
  };
  const create = trpc.teacher.questions.create.useMutation({
    onSuccess: (q) => {
      done();
      const label = bankLabel(topicList, q);
      if (label) toast.success(t("qbank.filedAs", { ref: label }));
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const update = trpc.teacher.questions.update.useMutation({ onSuccess: done, onError: (e) => toast.error(errorText(e)) });
  const move = trpc.teacher.questionTopics.move.useMutation({
    onSuccess: (r) => {
      toast.success(t("qbank.moved", { count: r.count }));
      setSelected(new Set());
      done();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const removeSelected = trpc.teacher.questions.remove.useMutation({
    onSuccess: (r) => {
      if (r.deleted) toast.success(t("qbank.deleted", { count: r.deleted }));
      if (r.inUse) toast.error(t("qbank.deleteSkipped", { count: r.inUse }));
      setSelected(new Set());
      done();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const rows = bank.data ?? [];
  const toggle = (id: string, on: boolean) => setSelected((cur) => { const next = new Set(cur); if (on) next.add(id); else next.delete(id); return next; });
  // Belt-and-suspenders on top of clearing `selected` on every filter change above: the actual
  // move/delete calls act on this intersection with the CURRENTLY rendered rows, never on `selected`
  // directly, so a bulk action can never reach a question that isn't part of what the teacher is
  // looking at right now, even if some future change left a stale id in `selected`.
  const visibleSelectedIds = rows.filter((q) => selected.has(q.id)).map((q) => q.id);
  return (
    <div className="space-y-4">
      {/* Actions on their own row, "+ Yeni sual" the one primary button -- previously these sat
         inline with the filters (same row, same visual weight), so it wasn't obvious at a glance
         which controls narrow the list and which ones do something. Filters get their own row below. */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
        <Button variant="outline" className="min-w-0" onClick={() => setTopicsOpen(true)}><FolderTree className="mr-1 h-4 w-4" aria-hidden />{t("qbank.topics.manage")}</Button>
        <Button variant="outline" className="min-w-0" asChild><Link href="/teacher/library/import"><FileUp className="mr-1 h-4 w-4" aria-hidden />{t("qimport.open")}</Link></Button>
        <Button className="col-span-2 sm:col-span-1" onClick={() => setEditing("new")}>{t("modules.newQuestion")}</Button>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Input className="sm:max-w-xs" placeholder={t("common.search")} aria-label={t("common.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="grid grid-cols-2 gap-2 sm:contents">
          <TopicSelect topics={topicList} value={topicId} onChange={setTopicId} emptyLabel={t("qbank.allTopics")} ariaLabel={t("qbank.filterTopic")} className={`col-span-2 min-w-0 sm:max-w-[16rem] ${filterSelect}`} />
          <select className={`min-w-0 ${filterSelect}`} aria-label={t("modules.filterType")} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">{t("modules.allTypes")}</option>
            {QUESTION_TYPES.map((k) => <option key={k} value={k}>{questionTypeLabel(k)}</option>)}
          </select>
          <select className={`min-w-0 ${filterSelect}`} aria-label={t("modules.filterSource")} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">{t("modules.allSources")}</option>
            <option value="MANUAL">{t("modules.sourceManual")}</option>
            <option value="AI">AI</option>
          </select>
        </div>
      </div>
      {visibleSelectedIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted p-3 text-sm">
          <span>{t("qbank.selected", { count: visibleSelectedIds.length })}</span>
          <SectionSelect
            topics={topicList}
            value=""
            disabled={move.isPending}
            onChange={(sectionId) => sectionId && move.mutate({ questionIds: visibleSelectedIds, sectionId })}
            emptyLabel={t("qbank.moveTo")}
            ariaLabel={t("qbank.moveTo")}
            className={filterSelect}
          />
          <span className="text-xs text-muted-foreground">{t("qbank.moveNote")}</span>
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            disabled={removeSelected.isPending}
            onClick={() => confirmThen(t("qbank.deleteConfirm", { count: visibleSelectedIds.length }), () => removeSelected.mutate({ ids: visibleSelectedIds }))}
          >
            <Trash2 className="mr-1 h-4 w-4" aria-hidden />
            {t("qbank.deleteSelected")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>{t("common.cancel")}</Button>
        </div>
      )}
      {editing === "new" && (
        <Panel title={t("modules.newQuestionTitle")}>
          <SectionPicker className="mb-4" value={newSection} onChange={setNewSection} />
          {newSection ? (
            <QuestionEditor hideTopic busy={create.isPending} onCancel={() => setEditing(null)} onSubmit={(question) => create.mutate({ question, sectionId: newSection })} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("qbank.pickSectionFirst")}</p>
          )}
        </Panel>
      )}
      <Panel>
        {bank.isLoading ? <Loading /> : !rows.length ? <p className="text-sm text-muted-foreground">{t("modules.noQuestions")}</p> : (
          <ul className="divide-y">
            <li className="pb-2">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input type="checkbox" className="accent-link" checked={rows.every((q) => selected.has(q.id))} onChange={(e) => setSelected(new Set(e.target.checked ? rows.map((q) => q.id) : []))} />
                {t("qbank.selectAll")}
              </label>
            </li>
            {rows.map((q) => (
              <li key={q.id} className="py-3">
                {editing === q.id ? (
                  <QuestionEditor hideTopic={!!q.sectionId} initial={draftFromQuestion(q)} busy={update.isPending} onCancel={() => setEditing(null)} onSubmit={(question) => update.mutate({ id: q.id, question })} />
                ) : (
                  <div className="flex items-start gap-3">
                    <input type="checkbox" className="mt-1 accent-link" aria-label={t("qbank.selectQuestion")} checked={selected.has(q.id)} onChange={(e) => toggle(q.id, e.target.checked)} />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        className="flex w-full min-w-0 items-start gap-2 text-left"
                        aria-expanded={expanded.has(q.id)}
                        onClick={() => toggleExpanded(q.id)}
                      >
                        {expanded.has(q.id) ? (
                          <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        ) : (
                          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium text-link">{bankLabel(topicList, q) ?? t("qbank.unsorted")}</span>
                          {/* Always clamped to one line -- this is the row's title bar, not the full
                             question; QuestionPreview below shows the untruncated text once expanded,
                             so showing it unclamped here too would just repeat it. */}
                          <span className="line-clamp-1 block break-words text-sm">{q.text}</span>
                        </span>
                      </button>
                      <div className="mt-1 flex flex-wrap gap-2 pl-6 text-xs text-muted-foreground">
                        <span>{questionTypeLabel(q.type)}</span><span>· {t("common.points", { count: q.points })}</span>
                        {!q.sectionId && q.topic && <span>· {q.topic}</span>}{q.skill && <span>· {q.skill}</span>}
                        {q.source === "AI" && <StatusBadge tone="info" icon={Sparkles}>AI</StatusBadge>}
                      </div>
                      {expanded.has(q.id) && (
                        <div className="mt-2 border-t border-border pl-6 pt-2">
                          <QuestionPreview q={q} onChangeAnswer={() => setEditing(q.id)} />
                        </div>
                      )}
                    </div>
                    <Button size="sm" variant="outline" onClick={() => setEditing(q.id)}>{t("common.edit")}</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <TopicManagerDialog open={topicsOpen} onOpenChange={setTopicsOpen} />
    </div>
  );
}

function MaterialsTab() {
  const utils = trpc.useUtils();
  const list = trpc.teacher.tasks.materials.useQuery();
  const groupsQ = trpc.teacher.groups.list.useQuery();
  const [query, setQuery] = useState(EMPTY_QUERY);
  const shownMaterials = filterList(list.data ?? [], query, (m) => ({
    text: [m.title, m.description, m.subject].join(" "),
    title: m.title,
    groupIds: m.groupIds,
    status: "",
    createdAt: m.uploadedAt,
  }));
  const engagementSummaryQ = trpc.teacher.tasks.materialEngagementSummary.useQuery();
  const engagementSummaryOf = new Map((engagementSummaryQ.data ?? []).map((s) => [s.materialId, s]));
  const syllabusUsage = useMaterialSyllabusUsage();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<MaterialInitial | null>(null);
  const [shareId, setShareId] = useState<string | null>(null);
  const [activityId, setActivityId] = useState<string | null>(null);
  const [aiPicking, setAiPicking] = useState(false);
  const [aiSection, setAiSection] = useState<{ id: string; name: string } | null>(null);
  const topics = useTopics();
  const activityQ = trpc.teacher.tasks.materialActivity.useQuery({ id: activityId ?? "" }, { enabled: !!activityId });
  const shareFunnelQ = trpc.teacher.tasks.materialShareFunnel.useQuery({ id: shareId ?? "" }, { enabled: !!shareId, refetchInterval: 30_000 });
  const remove = trpc.teacher.tasks.removeMaterial.useMutation({
    onSuccess: () => void utils.teacher.tasks.materials.invalidate(),
    onError: (e) => toast.error(errorText(e)),
  });
  const pickAiSection = (sectionId: string) => {
    const section = (topics.data ?? []).find((s) => s.id === sectionId);
    if (!section) return;
    if (!section.questionCount) {
      toast.error(t("qbank.summary.needsQuestions"));
      return;
    }
    setAiSection({ id: section.id, name: section.name });
    setAiPicking(false);
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-3">
        {aiPicking ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <SectionSelect
              topics={topics.data ?? []}
              value=""
              onChange={pickAiSection}
              emptyLabel={t("qbank.summary.pickSection")}
              ariaLabel={t("qbank.summary.pickSection")}
              className={filterSelect}
            />
            <Button size="sm" variant="ghost" onClick={() => setAiPicking(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        ) : (
          <Button variant="outline" onClick={() => setAiPicking(true)}>
            <Sparkles className="mr-1 h-4 w-4" aria-hidden /> {t("qbank.summary.fromMaterials")}
          </Button>
        )}
        <Button onClick={() => setOpen(true)}>{t("modules.newMaterial")}</Button>
      </div>
      {!!list.data?.length && (
        <ListFilterBar query={query} onChange={setQuery} groups={groupsQ.data ?? []} sorts={["newest", "oldest", "title"]} shown={shownMaterials.length} total={list.data.length} />
      )}
      {list.isLoading ? <Loading /> : list.error ? <PageError error={list.error} backHref="/teacher" backLabel={t("ui.missing.home")} onRetry={() => void list.refetch()} /> : !list.data?.length ? <EmptyState title={t("modules.noMaterials")} body={t("modules.noMaterialsBody")} /> : !shownMaterials.length ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">{t("ui.filter.noMatches")}</p>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shownMaterials.map((m) => (
            <Panel
              key={m.id}
              title={m.title}
              action={
                <button
                  type="button"
                  className="cursor-pointer text-xs text-link underline-offset-2 hover:underline"
                  onClick={() => setActivityId(activityId === m.id ? null : m.id)}
                >
                  {t("modules.viewActivity")}
                </button>
              }
            >
              {m.description && <p className="line-clamp-3 break-words text-sm text-foreground-secondary">{m.description}</p>}
              {m.subject && <p className="mt-1 break-words text-xs text-muted-foreground">{m.subject}</p>}
              <MaterialMeta meta={m.meta} />
              {engagementSummaryOf.has(m.id) && (() => {
                const summary = engagementSummaryOf.get(m.id)!;
                return (
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground" aria-live="polite">
                    <span className="flex items-center gap-1"><Eye className="h-3.5 w-3.5" aria-hidden />{t("modules.engagementSummaryViewed", { count: summary.viewedCount })}</span>
                    <span className="flex items-center gap-1"><Download className="h-3.5 w-3.5" aria-hidden />{t("modules.engagementSummaryDownloaded", { count: summary.downloadCount })}</span>
                  </div>
                );
              })()}
              <MaterialUsageBadge count={syllabusUsage.get(m.id)} />
              {m.meta.url ? (
                <MaterialLinkButton url={m.meta.url} />
              ) : (
                m.fileId && (
                  <a href={fileDownloadUrl(m.fileId)} className="mt-2 inline-block max-w-full break-all rounded-lg border border-border bg-muted px-2 py-1 text-xs text-link underline-offset-2 hover:underline">
                    {m.fileName}
                  </a>
                )
              )}
              {activityId === m.id && (
                !activityQ.data ? <Loading /> : !activityQ.data.eligible.length ? (
                  <p className="mt-3 text-xs text-muted-foreground">{t("modules.noRecipientsYet")}</p>
                ) : (
                  <ul className="mt-3 divide-y divide-border rounded-xl border border-border text-xs">
                    {activityQ.data.eligible.map((e) => (
                      <li key={e.studentId} className="flex flex-wrap items-center justify-between gap-2 p-2">
                        <span className="min-w-0 break-words font-medium">{e.name ?? e.email ?? `#${e.studentId}`}</span>
                        <span className="flex gap-1.5">
                          {e.downloadedAt ? (
                            <StatusBadge tone="success">{t("modules.downloaded")}</StatusBadge>
                          ) : e.viewedAt ? (
                            <StatusBadge tone="info">{t("modules.viewed")}</StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">{t("modules.notViewedShort")}</StatusBadge>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setShareId(shareId === m.id ? null : m.id)}>{t("common.share")}</Button>
                <Button size="sm" variant="outline" onClick={() => setEditing(m)}>{t("common.edit")}</Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:bg-danger-surface hover:text-destructive"
                  disabled={remove.isPending}
                  onClick={() => confirmThen(t("modules.deleteMaterialConfirm"), () => remove.mutate({ id: m.id }))}
                >
                  {t("common.delete")}
                </Button>
              </div>
              {shareId === m.id && (
                <div className="mt-3">
                  <ShareBox
                    path={`/material/${m.shareCode}`}
                    fileName={`resulio-material-${m.shareCode}`}
                    tracking={{ targetType: "MATERIAL", targetId: m.shareCode, campaign: "material_share" }}
                    onTracked={() => void shareFunnelQ.refetch()}
                  />
                  <ShareFunnelSummary data={shareFunnelQ.data} showOpensAndDownloads={false} />
                </div>
              )}
            </Panel>
          ))}
        </div>
      )}
      {open && <MaterialFormDialog open onOpenChange={setOpen} />}
      {editing && <MaterialFormDialog open onOpenChange={(v) => !v && setEditing(null)} initial={editing} />}
      {aiSection && <SummaryDialog sectionId={aiSection.id} sectionName={aiSection.name} onClose={() => setAiSection(null)} />}
    </div>
  );
}

export function UsagePage() {
  const workspace = trpc.teacher.workspace.useQuery();
  const w = workspace.data;
  const u = w?.usage;
  return (
    <AppShell area="teaching">
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title={t("modules.plan")}>
          {!w ? <Loading /> : (
            <>
              <div className="break-words text-sm text-muted-foreground">{w.title}</div>
              <div className="text-2xl font-semibold">{subscriptionLabel(w.subscriptionStatus)}</div>
              <p className="mt-2 text-sm text-muted-foreground">{t("modules.planNote")}</p>
            </>
          )}
        </Panel>
        <Panel title={t("modules.aiUsage")}>
          {!u ? <Loading /> : (
            <>
              <div className="text-2xl font-semibold">{u.used} / {u.limit}</div>
              <div
                className="mt-3 h-2 rounded-full bg-muted"
                role="progressbar"
                aria-label={t("modules.aiUsageBar", { used: u.used, limit: u.limit })}
                aria-valuemin={0}
                aria-valuemax={u.limit}
                aria-valuenow={u.used}
              >
                <div className="h-2 rounded-full bg-link" style={{ width: `${Math.min(100, (u.used / u.limit) * 100)}%` }} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{t("modules.aiUsageNote")}</p>
            </>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
