import { and, asc, desc, eq, inArray } from "drizzle-orm";
import {
  assessments,
  attempts,
  groupMembers,
  groups,
  questions,
  resultItems,
  results,
  taskSubmissions,
  tasks,
  users,
  versionQuestions,
} from "../../drizzle/schema";
import { SUPPORT_SCORE_THRESHOLD } from "../../shared/assessment";
import { requireDb, type DbOrTx } from "../db";
import { assignedStudentIds, getTargets, ownedAssessment, summary } from "./assessments";
import { AppError } from "./errors";
import {
  bestPerStudent,
  questionStats,
  rank,
  rankableQuestion,
  round1,
  scoreDistribution,
  summarizeScores,
  topicStats,
  type ItemRow,
} from "./engine";
import { visibilityForResults } from "./attempts";
import { activeStudentIdsOfGroups, assertGroupOwner, assertTeacherHasStudent } from "./groups";
import { rosterStudentIds } from "./taskAccess";
import * as tasksModule from "./tasks";
import type { TeacherScope } from "./access";

async function resultsOfAssessments(assessmentIds: string[]) {
  if (!assessmentIds.length) return [];
  return requireDb()
    .select({ r: results, studentName: users.name })
    .from(results)
    .innerJoin(users, eq(users.id, results.studentId))
    .where(inArray(results.assessmentId, assessmentIds));
}

type ResultRow = Awaited<ReturnType<typeof resultsOfAssessments>>[number];

/**
 * The one rule behind every teacher-facing average: each student counts once per exam, with their
 * best attempt, and all those results weigh the same. The home page, Analytics and the group page
 * use it, so the same results never show two different averages.
 */
export function bestPerStudentAndExam<T extends { r: { assessmentId: string; studentId: number; percentage: number; durationSeconds: number } }>(rows: readonly T[]): T[] {
  const byExam = new Map<string, T[]>();
  for (const x of rows) byExam.set(x.r.assessmentId, [...(byExam.get(x.r.assessmentId) ?? []), x]);
  return [...byExam.values()].flatMap((list) => {
    const best = new Set(bestPerStudent(list.map((x) => x.r)));
    return list.filter((x) => best.has(x.r));
  });
}

async function itemsOfResults(resultIds: string[]): Promise<(ItemRow & { resultId: string })[]> {
  if (!resultIds.length) return [];
  const rows = await requireDb().select().from(resultItems).where(inArray(resultItems.resultId, resultIds));
  return rows.map((r) => ({
    resultId: r.resultId,
    questionId: r.versionQuestionId,
    status: r.status,
    earned: r.earned,
    topic: r.topic,
    skill: r.skill,
  }));
}

/** Exam-level overview: participation, completion, distribution and averages. */
export async function assessmentAnalytics(scope: TeacherScope, assessmentId: string) {
  const db = requireDb();
  const a = await ownedAssessment(scope, assessmentId);
  const assigned = await assignedStudentIds(assessmentId);
  const rows = await resultsOfAssessments([assessmentId]);
  const best = bestPerStudent(rows.map((x) => ({ ...x.r, studentName: x.studentName })));
  const started = await db
    .selectDistinct({ studentId: attempts.studentId })
    .from(attempts)
    .where(eq(attempts.assessmentId, assessmentId));
  const scores = best.map((r) => r.percentage);
  const stats = summarizeScores(scores);
  const assignedCount = assigned.length;
  const startedCount = started.length;
  const completedCount = best.length;
  return {
    assessment: summary(a),
    assignedCount,
    startedCount,
    completedCount,
    participationRate: assignedCount ? round1((completedCount / assignedCount) * 100) : 0,
    completionRate: startedCount ? round1((completedCount / startedCount) * 100) : 0,
    averageScore: stats.average,
    medianScore: stats.median,
    highestScore: stats.highest,
    lowestScore: stats.lowest,
    averageDurationSeconds: best.length ? Math.round(best.reduce((s, r) => s + r.durationSeconds, 0) / best.length) : 0,
    pendingReviewCount: best.reduce((s, r) => s + r.pendingReviewCount, 0),
    distribution: scoreDistribution(scores),
  };
}

