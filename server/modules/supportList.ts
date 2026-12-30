import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { syllabi } from "../../drizzle/schema";
import type { RiskLevel, RiskReason as ExamRiskReason } from "../../shared/growth";
import { SUPPORT_SCORE_THRESHOLD } from "../../shared/assessment";
import type { RiskReason as CourseRiskReason } from "../../shared/syllabusAnalytics";
import { requireDb } from "../db";
import { riskList } from "../growth/actions";
import { growthEnabledFor } from "../growth/availability";
import { isMissingTable } from "../notifications/preferences";
import { loadAnalyticsData, settingsOf } from "../syllabus/analytics";
import { computeAnalytics } from "../syllabus/analyticsCompute";
import { syllabusEnabledFor } from "../syllabus/availability";
import type { TeacherScope } from "./access";
import { lowAverageStudents } from "./analytics";

/**
 * One list of students who need attention, with every reason next to the name. Three independent
 * measures feed it, each computed by the module that owns it:
 *   - `lowAverage`: the exam average is below SUPPORT_SCORE_THRESHOLD;
 *   - `examRisk`: the growth radar's level (score drop, repeated mistakes, missed exams, weak topics);
 *   - `courses`: the syllabus rules (inactivity, failed checks, behind the group), the same
 *     computation as the daily at-risk notification.
 */
export interface SupportStudent {
  studentId: number;
  name: string;
  lowAverage: number | null;
  examRisk: { level: RiskLevel; score: number; reasons: ExamRiskReason[] } | null;
  courses: { syllabusId: string; title: string; reasons: CourseRiskReason[] }[];
}

export function mergeSupport(input: {
  lowAverage: ReadonlyArray<{ id: number; name: string | null; averageScore: number }>;
  examRisk: ReadonlyArray<{ studentId: number; name: string; level: RiskLevel; score: number; reasons: ExamRiskReason[] }>;
  courses: ReadonlyArray<{ syllabusId: string; title: string; students: ReadonlyArray<{ studentId: number; name: string; reasons: CourseRiskReason[] }> }>;
}): SupportStudent[] {
  const byId = new Map<number, SupportStudent>();
  const entry = (studentId: number, name: string | null) => {
    const cur = byId.get(studentId) ?? { studentId, name: name ?? "", lowAverage: null, examRisk: null, courses: [] };
    if (!cur.name && name) cur.name = name;
    byId.set(studentId, cur);
    return cur;
  };
  for (const s of input.lowAverage) entry(s.id, s.name).lowAverage = s.averageScore;
  for (const r of input.examRisk) entry(r.studentId, r.name).examRisk = { level: r.level, score: r.score, reasons: r.reasons };
  for (const c of input.courses) {
    for (const s of c.students) entry(s.studentId, s.name).courses.push({ syllabusId: c.syllabusId, title: c.title, reasons: s.reasons });
  }
  const signals = (s: SupportStudent) => (s.lowAverage !== null ? 1 : 0) + (s.examRisk ? 1 : 0) + (s.courses.length ? 1 : 0);
  return [...byId.values()].sort(
    (a, b) => signals(b) - signals(a) || (b.examRisk?.score ?? 0) - (a.examRisk?.score ?? 0) || a.name.localeCompare(b.name, "az"),
  );
}

async function courseRisks(scope: TeacherScope) {
  if (!(await syllabusEnabledFor(scope.workspaceId))) return [];
  const now = new Date();
  try {
    const rows = await requireDb()
      .select()
      .from(syllabi)
      .where(and(eq(syllabi.providerWorkspaceId, scope.workspaceId), isNotNull(syllabi.currentVersionId), isNull(syllabi.archivedAt)));
    const out = [];
    // One course at a time: a workspace with many courses must not take every database connection.
    for (const s of rows) {
      const [data, settings] = await Promise.all([loadAnalyticsData(s), settingsOf(s.id)]);
      const students = computeAnalytics(data, settings.thresholds, now).students.filter((r) => r.atRisk);
      out.push({ syllabusId: s.id, title: s.title, students: students.map((r) => ({ studentId: r.studentId, name: r.name, reasons: r.reasons })) });
    }
    return out;
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}

export async function supportList(scope: TeacherScope) {
  const [lowAverage, growth, courses] = await Promise.all([
    lowAverageStudents(scope),
    growthEnabledFor(scope.workspaceId).then((on) => (on ? riskList(scope, null) : null)),
    courseRisks(scope),
  ]);
  return { threshold: SUPPORT_SCORE_THRESHOLD, students: mergeSupport({ lowAverage, examRisk: growth?.rows ?? [], courses }) };
}
