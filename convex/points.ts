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

  return deptOk && yearOk;
}