export async function ranking(scope: TeacherScope, assessmentId: string) {
  await ownedAssessment(scope, assessmentId);
  const rows = await resultsOfAssessments([assessmentId]);
  const best = bestPerStudent(rows.map((x) => ({ ...x.r, studentName: x.studentName })));
  return rank(best).map((r) => ({
    rank: r.rank,
    resultId: r.id,
    studentId: r.studentId,
    studentName: r.studentName,
    percentage: r.percentage,
    earnedPoints: r.earnedPoints,
    totalPoints: r.totalPoints,
    correctCount: r.correctCount,
    totalQuestions: r.correctCount + r.wrongCount + r.unansweredCount + r.pendingReviewCount,
    durationSeconds: r.durationSeconds,
    pendingReviewCount: r.pendingReviewCount,
  }));
}

/** Live bank questions (by id) the teacher has flagged as doubtful themselves — see `questions.flagged`. */
async function flaggedSourceIds(sourceQuestionIds: (string | null)[], db: DbOrTx) {
  const ids = [...new Set(sourceQuestionIds.filter((id): id is string => !!id))];
  if (!ids.length) return new Set<string>();
  const rows = await db.select({ id: questions.id }).from(questions).where(and(inArray(questions.id, ids), eq(questions.flagged, true)));
  return new Set(rows.map((r) => r.id));
}

/** Per-question accuracy across every version of the assessment, hardest first. */
export async function questionAnalytics(scope: TeacherScope, assessmentId: string) {
  const db = requireDb();
  await ownedAssessment(scope, assessmentId);
  const rows = await resultsOfAssessments([assessmentId]);
  const items = await itemsOfResults(rows.map((r) => r.r.id));
  const versionIds = [...new Set(rows.map((r) => r.r.versionId))];
  const qs = versionIds.length
    ? await db.select().from(versionQuestions).where(inArray(versionQuestions.versionId, versionIds)).orderBy(asc(versionQuestions.position))
    : [];
  const flagged = await flaggedSourceIds(qs.map((q) => q.sourceQuestionId), db);
  const questionRows = qs.map((q) => {
    const stats = questionStats(items.filter((i) => i.questionId === q.id), q.points);
    return {
      questionId: q.id,
      sourceQuestionId: q.sourceQuestionId,
      versionId: q.versionId,
      position: q.position,
      text: q.text,
      type: q.type,
      topic: q.topic,
      flagged: !!q.sourceQuestionId && flagged.has(q.sourceQuestionId),
      ...stats,
    };
  });
  return {
    questions: [...questionRows].sort((x, y) => x.accuracyPercentage - y.accuracyPercentage),
    mostMissed: questionRows.filter(rankableQuestion).sort((x, y) => y.wrongPercentage - x.wrongPercentage).slice(0, 5),
    topics: topicStats(items),
    skills: topicStats(items.filter((i) => i.skill), "skill"),
  };
}

