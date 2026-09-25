import { mutation, query } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { dayCountsForStudent, quizPointsForDay } from "./points";

export const executeFix = mutation({
  args: {},
  handler: async (ctx) => {
    // 1. Locate Phase 3 week
    const weeks = await ctx.db.query("weeks").collect();
    const phase3Week = weeks.find(w => w.order === 3 || w.title.toLowerCase().includes("phase 3"));
    if (!phase3Week) {
      throw new Error("Phase 3 week not found");
    }

    const allDays = await ctx.db.query("days").collect();
    const phase3Days = allDays.filter(d => d.weekId === phase3Week._id && !d.deleted);
    const phase3DayMap = new Map<Id<"days">, Doc<"days">>(phase3Days.map(d => [d._id, d]));

    const quizzes = await ctx.db.query("quizzes").collect();

    // 2. Fix any days in Phase 3 where quiz exists with questions but quizPointsOnTime is 0 or undefined
    const fixedDays: Array<{ dayId: Id<"days">; title: string; order: number; oldPoints: number | undefined; newPoints: number }> = [];

    for (const day of phase3Days) {
      const q = quizzes.find(quiz => quiz.dayId === day._id);
      const qCount = (q?.questions?.length || 0) + (q?.sections?.reduce((sum, s) => sum + (s.questions?.length || 0), 0) || 0);

      // Only days with questions that have 0 or missing points
      if (qCount > 0 && (day.quizPointsOnTime === 0 || day.quizPointsOnTime === undefined)) {
        await ctx.db.patch(day._id, { quizPointsOnTime: 5 });
        fixedDays.push({
          dayId: day._id,
          title: day.title,
          order: day.order,
          oldPoints: day.quizPointsOnTime,
          newPoints: 5,
        });
        day.quizPointsOnTime = 5;
      }
    }

    // 3. Find all userProgress records in Phase 3 where quiz is completed but score/total is 0/0 or undefined
    const allProgress = await ctx.db.query("userProgress").collect();
    const phase3ProgressToFix = allProgress.filter(p => {
      if (!phase3DayMap.has(p.dayId)) return false;
      if (!p.quizCompleted) return false;
      const isZeroOrUndef = (p.quizTotal === 0 || p.quizTotal === undefined) && (p.quizScore === 0 || p.quizScore === undefined);
      return isZeroOrUndef;
    });

    // 4. Update the userProgress records to quizScore: 5, quizTotal: 5
    let updatedProgressCount = 0;
    const userPointsDelta = new Map<Id<"users">, number>();

    const allUsers = await ctx.db.query("users").collect();
    const userMap = new Map<Id<"users">, Doc<"users">>(allUsers.map(u => [u._id, u]));

    for (const p of phase3ProgressToFix) {
      const day = phase3DayMap.get(p.dayId)!;
      const user = userMap.get(p.userId);

      await ctx.db.patch(p._id, {
        quizScore: 5,
        quizTotal: 5,
      });
      updatedProgressCount++;

      // If day counts for this student, add 5 marks to their totalPoints
      if (user && dayCountsForStudent(day, user)) {
        userPointsDelta.set(p.userId, (userPointsDelta.get(p.userId) || 0) + 5);
      }
    }

    // 5. Handle any students who already had scores on days where quizPointsOnTime was changed from 0 to 5
    for (const fixedDay of fixedDays) {
      const dayProgress = allProgress.filter(p => p.dayId === fixedDay.dayId && p.quizCompleted);
      for (const p of dayProgress) {
        // Skip if it was already one of the zero/zero records handled above
        if (phase3ProgressToFix.some(z => z._id === p._id)) continue;

        const user = userMap.get(p.userId);
        const day = phase3DayMap.get(p.dayId)!;

        if (user && dayCountsForStudent(day, user) && p.quizScore !== undefined && p.quizScore > 0) {
          const oldPoints = quizPointsForDay({ ...day, quizPointsOnTime: fixedDay.oldPoints }, p.quizScore, p.quizTotal || 0);
          const newPoints = quizPointsForDay({ ...day, quizPointsOnTime: 5 }, p.quizScore, p.quizTotal || 0);
          const delta = newPoints - oldPoints;
          if (delta > 0) {
            userPointsDelta.set(p.userId, (userPointsDelta.get(p.userId) || 0) + delta);
          }
        }
      }
    }

    // 6. Update user totalPoints for all affected students
    const updatedStudents: Array<{
      userId: Id<"users">;
      name: string | undefined;
      email: string | undefined;
      department: string | undefined;
      oldTotalPoints: number;
      newTotalPoints: number;
      pointsAdded: number;
    }> = [];

    for (const [userId, delta] of userPointsDelta.entries()) {
      const user = await ctx.db.get(userId);
      if (!user) continue;

      const oldTotal = user.totalPoints || 0;
      const newTotal = oldTotal + delta;

      await ctx.db.patch(userId, { totalPoints: newTotal });

      updatedStudents.push({
        userId,
        name: user.name,
        email: user.email,
        department: user.department,
        oldTotalPoints: oldTotal,
        newTotalPoints: newTotal,
        pointsAdded: delta,
      });
    }

    updatedStudents.sort((a, b) => b.pointsAdded - a.pointsAdded);

    return {
      success: true,
      phase3WeekTitle: phase3Week.title,
      fixedDays,
      updatedProgressCount,
      affectedStudentsCount: updatedStudents.length,
      updatedStudents,
    };
  },
});

export const verifyPhase3 = query({
  args: {},
  handler: async (ctx) => {
    const weeks = await ctx.db.query("weeks").collect();
    const phase3Week = weeks.find(w => w.order === 3 || w.title.toLowerCase().includes("phase 3"));
    if (!phase3Week) return { error: "No phase 3" };

    const allDays = await ctx.db.query("days").collect();
    const phase3Days = allDays.filter(d => d.weekId === phase3Week._id && !d.deleted);
    const phase3DayMap = new Map<Id<"days">, Doc<"days">>(phase3Days.map(d => [d._id, d]));

    const allProgress = await ctx.db.query("userProgress").collect();
    const phase3Progress = allProgress.filter(p => phase3DayMap.has(p.dayId) && p.quizCompleted);

    const zeroZeroCount = phase3Progress.filter(p => 
      (p.quizTotal === 0 || p.quizTotal === undefined) && (p.quizScore === 0 || p.quizScore === undefined)
    ).length;

    const zeroScoreCount = phase3Progress.filter(p => p.quizScore === 0).length;

    const scoreDistribution: Record<string, number> = {};
    for (const p of phase3Progress) {
      const key = `${p.quizScore}/${p.quizTotal}`;
      scoreDistribution[key] = (scoreDistribution[key] || 0) + 1;
    }

    // Check optical fiber day points
    const opticalFiberDay = phase3Days.find(d => d._id === ("jx7430585st823a6h3jj2vh8m98dnd24" as Id<"days">));

    return {
      totalCompletedQuizzesInPhase3: phase3Progress.length,
      remainingZeroZeroCount: zeroZeroCount,
      remainingZeroScoreCount: zeroScoreCount,
      opticalFiberDayPoints: opticalFiberDay?.quizPointsOnTime,
      scoreDistribution,
    };
  },
});
