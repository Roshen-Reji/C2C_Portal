import { mutation } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";

export const migrateQuizAnswers = mutation({
  args: {},
  handler: async (ctx) => {
    // Only fetch 100 documents at a time to prevent timeout or memory limit issues
    const progressDocs = await ctx.db.query("userProgress")
      .filter(q => q.neq(q.field("quizAnswers"), undefined))
      .take(100);

    let count = 0;
    for (const p of progressDocs) {
      if (p.quizAnswers) {
        // Check if a quiz attempt already exists
        const attempt = await ctx.db.query("quizAttempts")
          .withIndex("by_progressId", q => q.eq("progressId", p._id))
          .first();
          
        if (attempt) {
          // If attempt exists but doesn't have answers, patch it
          if (!attempt.quizAnswers) {
            await ctx.db.patch(attempt._id, { quizAnswers: p.quizAnswers });
          }
        } else {
          // Create new attempt
          await ctx.db.insert("quizAttempts", { 
            progressId: p._id, 
            userId: p.userId, 
            dayId: p.dayId, 
            quizAnswers: p.quizAnswers 
          });
        }
      }
      
      // Remove heavy fields from userProgress to save bandwidth
      await ctx.db.patch(p._id, { 
        quizAnswers: undefined,
        quizState: undefined
      });
      
      count++;
    }
    
    return count;
  }
});

/**
 * One-off repair for the deleteWeek cascade bug: before that bug was fixed,
 * deleting a week left its days with a weekId pointing at nothing, so they
 * showed "Unknown Week" everywhere (submissions, quiz results, the day/week
 * counts used for attendance and possible-points denominators). This does
 * NOT delete any day, submission, quiz result, or point — it only
 * reassigns orphaned days to a valid week so they resolve correctly again.
 * Safe to call multiple times: it's a no-op once no orphans remain.
 */
export const reassignOrphanedDaysToWeek = mutation({
  args: { targetWeekId: v.id("weeks") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin") throw new Error("Requires admin role");

    const targetWeek = await ctx.db.get(args.targetWeekId);
    if (!targetWeek) throw new Error("Target week not found");

    const allWeeks = await ctx.db.query("weeks").collect();
    const validWeekIds = new Set(allWeeks.map((w) => w._id));

    const allDays = await ctx.db.query("days").collect();
    const orphanedDays = allDays.filter((d) => !validWeekIds.has(d.weekId));

    for (const day of orphanedDays) {
      await ctx.db.patch(day._id, { weekId: args.targetWeekId });
    }

    return { reassignedCount: orphanedDays.length };
  },
});