export async function groupAnalytics(scope: TeacherScope, groupId: string) {
  const db = requireDb();
  const group = await assertGroupOwner(scope, groupId);
  const memberIds = await activeStudentIdsOfGroups([groupId]);
  const teacherAssessments = await db
    .select()
    .from(assessments)
    .where(eq(assessments.providerWorkspaceId, scope.workspaceId))
    .orderBy(desc(assessments.createdAt));
  const related: typeof teacherAssessments = [];
  for (const a of teacherAssessments) {
    const t = await getTargets(a.id);
    if (t.groupIds.includes(groupId)) related.push(a);
  }
  const rows = (await resultsOfAssessments(related.map((a) => a.id))).filter((r) => memberIds.includes(r.r.studentId));
  const items = await itemsOfResults(rows.map((r) => r.r.id));

  const byAssessment = related.map((a) => {
    const best = bestPerStudent(rows.filter((r) => r.r.assessmentId === a.id).map((r) => r.r));
    const s = summarizeScores(best.map((b) => b.percentage));
    return {
      ...summary(a),
      completedCount: best.length,
      participationRate: memberIds.length ? round1((best.length / memberIds.length) * 100) : 0,
      averageScore: s.average,
      medianScore: s.median,
    };
  });

  const bestRows = bestPerStudentAndExam(rows);
  const perStudent = new Map<number, { studentId: number; studentName: string | null; scores: number[]; totalDuration: number }>();
  for (const r of bestRows) {
    const cur = perStudent.get(r.r.studentId) ?? { studentId: r.r.studentId, studentName: r.studentName, scores: [], totalDuration: 0 };
    cur.scores.push(r.r.percentage);
    cur.totalDuration += r.r.durationSeconds;
    perStudent.set(r.r.studentId, cur);
  }
  const studentRanking = rank(
    [...perStudent.values()].map((s) => ({
      studentId: s.studentId,
      studentName: s.studentName,
      percentage: round1(s.scores.reduce((x, y) => x + y, 0) / s.scores.length),
      durationSeconds: s.totalDuration,
      examCount: s.scores.length,
    })),
  );

  const vqIds = [...new Set(items.map((i) => i.questionId))];
  const vqs = vqIds.length ? await db.select().from(versionQuestions).where(inArray(versionQuestions.id, vqIds)) : [];
  const groupFlagged = await flaggedSourceIds(vqs.map((q) => q.sourceQuestionId), db);
  const questionRows = vqs
    .map((q) => ({
      questionId: q.id,
      sourceQuestionId: q.sourceQuestionId,
      text: q.text,
      topic: q.topic,
      flagged: !!q.sourceQuestionId && groupFlagged.has(q.sourceQuestionId),
      ...questionStats(items.filter((i) => i.questionId === q.id), q.points),
    }))
    .filter((q) => q.attempts > 0);
  const topics = topicStats(items);

  // Tasks ("tapşırıq") have no score or topic to analyze — just a completion level, which is what
  // this gives: for every task reaching this group, how many of its members have turned something
  // in. Kept separate from the exam-based numbers above rather than blended into `history`.
  const groupTasks = (await db.select().from(tasks).where(eq(tasks.providerWorkspaceId, scope.workspaceId))).filter((t) =>
    t.groupIds.includes(groupId),
  );
  const taskSubs = groupTasks.length
    ? await db.select().from(taskSubmissions).where(inArray(taskSubmissions.taskId, groupTasks.map((t) => t.id)))
    : [];
  const taskProgress = groupTasks
    .map((t) => {
      const mine = taskSubs.filter((s) => s.taskId === t.id && memberIds.includes(s.studentId) && s.submittedAt !== null);
      const graded = mine.filter((s) => s.gradedAt !== null && s.score !== null);
      const firstSubmittedAt = mine.reduce<Date | null>((first, s) => {
        const submittedAt = s.firstSubmittedAt ?? s.submittedAt;
        return submittedAt && (!first || submittedAt < first) ? submittedAt : first;
      }, null);
      return {
        id: t.id,
        title: t.title,
        deadline: t.deadline,
        targetCount: memberIds.length,
        submittedCount: mine.length,
        lateCount: mine.filter((s) => s.status === "LATE").length,
        gradedCount: graded.length,
        averageScore: graded.length ? round1(graded.reduce((sum, s) => sum + (s.score ?? 0), 0) / graded.length) : null,
        firstSubmittedAt,
      };
    })
    .sort((a, b) => b.deadline.getTime() - a.deadline.getTime());

  return {
    group: { id: group.id, name: group.name, subject: group.subject, grade: group.grade },
    studentCount: memberIds.length,
    // null (not 0) when the group has no completed exam yet -- same convention taskProgress's own
    // averageScore already uses, so callers can tell "no results" from "a real 0% average" apart.
    averageScore: bestRows.length ? summarizeScores(bestRows.map((x) => x.r.percentage)).average : null,
    history: byAssessment,
    ranking: studentRanking,
    weakQuestions: questionRows
      .filter(rankableQuestion)
      .sort((a, b) => a.accuracyPercentage - b.accuracyPercentage)
      .slice(0, 5),
    strongQuestions: questionRows
      .filter(rankableQuestion)
      .sort((a, b) => b.accuracyPercentage - a.accuracyPercentage)
      .slice(0, 5),
    weakTopics: topics.filter((t) => t.classification === "WEAK"),
    strongTopics: topics.filter((t) => t.classification === "STRONG"),
    topics,
    progress: byAssessment
      .filter((a) => a.completedCount > 0)
      .reverse()
      .map((a) => ({ assessmentId: a.id, label: a.title, averageScore: a.averageScore })),
    taskProgress,
  };
}

