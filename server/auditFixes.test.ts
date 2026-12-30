import { TRPCClientError } from "@trpc/client";
import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "../client/src/lib/csv";
import { formatDuration } from "../client/src/lib/dates";
import { lessonActions, shownLessonStatus } from "../client/src/lib/lessonStatus";
import { EMPTY_QUERY, filterList } from "../client/src/lib/listFilter";
import { isMissingError, shouldRetryQuery } from "../client/src/lib/queryRetry";
import { cleanPersonName } from "../shared/personName";
import { bestPerStudentAndExam } from "./modules/analytics";
import { mergeSupport } from "./modules/supportList";
import { submissionNotice } from "./modules/tasks";

const at = (s: string) => new Date(`${s}Z`);

describe("lesson status and actions", () => {
  const lesson = { status: "SCHEDULED" as const, startsAt: at("2026-10-21T11:00:00"), endsAt: at("2026-10-21T12:00:00"), joinWindowAfterMin: 15 };
  it("follows the clock although the stored status stays SCHEDULED", () => {
    expect(shownLessonStatus(lesson, at("2026-10-21T10:00:00"))).toBe("SCHEDULED");
    expect(shownLessonStatus(lesson, at("2026-10-21T11:30:00"))).toBe("LIVE");
    expect(shownLessonStatus(lesson, at("2026-10-21T12:01:00"))).toBe("ENDED");
    expect(shownLessonStatus({ ...lesson, status: "CANCELLED" }, at("2026-10-21T12:01:00"))).toBe("CANCELLED");
  });
  it("offers nothing that no longer makes sense", () => {
    expect(lessonActions(lesson, at("2026-10-21T10:00:00"))).toEqual({ canEdit: true, canCancel: true, canStart: true, canRetryMeeting: true });
    expect(lessonActions(lesson, at("2026-10-21T12:10:00"))).toEqual({ canEdit: false, canCancel: false, canStart: true, canRetryMeeting: false });
    expect(lessonActions(lesson, at("2026-10-21T12:16:00")).canStart).toBe(false);
    expect(lessonActions({ ...lesson, status: "CANCELLED" }, at("2026-10-21T10:00:00")).canStart).toBe(false);
  });
});

describe("one average everywhere", () => {
  const row = (assessmentId: string, studentId: number, percentage: number, durationSeconds = 60) => ({ r: { id: `${assessmentId}${studentId}${percentage}`, assessmentId, studentId, percentage, durationSeconds } });
  it("keeps each student's best attempt per exam", () => {
    const best = bestPerStudentAndExam([row("a", 1, 40), row("a", 1, 90), row("a", 2, 70), row("b", 1, 50)]);
    expect(best.map((x) => x.r.percentage).sort()).toEqual([50, 70, 90]);
  });
  it("handles no results", () => expect(bestPerStudentAndExam([])).toEqual([]));
});

describe("support list", () => {
  it("merges the indicators per student, most signals first", () => {
    const list = mergeSupport({
      lowAverage: [{ id: 2, name: "Ayan", averageScore: 41 }],
      examRisk: [{ studentId: 2, name: "Ayan", level: "HIGH", score: 80, reasons: [] }, { studentId: 3, name: "Murad", level: "WATCH", score: 20, reasons: [] }],
      courses: [{ syllabusId: "s", title: "SQL", students: [{ studentId: 9, name: "Zaur", reasons: [{ code: "INACTIVE", value: 8 }] }] }],
    });
    expect(list.map((s) => s.studentId)).toEqual([2, 3, 9]);
    expect(list[0]).toMatchObject({ lowAverage: 41, examRisk: { level: "HIGH" }, courses: [] });
    expect(list[2].courses[0]).toMatchObject({ title: "SQL", reasons: [{ code: "INACTIVE", value: 8 }] });
  });
});

describe("names and notices", () => {
  it("drops only a repeated nickname", () => {
    expect(cleanPersonName("Aysel Əliyeva (Aysel Əliyeva)")).toBe("Aysel Əliyeva");
    expect(cleanPersonName("Aysel Əliyeva (Ayselka)")).toBe("Aysel Əliyeva (Ayselka)");
    expect(cleanPersonName(null)).toBeNull();
  });
  it("names the student and the task", () => {
    expect(submissionNotice("Murad", "SQL 1")).toBe("Murad — «SQL 1» tapşırığını göndərdi");
    expect(submissionNotice(null, "SQL 1")).toBe("Tələbə — «SQL 1» tapşırığını göndərdi");
  });
});

describe("query retries", () => {
  const err = (httpStatus: number, code: string) => new TRPCClientError(code, { result: { error: { message: code, code: -32000, data: { httpStatus, code } } } } as never);
  it("answers a missing page at once but retries failures", () => {
    expect(shouldRetryQuery(0, err(404, "NOT_FOUND"))).toBe(false);
    expect(shouldRetryQuery(0, err(403, "FORBIDDEN"))).toBe(false);
    expect(shouldRetryQuery(0, err(429, "TOO_MANY_REQUESTS"))).toBe(true);
    expect(shouldRetryQuery(2, err(500, "INTERNAL_SERVER_ERROR"))).toBe(true);
    expect(shouldRetryQuery(3, new Error("offline"))).toBe(false);
    expect(isMissingError(err(404, "NOT_FOUND"))).toBe(true);
    expect(isMissingError(err(500, "INTERNAL_SERVER_ERROR"))).toBe(false);
  });
});

describe("lists and export", () => {
  const rows = [
    { t: "İnteqral", g: ["x"], s: "open", c: at("2026-01-01T00:00:00"), d: at("2026-03-01T00:00:00") },
    { t: "SQL", g: ["y"], s: "overdue", c: at("2026-02-01T00:00:00"), d: null },
  ];
  const run = (q: Partial<typeof EMPTY_QUERY>) =>
    filterList(rows, { ...EMPTY_QUERY, ...q }, (r) => ({ text: r.t, title: r.t, groupIds: r.g, status: r.s, createdAt: r.c, due: r.d })).map((r) => r.t);
  it("searches the Azerbaijani way, filters and orders", () => {
    expect(run({})).toEqual(["SQL", "İnteqral"]);
    expect(run({ search: "inteq" })).toEqual(["İnteqral"]);
    expect(run({ groupId: "y" })).toEqual(["SQL"]);
    expect(run({ status: "open" })).toEqual(["İnteqral"]);
    expect(run({ sort: "due" })).toEqual(["İnteqral", "SQL"]);
  });
  it("escapes cells and defuses formulas", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell('Ə, "b"')).toBe('"Ə, ""b"""');
    expect(csvCell(-5)).toBe("-5");
    expect(toCsv([["a", 1], [null, "b"]])).toBe("a,1\r\n,b");
  });
  it("writes whole hours without zero minutes", () => {
    expect(formatDuration(3600, "az")).toBe("1 saat");
    expect(formatDuration(3660, "az")).toBe("1 saat 1 dəq");
  });
});
