export type DeadlineDoc = {
  unlockAt?: number | null;
  deadlineAt?: number | null;
  lateDeadlineAt?: number | null;
} | null | undefined;

export type DayDeadlineState = {
  isLockedBefore: boolean;
  isPastProper: boolean;
  isLateGrace: boolean;
  isLockedAfter: boolean;
  hasValidLate: boolean;
  effectiveLockAt: number | null;
};

/**
 * Evaluate unlock, proper-deadline, late-grace, and lock-after state for a day.
 *
 * Rules:
 * - Before `unlockAt`, the day is locked-before.
 * - Before `deadlineAt`, the day is NEVER locked-after, even if a stale or
 *   misconfigured `lateDeadlineAt <= deadlineAt` is stored in the database.
 * - After `deadlineAt`, a valid `lateDeadlineAt` (> `deadlineAt`) opens the
 *   late-submission grace period; once `lateDeadlineAt` passes (or if no valid
 *   late deadline exists), submissions/coding/quizzes lock.
 * - If only `lateDeadlineAt` is set without `deadlineAt`, it acts as the lock
 *   deadline directly.
 */
export function getDayDeadlineState(day: DeadlineDoc, now: number): DayDeadlineState {
  if (!day) {
    return {
      isLockedBefore: false,
      isPastProper: false,
      isLateGrace: false,
      isLockedAfter: false,
      hasValidLate: false,
      effectiveLockAt: null,
    };
  }

  const isLockedBefore = day.unlockAt != null && now < day.unlockAt;
  const hasProper = day.deadlineAt != null;
  const hasValidLate =
    day.lateDeadlineAt != null &&
    (!hasProper || day.lateDeadlineAt > day.deadlineAt!);

  let isPastProper = false;
  let isLateGrace = false;
  let isLockedAfter = false;
  let effectiveLockAt: number | null = null;

  if (hasProper) {
    isPastProper = now > day.deadlineAt!;
    effectiveLockAt = hasValidLate ? day.lateDeadlineAt! : day.deadlineAt!;
    if (isPastProper) {
      if (hasValidLate && now <= day.lateDeadlineAt!) {
        isLateGrace = true;
      } else {
        isLockedAfter = true;
      }
    }
  } else if (day.lateDeadlineAt != null) {
    effectiveLockAt = day.lateDeadlineAt;
    isLockedAfter = now > day.lateDeadlineAt;
  }

  return {
    isLockedBefore,
    isPastProper,
    isLateGrace,
    isLockedAfter,
    hasValidLate,
    effectiveLockAt,
  };
}

/** True once the day's effective submission/coding/quiz window has closed. */
export function isDaySubmissionLocked(day: DeadlineDoc, now: number): boolean {
  return getDayDeadlineState(day, now).isLockedAfter;
}

/**
 * Validate deadline ordering so a late lock deadline cannot silently close
 * submissions before (or at the same time as) the proper deadline.
 */
export function validateDayDeadlines(
  deadlineAt: number | null | undefined,
  lateDeadlineAt: number | null | undefined
): string | null {
  if (deadlineAt != null && lateDeadlineAt != null && lateDeadlineAt <= deadlineAt) {
    return "Late lock deadline must be after the proper deadline.";
  }
  return null;
}