/**
 * The exam-progress equivalent of `studentProgress`, scoped to one group instead of every
 * assessment the student has ever taken — so a student who's in several teachers' groups can see
 * progress for just this one, instead of everything blended together. Only exams targeted at this
 * specific group count; results releases/visibility follow the same rule as the self-service
 * `studentProgress` (no `scope`, so only released results are counted).
 */
export async function studentGroupProgress(studentId: number, groupId: string) {
  const db = requireDb();
  const [group] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!group) throw new AppError("NOT_FOUND");
  const memberIds = await activeStudentIdsOfGroups([groupId]);
  if (!memberIds.includes(studentId)) throw new AppError("NOT_FOUND");

  const workspaceAssessments = await db.select({ id: assessments.id }).from(assessments).where(eq(assessments.providerWorkspaceId, group.providerWorkspaceId));
  const relatedIds: string[] = [];
  for (const a of workspaceAssessments) {
    const t = await getTargets(a.id);
    if (t.groupIds.includes(groupId)) relatedIds.push(a.id);
  }
  const empty = { group: { id: group.id, name: group.name }, series: [], summary: summarizeScores([]), topics: [], skills: [] };
  if (!relatedIds.length) return empty;

  const rows = await db
    .select({ r: results, a: assessments, assignmentId: attempts.assignmentId })
    .from(results)
    .innerJoin(assessments, eq(assessments.id, results.assessmentId))
    .innerJoin(attempts, eq(attempts.id, results.attemptId))
    .where(and(eq(results.studentId, studentId), inArray(results.assessmentId, relatedIds)))
    .orderBy(asc(results.completedAt));
  if (!rows.length) return empty;

  const vis = await visibilityForResults(rows.map((x) => ({ result: x.r, assessment: x.a, assignmentId: x.assignmentId })));
  const visible = rows.filter((x) => vis.get(x.r.id)?.released);
  const items = await itemsOfResults(visible.map((x) => x.r.id));
  const scores = visible.map((x) => x.r.percentage);
  return {
    group: { id: group.id, name: group.name },
    series: visible.map((x) => ({
      resultId: x.r.id,
      assessmentId: x.a.id,
      type: x.a.type,
      label: x.a.settings.title,
      percentage: x.r.percentage,
      completedAt: x.r.completedAt,
    })),
    summary: summarizeScores(scores),
    topics: topicStats(items),
    skills: topicStats(items.filter((i) => i.skill), "skill"),
  };
}

/**
 * Narrows a full `groupAnalytics` result down to what's safe to hand a group MEMBER rather than
 * their teacher. Pure and exported so the redaction itself -- not just the DB plumbing around it --
 * is directly unit-testable (see analytics.test.ts): `groupAnalytics`'s `ranking`/`history` carry
 * other students' names and individual scores, which must never reach a classmate, so this only
 * ever reads the aggregate fields off `full` and never spreads it wholesale.
 */
