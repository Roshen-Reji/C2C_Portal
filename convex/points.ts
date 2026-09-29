/**
 * Shared point-calculation helpers.
 *
 * Every place that awards, deducts, recalculates or displays points must go
 * through these so the numbers stay consistent across the award path
 * (submitQuizAnswer), the reset path (resetSingleQuizAttempt /
 * resetAllQuizAttempts), the repair tool (recalculatePoints) and the three
 * read-time views (getLeaderboard, getUserPointsBreakdown,
 * getBootcampCompletionReport). Divergence between these is what produced
 * totals that disagreed between the leaderboard, the profile drawer and the
 * stored totalPoints field.
 */

/**
 * Historical hardcoded attendance award, used when a day predates the
 * configurable `attendancePoints` field.
 */
export const ATTENDANCE_POINTS_DEFAULT = 5;

/** Points this day awards for attendance (0 is a valid, deliberate value). */
export function attendancePointsForDay(day: any): number {
  if (!day || day.attendanceEnabled !== true) return 0;
  return day.attendancePoints !== undefined
    ? Math.max(0, day.attendancePoints)
    : ATTENDANCE_POINTS_DEFAULT;
}

/**
 * Quiz points a student earned on a day.
 *
 * When the day sets a points cap, the raw score is scaled against it —
 * including a cap of exactly 0, which deliberately means "this quiz awards no
 * points". When no cap is configured, the quiz is worth 1 point per correct
 * answer, so a quiz created without touching the points field still scores
 * (previously it silently awarded nothing).
 */
export function quizPointsForDay(day: any, quizScore: number, quizTotal: number): number {
  const isLate = day?.deadlineAt && Date.now() > day.deadlineAt;
  const maxPoints = (isLate && day?.quizPointsLate !== undefined)
    ? day.quizPointsLate
    : day?.quizPointsOnTime;

  if (maxPoints !== undefined && maxPoints >= 0 && quizTotal > 0) {
    return Math.round((quizScore / quizTotal) * maxPoints);
  }
  return quizScore;
}

/**
 * Whether a day counts toward a given student's points at all.
 *
 * A day restricted to specific departments/years only counts for students it
 * targets — otherwise a student could earn points from another department's
 * content simply by browsing it. A student with no department/year set is not
 * filtered on that axis, so they don't silently lose credit for everything.
 */
export function dayCountsForStudent(day: any, student: any): boolean {
  const deptRestricted = day?.targetDepartments && day.targetDepartments.length > 0;
  const deptOk = !deptRestricted || !student?.department || day.targetDepartments.includes(student.department);

  const yearRestricted = day?.targetYears && day.targetYears.length > 0;
  const yearOk = !yearRestricted || !student?.year || day.targetYears.includes(student.year);

  const levelOk = !student?.codingDifficulty || codingLevelMatches(day, student.codingDifficulty);

  return deptOk && yearOk && levelOk;
}

/**
 * Whether a day is meant for a given coding level. Days with no
 * targetCodingLevels are for everyone. A student with no level only sees
 * unrestricted days (they pick a level before seeing the roadmap anyway).
 */
export function codingLevelMatches(day: any, level: string | null | undefined): boolean {
  const restricted = day?.targetCodingLevels && day.targetCodingLevels.length > 0;
  if (!restricted || level === "ALL") return true;
  return !!level && day.targetCodingLevels.includes(level);
}

/**
 * The coding level a student is currently looking at: their browse-mode
 * level if they set one, otherwise their own level. "ALL" shows every level.
 * Use this for what to SHOW; use dayCountsForStudent for what to SCORE.
 */
export function viewingCodingLevelOf(user: any): string | null {
  return user?.viewingCodingLevel || user?.codingDifficulty || null;
}

/**
 * Points credited in a day's "attendance" slot for one student.
 *
 * A graded descriptive submission REPLACES the flat attendance award rather
 * than stacking on top of it — every read path already substituted it this
 * way, but each had its own copy of the expression and the award path in
 * reviewDescriptiveSubmission added the review score to totalPoints without
 * ever removing the flat attendance award it superseded. A student who had
 * attendance marked (by quiz completion or by staff) and then had a
 * descriptive answer graded therefore kept both, which is the single largest
 * source of totals reading higher than they should.
 *
 * The review score is NOT clamped here: a reviewer's deliberate score is the
 * source of truth for that day. Instead maxAttendanceSlotPoints lets the
 * completion report widen the denominator to whatever was actually awarded, so
 * a generous review no longer pushes the score percentage past 100%.
 */
export function attendanceSlotPoints(day: any, progress: any, descSub: any): number {
  if (!progress?.attendanceMarked) return 0;
  if (descSub && descSub.pointsAwarded !== undefined) {
    return Math.max(0, descSub.pointsAwarded);
  }
  return attendancePointsForDay(day);
}

/**
 * The most the attendance slot can yield on a day — the denominator counterpart
 * to attendanceSlotPoints. Used by the completion report so a student's score
 * percentage cannot exceed 100% legitimately.
 */
export function maxAttendanceSlotPoints(day: any, descSub?: any): number {
  const base = attendancePointsForDay(day);
  // A descriptive review can legitimately award more than the flat attendance
  // value (there is no configured cap for descriptive grading in the schema),
  // so the denominator has to admit what was actually granted. Without this the
  // completion report reported >100% and had to clamp.
  if (descSub && descSub.pointsAwarded !== undefined) {
    return Math.max(base, Math.max(0, descSub.pointsAwarded));
  }
  return base;
}

/**
 * Points credited in a day's "attendance" slot for one student.
 *
 * A graded descriptive submission REPLACES the flat attendance award rather
 * than stacking on top of it — every read path already substituted it this
 * way, but each had its own copy of the expression and the award path in
 * reviewDescriptiveSubmission added the review score to totalPoints without
 * ever removing the flat attendance award it superseded. A student who had
 * attendance marked (by quiz completion or by staff) and then had a
 * descriptive answer graded therefore kept both, which is the single largest
 * source of totals reading higher than they should.
 *
 * The review score is NOT clamped here: a reviewer's deliberate score is the
 * source of truth for that day. Instead maxAttendanceSlotPoints lets the
 * completion report widen the denominator to whatever was actually awarded, so
 * a generous review no longer pushes the score percentage past 100%.
 */
export function attendanceSlotPoints(day: any, progress: any, descSub: any): number {
  if (!progress?.attendanceMarked) return 0;
  if (descSub && descSub.pointsAwarded !== undefined) {
    return Math.max(0, descSub.pointsAwarded);
  }
  return attendancePointsForDay(day);
}

/**
 * The most the attendance slot can yield on a day — the denominator counterpart
 * to attendanceSlotPoints. Used by the completion report so a student's score
 * percentage cannot exceed 100% legitimately.
 */
export function maxAttendanceSlotPoints(day: any, descSub?: any): number {
  const base = attendancePointsForDay(day);
  // A descriptive review can legitimately award more than the flat attendance
  // value (there is no configured cap for descriptive grading in the schema),
  // so the denominator has to admit what was actually granted. Without this the
  // completion report reported >100% and had to clamp.
  if (descSub && descSub.pointsAwarded !== undefined) {
    return Math.max(base, Math.max(0, descSub.pointsAwarded));
  }
  return base;
}
