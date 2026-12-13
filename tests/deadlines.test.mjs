import test from "node:test";
import assert from "node:assert/strict";
import {
  getDayDeadlineState,
  isDaySubmissionLocked,
  validateDayDeadlines,
} from "../convex/deadlines.ts";

const dec10 = Date.UTC(2026, 11, 10, 18, 29, 0);
const dec13 = Date.UTC(2026, 11, 13, 6, 30, 0);
const dec20 = Date.UTC(2026, 11, 20, 18, 29, 0);
const dec30 = Date.UTC(2026, 11, 30, 18, 29, 0);
const jan02 = Date.UTC(2027, 0, 2, 0, 0, 0);

test("open when neither deadlineAt nor lateDeadlineAt is set", () => {
  const state = getDayDeadlineState({}, dec13);
  assert.equal(state.isLockedBefore, false);
  assert.equal(state.isLateGrace, false);
  assert.equal(state.isLockedAfter, false);
  assert.equal(state.effectiveLockAt, null);
  assert.equal(isDaySubmissionLocked({}, dec13), false);
});

test("deadlineAt = Dec 30 with no lateDeadlineAt stays open before Dec 30 and locks after", () => {
  const day = { deadlineAt: dec30 };
  const before = getDayDeadlineState(day, dec13);
  assert.equal(before.isLockedAfter, false);
  assert.equal(before.isLateGrace, false);
  assert.equal(before.effectiveLockAt, dec30);

  const after = getDayDeadlineState(day, jan02);
  assert.equal(after.isLockedAfter, true);
  assert.equal(after.isPastProper, true);
});

test("stale or earlier lateDeadlineAt <= deadlineAt does NOT lock prematurely before Dec 30", () => {
  const day = { deadlineAt: dec30, lateDeadlineAt: dec10 };
  const before = getDayDeadlineState(day, dec13);
  assert.equal(before.hasValidLate, false);
  assert.equal(before.isLockedAfter, false);
  assert.equal(before.isLateGrace, false);
  assert.equal(before.effectiveLockAt, dec30);
  assert.equal(isDaySubmissionLocked(day, dec13), false);

  const after = getDayDeadlineState(day, jan02);
  assert.equal(after.isLockedAfter, true);
});

test("valid late window (deadlineAt = Dec 10, lateDeadlineAt = Dec 30) enters late grace then locks after Dec 30", () => {
  const day = { deadlineAt: dec10, lateDeadlineAt: dec30 };

  const onTime = getDayDeadlineState(day, dec10 - 1000);
  assert.equal(onTime.isPastProper, false);
  assert.equal(onTime.isLateGrace, false);
  assert.equal(onTime.isLockedAfter, false);

  const grace = getDayDeadlineState(day, dec13);
  assert.equal(grace.hasValidLate, true);
  assert.equal(grace.isPastProper, true);
  assert.equal(grace.isLateGrace, true);
  assert.equal(grace.isLockedAfter, false);
  assert.equal(grace.effectiveLockAt, dec30);

  const locked = getDayDeadlineState(day, jan02);
  assert.equal(locked.isLateGrace, false);
  assert.equal(locked.isLockedAfter, true);
});

test("lateDeadlineAt alone (deadlineAt unset) remains open until lateDeadlineAt and locks after", () => {
  const day = { lateDeadlineAt: dec30 };
  assert.equal(isDaySubmissionLocked(day, dec13), false);
  assert.equal(isDaySubmissionLocked(day, jan02), true);
});

test("unlockAt sets isLockedBefore before unlock timestamp", () => {
  const day = { unlockAt: dec20, deadlineAt: dec30 };
  const early = getDayDeadlineState(day, dec13);
  assert.equal(early.isLockedBefore, true);
  assert.equal(early.isLockedAfter, false);
});

test("validateDayDeadlines rejects lateDeadlineAt <= deadlineAt and accepts valid order or nulls", () => {
  assert.equal(validateDayDeadlines(dec30, dec10), "Late lock deadline must be after the proper deadline.");
  assert.equal(validateDayDeadlines(dec30, dec30), "Late lock deadline must be after the proper deadline.");
  assert.equal(validateDayDeadlines(dec10, dec30), null);
  assert.equal(validateDayDeadlines(dec30, null), null);
  assert.equal(validateDayDeadlines(null, dec30), null);
  assert.equal(validateDayDeadlines(undefined, undefined), null);
});