export function groupExamStatsView(
  group: { id: string; name: string },
  visible: boolean,
  full?: Pick<Awaited<ReturnType<typeof groupAnalytics>>, "studentCount" | "averageScore" | "topics" | "weakTopics" | "strongTopics" | "weakQuestions" | "strongQuestions" | "progress">,
) {
  if (!visible || !full) return { group, visible: false as const };
  return {
    group,
    visible: true as const,
    studentCount: full.studentCount,
    averageScore: full.averageScore,
    topics: full.topics,
    weakTopics: full.weakTopics,
    strongTopics: full.strongTopics,
    weakQuestions: full.weakQuestions.map((q) => ({ text: q.text, topic: q.topic, accuracyPercentage: q.accuracyPercentage })),
    strongQuestions: full.strongQuestions.map((q) => ({ text: q.text, topic: q.topic, accuracyPercentage: q.accuracyPercentage })),
    progress: full.progress,
  };
}

/**
 * The group-wide AGGREGATE exam/assessment statistics a student may see about their own group --
 * gated by `study_groups.examStatsVisibleToGroup` (off by default; a teacher opt-in, separate from
 * `scoresVisibleToGroup`, which only covers task scores). Unlike `studentGroupProgress` above, this
 * is not the student's own history: it's group-level numbers, redacted by `groupExamStatsView`.
 */
export async function studentGroupExamStats(studentId: number, groupId: string) {
  const db = requireDb();
  const [row] = await db
    .select({ id: groups.id, name: groups.name, workspaceId: groups.providerWorkspaceId, visible: groups.examStatsVisibleToGroup })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, studentId), eq(groupMembers.status, "ACTIVE"), eq(groupMembers.membershipRole, "STUDENT")))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  const group = { id: row.id, name: row.name };
  if (!row.visible) return groupExamStatsView(group, false);

  const full = await groupAnalytics({ workspaceId: row.workspaceId, userId: studentId }, groupId);
  return groupExamStatsView(group, true, full);
}

export async function groupsOverview(scope: TeacherScope) {
  const db = requireDb();
  const gs = await db.select().from(groups).where(eq(groups.providerWorkspaceId, scope.workspaceId));
  const out = [];
  for (const g of gs) {
    const ga = await groupAnalytics(scope, g.id);
    const taskTargetCount = ga.taskProgress.reduce((sum, task) => sum + task.targetCount, 0);
    const taskSubmittedCount = ga.taskProgress.reduce((sum, task) => sum + task.submittedCount, 0);
    const gradedTaskCount = ga.taskProgress.reduce((sum, task) => sum + task.gradedCount, 0);
    const firstSubmissionAt = ga.taskProgress.reduce<Date | null>((first, task) =>
      task.firstSubmittedAt && (!first || task.firstSubmittedAt < first) ? task.firstSubmittedAt : first, null);
    out.push({
      groupId: g.id,
      name: g.name,
      studentCount: ga.studentCount,
      examCount: ga.history.filter((h) => h.completedCount > 0).length,
      averageScore: ga.averageScore,
      participation: ga.history.length
        ? round1(ga.history.reduce((s, h) => s + h.participationRate, 0) / ga.history.length)
        : 0,
      taskCount: ga.taskProgress.length,
      taskTargetCount,
      taskSubmittedCount,
      taskSubmissionRate: taskTargetCount ? round1((taskSubmittedCount / taskTargetCount) * 100) : 0,
      taskAverageScore: gradedTaskCount
        ? round1(ga.taskProgress.reduce((sum, task) => sum + (task.averageScore ?? 0) * task.gradedCount, 0) / gradedTaskCount)
        : null,
      firstSubmissionAt,
      weakTopics: ga.weakTopics.slice(0, 3).map((t) => t.topic),
    });
  }
  return out;
}

