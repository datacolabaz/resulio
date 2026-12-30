import { derivedLessonStatus, type LessonStatus } from "@shared/lessonIntegration";

type Timed = { status: LessonStatus; startsAt: Date; endsAt: Date; joinWindowAfterMin?: number };

/** What the lesson is right now. The stored status stays SCHEDULED after the lesson, so the clock decides. */
export function shownLessonStatus(lesson: Timed, now = new Date()): LessonStatus {
  return lesson.status === "CANCELLED" ? "CANCELLED" : derivedLessonStatus(lesson, now);
}

/** Which actions still make sense. Joining stays open for the lesson's own grace period after the end. */
export function lessonActions(lesson: Timed, now = new Date()) {
  const status = shownLessonStatus(lesson, now);
  const joinClosed = now.getTime() > lesson.endsAt.getTime() + (lesson.joinWindowAfterMin ?? 0) * 60_000;
  return {
    canEdit: status === "SCHEDULED" || status === "LIVE",
    canCancel: status === "SCHEDULED" || status === "LIVE",
    canStart: status !== "CANCELLED" && !joinClosed,
    canRetryMeeting: status === "SCHEDULED" || status === "LIVE",
  };
}
