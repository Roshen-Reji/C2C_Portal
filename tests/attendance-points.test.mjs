import test from "node:test";
import assert from "node:assert/strict";
import {
  ATTENDANCE_POINTS_DEFAULT,
  attendancePointsForDay,
  attendanceSlotPoints,
  dayCountsForStudent,
} from "../convex/points.ts";

test("attendancePointsForDay returns 0 when attendanceEnabled is not true", () => {
  assert.equal(attendancePointsForDay(null), 0);
  assert.equal(attendancePointsForDay(undefined), 0);
  assert.equal(attendancePointsForDay({}), 0);
  assert.equal(attendancePointsForDay({ attendanceEnabled: false, attendancePoints: 5 }), 0);
});

test("attendancePointsForDay returns configured points or default when enabled", () => {
  assert.equal(attendancePointsForDay({ attendanceEnabled: true }), ATTENDANCE_POINTS_DEFAULT);
  assert.equal(attendancePointsForDay({ attendanceEnabled: true, attendancePoints: 5 }), 5);
  assert.equal(attendancePointsForDay({ attendanceEnabled: true, attendancePoints: 0 }), 0);
  assert.equal(attendancePointsForDay({ attendanceEnabled: true, attendancePoints: -2 }), 0);
});

test("dayCountsForStudent respects department, year, and coding level targets", () => {
  const unrestrictedDay = {};
  const cseStudent = { department: "CSE", year: "2nd Year", codingDifficulty: "beginner" };
  const eeeStudent = { department: "EEE", year: "2nd Year", codingDifficulty: "beginner" };
  const thirdYearCse = { department: "CSE", year: "3rd Year", codingDifficulty: "beginner" };
  const advCse = { department: "CSE", year: "2nd Year", codingDifficulty: "advanced" };

  assert.equal(dayCountsForStudent(unrestrictedDay, cseStudent), true);
  assert.equal(dayCountsForStudent(unrestrictedDay, {}), true);

  const targetedDay = {
    targetDepartments: ["CSE"],
    targetYears: ["2nd Year"],
    targetCodingLevels: ["beginner", "intermediate"],
  };

  assert.equal(dayCountsForStudent(targetedDay, cseStudent), true);
  assert.equal(dayCountsForStudent(targetedDay, eeeStudent), false);
  assert.equal(dayCountsForStudent(targetedDay, thirdYearCse), false);
  assert.equal(dayCountsForStudent(targetedDay, advCse), false);
});

test("attendanceSlotPoints requires attendanceMarked and prefers graded descriptive score", () => {
  const enabledDay = { attendanceEnabled: true, attendancePoints: 5 };
  const disabledDay = { attendanceEnabled: false, attendancePoints: 5 };

  assert.equal(attendanceSlotPoints(enabledDay, null, null), 0);
  assert.equal(attendanceSlotPoints(enabledDay, { attendanceMarked: false }, null), 0);
  assert.equal(attendanceSlotPoints(disabledDay, { attendanceMarked: true }, null), 0);
  assert.equal(attendanceSlotPoints(enabledDay, { attendanceMarked: true }, null), 5);
  assert.equal(
    attendanceSlotPoints(enabledDay, { attendanceMarked: true }, { pointsAwarded: 3 }),
    3
  );
  assert.equal(
    attendanceSlotPoints(enabledDay, { attendanceMarked: true }, { pointsAwarded: 0 }),
    0
  );
});