/** Progress series and topic strengths for one student. */
export async function studentProgress(studentId: number, scope?: TeacherScope) {
  const db = requireDb();
  if (scope) await assertTeacherHasStudent(scope, studentId);
  const conds = [eq(results.studentId, studentId)];
  if (scope) conds.push(eq(assessments.providerWorkspaceId, scope.workspaceId));
  const rows = await db
    .select({ r: results, a: assessments, assignmentId: attempts.assignmentId })
    .from(results)
    .innerJoin(assessments, eq(assessments.id, results.assessmentId))
    .innerJoin(attempts, eq(attempts.id, results.attemptId))
    .where(and(...conds))
    .orderBy(asc(results.completedAt));
  let visible = rows;
  if (!scope) {
    const vis = await visibilityForResults(rows.map((x) => ({ result: x.r, assessment: x.a, assignmentId: x.assignmentId })));
    visible = rows.filter((x) => vis.get(x.r.id)?.released);
  }
  const items = await itemsOfResults(visible.map((x) => x.r.id));
  const scores = visible.map((x) => x.r.percentage);
  return {
    series: visible.map((x) => ({
      resultId: x.r.id,
      assessmentId: x.a.id,
      type: x.a.type,
      label: x.a.settings.title,
      percentage: x.r.percentage,
      completedAt: x.r.completedAt,
    })),
    summary: summarizeScores(scores),
    topics: topicStats(items),
    skills: topicStats(items.filter((i) => i.skill), "skill"),
  };
}

/** Analytics "Students" tab: per-student averages across the teacher's assessments. */
export async function studentsAnalytics(scope: TeacherScope) {
  const db = requireDb();
  const list = await db.select({ id: assessments.id }).from(assessments).where(eq(assessments.providerWorkspaceId, scope.workspaceId));
  const rows = await resultsOfAssessments(list.map((a) => a.id));
  const per = new Map<number, { studentId: number; studentName: string | null; scores: number[]; durationSeconds: number; last: Date }>();
  for (const x of bestPerStudentAndExam(rows)) {
    const cur = per.get(x.r.studentId) ?? { studentId: x.r.studentId, studentName: x.studentName, scores: [], durationSeconds: 0, last: x.r.completedAt };
    cur.scores.push(x.r.percentage);
    cur.durationSeconds += x.r.durationSeconds;
    if (x.r.completedAt > cur.last) cur.last = x.r.completedAt;
    per.set(x.r.studentId, cur);
  }
  return rank(
    [...per.values()].map((s) => ({
      studentId: s.studentId,
      studentName: s.studentName,
      percentage: round1(s.scores.reduce((a, b) => a + b, 0) / s.scores.length),
      durationSeconds: s.durationSeconds,
      resultCount: s.scores.length,
      lastCompletedAt: s.last,
    })),
  );
}

/** Analytics "Topics" tab across every assessment of the teacher. */
export async function topicsAnalytics(scope: TeacherScope) {
  const db = requireDb();
  const list = await db.select({ id: assessments.id }).from(assessments).where(eq(assessments.providerWorkspaceId, scope.workspaceId));
  const rows = await resultsOfAssessments(list.map((a) => a.id));
  const items = await itemsOfResults(rows.map((r) => r.r.id));
  return { topics: topicStats(items), skills: topicStats(items.filter((i) => i.skill), "skill") };
}

/**
 * Delivery/submission snapshot across every task in the workspace: how many students each task
 * reaches, how many have turned something in, how many were late, and how long grading takes.
 * Submissions come straight off `listForWorkspace`'s already-batched rows; only "how many students
 * does this task reach" needs its own query, batched once across every group any task targets
 * (never one query per task).
 */
