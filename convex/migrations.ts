import { mutation } from "./_generated/server";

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
