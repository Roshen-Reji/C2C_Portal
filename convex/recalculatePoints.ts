import { mutation } from "./_generated/server";
import { auth } from "./auth";

async function checkAdmin(ctx: any) {
  const userId = await auth.getUserId(ctx);
  if (!userId) throw new Error("Unauthorized");
  const user = await ctx.db.get(userId);
  if (user?.role !== "admin") throw new Error("Requires admin role");
}

export const allPoints = mutation({
  args: {},
  handler: async (ctx) => {
    await checkAdmin(ctx);
    const allUsers = await ctx.db.query("users").collect();
    let fixedCount = 0;
    
    // Cache days to avoid repeated DB lookups
    const allDays = await ctx.db.query("days").collect();
    const activeDays = allDays.filter(d => !d.deleted);
    const dayMap = new Map(activeDays.map(d => [d._id, d]));

    const allWeeks = await ctx.db.query("weeks").collect();
    const sortedWeeks = allWeeks.sort((a, b) => a.order - b.order);
    
    const now = Date.now();
    const unlockedDays: typeof activeDays = [];
    
    for (const week of sortedWeeks) {
      if (week.unlockAt && now < week.unlockAt) continue;
      const weekDays = activeDays
        .filter(d => d.weekId === week._id)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
        
      for (const day of weekDays) {
        if (day.unlockAt && now < day.unlockAt) continue;
        unlockedDays.push(day);
      }
    }

    for (const user of allUsers) {
      if (user.role && user.role !== "student") continue;

      const progressDocs = await ctx.db.query("userProgress")
        .withIndex("by_userId", q => q.eq("userId", user._id))
        .collect();
        
      const progressByDay = new Map(progressDocs.map(p => [p.dayId, p]));

      const submissions = await ctx.db.query("submissions")
        .withIndex("by_userId", q => q.eq("userId", user._id))
        .collect();
      const submissionsByDay = new Map(submissions.map(s => [s.dayId, s]));

      const descSubmissions = await ctx.db.query("descriptiveSubmissions")
        .withIndex("by_userId", q => q.eq("userId", user._id))
        .collect();
      const descSubmissionsByDay = new Map(descSubmissions.map(s => [s.dayId, s]));

      const codingSubs = await ctx.db.query("codingSubmissions")
        .withIndex("by_userId_and_dayId", q => q.eq("userId", user._id))
        .collect();
      // Sum scored coding points by day
      const codingPointsByDay = new Map();
      for (const cs of codingSubs) {
        if (cs.isScored && cs.pointsAwarded !== undefined && cs.pointsAwarded > 0) {
          codingPointsByDay.set(cs.dayId, (codingPointsByDay.get(cs.dayId) || 0) + cs.pointsAwarded);
        }
      }

      const unlockedDayIds = new Set(unlockedDays.map(d => d._id));
      let actualTotal = 0;

      // Calculate points across all active days (unlocked, or where user has completed work)
      for (const day of allDays) {
        if (day.deleted) continue;

        // A day that targets specific departments only contributes to this
        // student's total if it targets their CURRENT department — matching
        // getLeaderboard/getUserPointsBreakdown/getBootcampCompletionReport
        // (the BUG 4 fix). This was missing here, which caused this repair
        // tool to treat a stale, over-counted totalPoints as already
        // "correct" (no-op) whenever a student had ANY activity — even just
        // an auto-marked attendance — on a day outside their department,
        // masking real drift instead of fixing it.
        const isDeptRestricted = day.targetDepartments && day.targetDepartments.length > 0;
        const countsForTotal = !isDeptRestricted || !user.department || day.targetDepartments!.includes(user.department);
        if (!countsForTotal) continue;

        const isUnlocked = unlockedDayIds.has(day._id);
        const progress = progressByDay.get(day._id);
        const submission = submissionsByDay.get(day._id);
        const descSub = descSubmissionsByDay.get(day._id);
        const codingPts = codingPointsByDay.get(day._id) || 0;

        if (!isUnlocked && !progress?.quizCompleted && !submission?.pointsAwarded && !descSub?.pointsAwarded && codingPts === 0 && !progress?.attendanceMarked) {
          continue;
        }

        // Scale by the day's configured quizPointsOnTime, matching the
        // actual award logic in submitQuizAnswer/saveQuizResult — using the
        // raw quizScore here (as this used to) disagreed with what students
        // were actually awarded whenever a day scales points (or sets them
        // to exactly 0), which is the normal case, not raw pass-through.
        let quizPoints = 0;
        if (progress && progress.quizCompleted && progress.quizScore !== undefined) {
          const maxQuizPoints = day.quizPointsOnTime;
          if (maxQuizPoints !== undefined && maxQuizPoints >= 0 && progress.quizTotal && progress.quizTotal > 0) {
            quizPoints = Math.round((progress.quizScore / progress.quizTotal) * maxQuizPoints);
          } else {
            quizPoints = progress.quizScore;
          }
        }

        let taskPoints = 0;
        if (submission && submission.pointsAwarded) {
          if (submission.awardedScore !== undefined) {
            taskPoints = Math.max(0, submission.awardedScore);
          } else {
            taskPoints = submission.isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0);
          }
        }

        let attendancePoints = 0;
        if (progress && progress.attendanceMarked) {
          if (descSub && descSub.pointsAwarded !== undefined) {
            attendancePoints = descSub.pointsAwarded;
          } else {
            attendancePoints = 5;
          }
        }

        actualTotal += quizPoints + taskPoints + attendancePoints + codingPts;
      }
      
      if (user.totalPoints !== actualTotal) {
        await ctx.db.patch(user._id, { totalPoints: actualTotal });
        fixedCount++;
      }
    }
    
    return fixedCount;
  }
});

export const fixNegativeScores = mutation({
  args: {},
  handler: async (ctx) => {
    await checkAdmin(ctx);
    // Fix submissions with negative awardedScore
    const allSubmissions = await ctx.db.query("submissions").collect();
    let fixedCount = 0;

    for (const sub of allSubmissions) {
      if (sub.awardedScore !== undefined && sub.awardedScore < 0) {
        await ctx.db.patch(sub._id, { awardedScore: 0 });
        fixedCount++;
      }
    }

    // Fix descriptiveSubmissions with negative pointsAwarded
    const allDescSubs = await ctx.db.query("descriptiveSubmissions").collect();
    for (const sub of allDescSubs) {
      if (sub.pointsAwarded !== undefined && sub.pointsAwarded < 0) {
        await ctx.db.patch(sub._id, { pointsAwarded: 0 });
        fixedCount++;
      }
    }

    return { fixedSubmissions: fixedCount };
  }
});