export async function tasksAnalytics(scope: TeacherScope) {
  const db = requireDb();
  const rows = await tasksModule.listForWorkspace(scope.workspaceId);
  const empty = { taskCount: 0, totalAssigned: 0, totalSubmitted: 0, submissionRate: 0, onTimeRate: 0, avgGradingHours: null as number | null };
  if (!rows.length) return { summary: empty, tasks: [] };

  const allGroupIds = [...new Set(rows.flatMap((r) => r.groupIds))];
  const memberRows = allGroupIds.length
    ? await db
        .select({ groupId: groupMembers.groupId, userId: groupMembers.userId })
        .from(groupMembers)
        .where(and(inArray(groupMembers.groupId, allGroupIds), eq(groupMembers.status, "ACTIVE"), eq(groupMembers.membershipRole, "STUDENT")))
    : [];
  const membersByGroup = new Map<string, Set<number>>();
  for (const m of memberRows) {
    if (!membersByGroup.has(m.groupId)) membersByGroup.set(m.groupId, new Set());
    membersByGroup.get(m.groupId)!.add(m.userId);
  }

  const taskRows = rows
    .map((task) => {
      const roster = new Set<number>();
      for (const groupId of task.groupIds) for (const userId of membersByGroup.get(groupId) ?? []) roster.add(userId);
      if (task.accessMode !== "GROUPS") for (const studentId of task.studentIds) roster.add(studentId);
      const submitted = task.submissions.filter((s) => s.status === "SUBMITTED" || s.status === "LATE" || s.status === "REVIEWED");
      const graded = task.submissions.filter((s) => s.gradedAt && s.submittedAt);
      const gradingHours = graded.map((s) => (s.gradedAt!.getTime() - s.submittedAt!.getTime()) / 3_600_000);
      return {
        id: task.id,
        title: task.title,
        deadline: task.deadline,
        targetCount: roster.size,
        submittedCount: submitted.length,
        lateCount: submitted.filter((s) => s.status === "LATE").length,
        gradedCount: graded.length,
        avgGradingHours: gradingHours.length ? round1(gradingHours.reduce((a, b) => a + b, 0) / gradingHours.length) : null,
      };
    })
    .sort((a, b) => b.deadline.getTime() - a.deadline.getTime());

  const reachable = taskRows.filter((t) => t.targetCount > 0);
  const totalAssigned = reachable.reduce((sum, t) => sum + t.targetCount, 0);
  const totalSubmitted = reachable.reduce((sum, t) => sum + t.submittedCount, 0);
  const totalLate = reachable.reduce((sum, t) => sum + t.lateCount, 0);
  const gradedTasks = taskRows.filter((t) => t.avgGradingHours != null);

  const summary = {
    taskCount: taskRows.length,
    totalAssigned,
    totalSubmitted,
    submissionRate: totalAssigned ? round1((totalSubmitted / totalAssigned) * 100) : 0,
    onTimeRate: totalSubmitted ? round1(((totalSubmitted - totalLate) / totalSubmitted) * 100) : 0,
    avgGradingHours: gradedTasks.length ? round1(gradedTasks.reduce((sum, t) => sum + (t.avgGradingHours ?? 0), 0) / gradedTasks.length) : null,
  };

  return { summary, tasks: taskRows };
}

/**
 * A single task's score-based analytics (teacher-only) -- the per-task counterpart to
 * `assessmentAnalytics` for exams. `tasksAnalytics` above is the cross-task delivery/timing
 * summary (submission rate, on-time rate, grading hours); this is the per-task score view: who's
 * reached, who's graded, the score distribution, and which students scored lowest.
 */
export async function taskSubmissionStats(scope: TeacherScope, taskId: string) {
  const db = requireDb();
  const task = await tasksModule.assignmentOf(scope, taskId);
  const groupMemberIds = await activeStudentIdsOfGroups(task.groupIds, db);
  const assignedIds = rosterStudentIds(task, groupMemberIds);

  const subs = await db
    .select({ s: taskSubmissions, studentName: users.name })
    .from(taskSubmissions)
    .innerJoin(users, eq(users.id, taskSubmissions.studentId))
    .where(eq(taskSubmissions.taskId, taskId));

  const submittedCount = subs.filter((r) => r.s.status === "SUBMITTED" || r.s.status === "LATE" || r.s.status === "REVIEWED").length;
  // Released = the grade (teacher's own, or auto-released) is final and visible to the student --
  // the same gate `studentSubmissionView` uses. An AI suggestion awaiting teacher review (score set,
  // feedbackReleasedAt still null) isn't counted as "graded" here.
  const graded = subs.filter((r) => r.s.feedbackReleasedAt !== null && r.s.score !== null);
  const scores = graded.map((r) => r.s.score as number);
  const stats = summarizeScores(scores);

  const lowestScoringStudents = [...graded]
    .sort((a, b) => (a.s.score as number) - (b.s.score as number))
    .slice(0, 5)
    .map((r) => ({ studentId: r.s.studentId, studentName: r.studentName, score: r.s.score as number }));

  return {
    assignedCount: assignedIds.length,
    submittedCount,
    gradedCount: graded.length,
    submissionRate: assignedIds.length ? round1((submittedCount / assignedIds.length) * 100) : 0,
    averageScore: stats.average,
    medianScore: stats.median,
    highestScore: stats.highest,
    lowestScore: stats.lowest,
    distribution: scoreDistribution(scores),
    lowestScoringStudents,
  };
}

function overviewOf(rows: ResultRow[], items: ItemRow[]) {
  const s = summarizeScores(bestPerStudentAndExam(rows).map((x) => x.r.percentage));
  const topics = topicStats(items);
  return {
    averageScore: s.average,
    medianScore: s.median,
    highestScore: s.highest,
    lowestScore: s.lowest,
    resultCount: rows.length,
    /** False when no answer carries a topic yet, so "no weak topics" would be a guess. */
    topicsJudged: topics.length > 0,
    weakTopics: topics.filter((t) => t.classification === "WEAK").slice(0, 5),
  };
}

export async function teacherOverview(scope: TeacherScope) {
  const list = await requireDb().select({ id: assessments.id }).from(assessments).where(eq(assessments.providerWorkspaceId, scope.workspaceId));
  const rows = await resultsOfAssessments(list.map((a) => a.id));
  return overviewOf(rows, await itemsOfResults(rows.map((r) => r.r.id)));
}

/** Students whose average (best attempt per exam) is below the support threshold, lowest first. */
function lowAverages(rows: ResultRow[]) {
  const perStudent = new Map<number, { id: number; name: string | null; scores: number[] }>();
  for (const x of bestPerStudentAndExam(rows)) {
    const cur = perStudent.get(x.r.studentId) ?? { id: x.r.studentId, name: x.studentName, scores: [] };
    cur.scores.push(x.r.percentage);
    perStudent.set(x.r.studentId, cur);
  }
  return [...perStudent.values()]
    .map((s) => ({ id: s.id, name: s.name, averageScore: round1(s.scores.reduce((a, b) => a + b, 0) / s.scores.length) }))
    .filter((s) => s.averageScore < SUPPORT_SCORE_THRESHOLD)
    .sort((a, b) => a.averageScore - b.averageScore);
}

export async function lowAverageStudents(scope: TeacherScope) {
  const list = await requireDb().select({ id: assessments.id }).from(assessments).where(eq(assessments.providerWorkspaceId, scope.workspaceId));
  return lowAverages(await resultsOfAssessments(list.map((a) => a.id)));
}

export async function teacherDashboard(scope: TeacherScope) {
  const db = requireDb();
  const now = new Date();
  const list = await db.select().from(assessments).where(eq(assessments.providerWorkspaceId, scope.workspaceId)).orderBy(desc(assessments.createdAt));
  const summaries = list.map((a) => summary(a, now));
  const rows = await resultsOfAssessments(list.map((a) => a.id));
  const recent = [...rows]
    .sort((x, y) => y.r.completedAt.getTime() - x.r.completedAt.getTime())
    .slice(0, 6)
    .map((x) => ({
      id: x.r.id,
      studentId: x.r.studentId,
      studentName: x.studentName,
      percentage: x.r.percentage,
      completedAt: x.r.completedAt,
      assessmentTitle: list.find((a) => a.id === x.r.assessmentId)?.settings.title ?? "",
    }));
  const overview = overviewOf(rows, await itemsOfResults(rows.map((r) => r.r.id)));
  return {
    upcoming: summaries.filter((s) => s.liveStatus === "SCHEDULED" || s.liveStatus === "ACTIVE").slice(0, 6),
    drafts: summaries.filter((s) => s.liveStatus === "DRAFT").length,
    /** Every exam of the workspace, finished and draft ones included. */
    examCount: list.length,
    recentResults: recent,
    weakStudents: lowAverages(rows).slice(0, 6),
    weakTopics: overview.weakTopics,
    topicsJudged: overview.topicsJudged,
    averageScore: overview.averageScore,
    resultCount: overview.resultCount,
  };
}
