import { query, mutation, internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";

// Helper to check admin authorization
async function checkAdmin(ctx: any) {
  const userId = await auth.getUserId(ctx);
  if (!userId) throw new Error("Unauthorized");
  const user = await ctx.db.get(userId);
  if (user?.role !== "admin") throw new Error("Requires admin role");
  return userId;
}

// Helper to check admin or volunteer
async function checkReviewer(ctx: any) {
  const userId = await auth.getUserId(ctx);
  if (!userId) throw new Error("Unauthorized");
  const user = await ctx.db.get(userId);
  if (user?.role !== "admin" && user?.role !== "volunteer") throw new Error("Requires reviewer role");
  return userId;
}

// ----------------------------------------------------
// ADMIN FUNCTIONS
// ----------------------------------------------------

export const getCodingQuestionsAdmin = query({
  args: {
    dayId: v.id("days"),
    difficulty: v.optional(v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced"))),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    if (args.difficulty) {
      return await ctx.db
        .query("codingQuestions")
        .withIndex("by_dayId_and_difficulty", (q) =>
          q.eq("dayId", args.dayId).eq("difficulty", args.difficulty as any)
        )
        .collect()
        .then((items) => items.sort((a, b) => a.order - b.order));
    }

    return await ctx.db
      .query("codingQuestions")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .collect()
      .then((items) => items.sort((a, b) => a.order - b.order));
  },
});

export const upsertCodingQuestion = mutation({
  args: {
    questionId: v.optional(v.id("codingQuestions")),
    dayId: v.id("days"),
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
    title: v.string(),
    description: v.string(),
    sampleInput: v.optional(v.string()),
    sampleOutput: v.optional(v.string()),
    maxPoints: v.optional(v.number()),
    order: v.number(),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    const { questionId, ...data } = args;

    const day = await ctx.db.get(args.dayId);
    if (!day) throw new Error("Day not found");

    const codingPointsTotal = day.codingPointsTotal ?? 0;
    const maxPoints = args.maxPoints ?? 10;

    if (codingPointsTotal > 0) {
      if (maxPoints > codingPointsTotal) {
        throw new Error(
          `Question points (${maxPoints}) cannot exceed the day's total coding points (${codingPointsTotal}).`
        );
      }
      const allTierQuestions = await ctx.db
        .query("codingQuestions")
        .withIndex("by_dayId_and_difficulty", (q) =>
          q.eq("dayId", args.dayId).eq("difficulty", args.difficulty)
        )
        .collect();
      const otherQuestions = allTierQuestions.filter((q) => q._id !== questionId);
      const tierTotal = otherQuestions.reduce((sum, q) => sum + (q.maxPoints || 10), 0);
      if (tierTotal + maxPoints > codingPointsTotal) {
        throw new Error(
          `Total points for ${args.difficulty} tier (${tierTotal + maxPoints}) would exceed the day's maximum (${codingPointsTotal}).`
        );
      }
    }

    let qId = questionId;
    if (questionId) {
      await ctx.db.patch(questionId, data);
    } else {
      qId = await ctx.db.insert("codingQuestions", data);
    }

    return qId;
  },
});

export const deleteCodingQuestion = mutation({
  args: {
    questionId: v.id("codingQuestions"),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    const question = await ctx.db.get(args.questionId);
    if (!question) return;

    // Clean up any submissions for this question and adjust user points if scored
    const subs = await ctx.db
      .query("codingSubmissions")
      .withIndex("by_dayId", (q) => q.eq("dayId", question.dayId))
      .filter((q) => q.eq(q.field("questionId"), args.questionId))
      .collect();

    for (const sub of subs) {
      if (sub.isScored && sub.pointsAwarded && sub.pointsAwarded > 0) {
        const user = await ctx.db.get(sub.userId);
        if (user) {
          await ctx.db.patch(user._id, {
            totalPoints: Math.max(0, (user.totalPoints || 0) - sub.pointsAwarded),
          });
        }
      }
      await ctx.db.delete(sub._id);
    }

    await ctx.db.delete(args.questionId);
  },
});

export const getCodingConfig = query({
  args: {
    dayId: v.id("days"),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("codingRoundConfig")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .first();
  },
});

export const saveCodingConfig = mutation({
  args: {
    dayId: v.id("days"),
    timerEnabled: v.boolean(),
    timerDuration: v.optional(v.number()),
    codingPointsTotal: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);

    if (args.codingPointsTotal !== undefined) {
      await ctx.db.patch(args.dayId, { codingPointsTotal: Math.max(0, args.codingPointsTotal) });
    }

    const existing = await ctx.db
      .query("codingRoundConfig")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        timerEnabled: args.timerEnabled,
        timerDuration: args.timerDuration,
      });
      return existing._id;
    } else {
      return await ctx.db.insert("codingRoundConfig", {
        dayId: args.dayId,
        timerEnabled: args.timerEnabled,
        timerDuration: args.timerDuration,
      });
    }
  },
});

// ----------------------------------------------------
// ADMIN: CODING SUBMISSIONS REVIEW
// ----------------------------------------------------

export const listCodingSubmissionsAdmin = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin" && user?.role !== "volunteer") return [];

    const allCodingSubs = await ctx.db.query("codingSubmissions").collect();
    
    const allUsers = await ctx.db.query("users").collect();
    const userMap = new Map(allUsers.map(u => [u._id, u]));

    const allDays = await ctx.db.query("days").collect();
    const dayMap = new Map(allDays.map(d => [d._id, d]));

    const allWeeks = await ctx.db.query("weeks").collect();
    const weekMap = new Map(allWeeks.map(w => [w._id, w]));

    const allQuestions = await ctx.db.query("codingQuestions").collect();
    const questionMap = new Map(allQuestions.map(q => [q._id, q]));

    // For volunteers, only show their assigned students
    const filteredSubs = user.role === "volunteer" 
      ? allCodingSubs.filter(s => {
          const student = userMap.get(s.userId);
          return student?.assignedVolunteerId === userId;
        })
      : allCodingSubs;

    return filteredSubs.map(sub => {
      const student = userMap.get(sub.userId);
      const day = dayMap.get(sub.dayId);
      const week = day ? weekMap.get(day.weekId) : null;
      const question = questionMap.get(sub.questionId);
      return {
        ...sub,
        userName: student?.name || student?.email || "Unknown",
        studentDepartment: student?.department || "—",
        studentYear: student?.year || "—",
        dayTitle: day?.title || "Unknown Day",
        weekTitle: week?.title || "Unknown Week",
        weekOrder: week?.order ?? 999,
        dayOrder: day?.order ?? 999,
        questionTitle: question?.title || "Unknown Question",
        questionMaxPoints: question?.maxPoints || 10,
        codingPointsTotal: day?.codingPointsTotal || 0,
      };
    }).sort((a, b) => b.submittedAt - a.submittedAt);
  },
});

export const reviewCodingSubmission = mutation({
  args: {
    submissionId: v.id("codingSubmissions"),
    pointsAwarded: v.number(),
  },
  handler: async (ctx, args) => {
    const reviewerId = await checkReviewer(ctx);
    const submission = await ctx.db.get(args.submissionId);
    if (!submission) throw new Error("Submission not found");

    const question = await ctx.db.get(submission.questionId);
    const maxPoints = question?.maxPoints || 10;
    const clampedPoints = Math.max(0, Math.min(args.pointsAwarded, maxPoints));

    const oldPoints = submission.pointsAwarded || 0;
    const wasScored = submission.isScored === true;
    const diff = clampedPoints - oldPoints;

    await ctx.db.patch(args.submissionId, {
      status: "Reviewed",
      pointsAwarded: clampedPoints,
      reviewedBy: reviewerId,
      reviewedAt: Date.now(),
    });

    // Only update totalPoints if this submission is scored
    if (wasScored && diff !== 0) {
      const user = await ctx.db.get(submission.userId);
      if (user) {
        await ctx.db.patch(user._id, { 
          totalPoints: Math.max(0, (user.totalPoints || 0) + diff) 
        });
      }
    }
  },
});

export const setScoredCodingTier = mutation({
  args: {
    userId: v.id("users"),
    dayId: v.id("days"),
    difficulty: v.string(),
  },
  handler: async (ctx, args) => {
    await checkReviewer(ctx);
    const subs = await ctx.db
      .query("codingSubmissions")
      .withIndex("by_userId_and_dayId", (q) =>
        q.eq("userId", args.userId).eq("dayId", args.dayId)
      )
      .collect();

    let oldScoredPoints = 0;
    let newScoredPoints = 0;

    for (const sub of subs) {
      if (sub.isScored && sub.pointsAwarded) {
        oldScoredPoints += sub.pointsAwarded;
      }
      const shouldBeScored = sub.difficulty === args.difficulty;
      if (shouldBeScored && sub.pointsAwarded) {
        newScoredPoints += sub.pointsAwarded;
      }
      await ctx.db.patch(sub._id, {
        isScored: shouldBeScored,
        status: shouldBeScored ? (sub.status || "Pending Review") : undefined,
      });
    }

    const diff = newScoredPoints - oldScoredPoints;
    if (diff !== 0) {
      const user = await ctx.db.get(args.userId);
      if (user) {
        await ctx.db.patch(user._id, {
          totalPoints: Math.max(0, (user.totalPoints || 0) + diff),
        });
      }
    }
  },
});

// ----------------------------------------------------
// STUDENT FUNCTIONS
// ----------------------------------------------------

export const getCodingQuestionsForRound = query({
  args: {
    dayId: v.id("days"),
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];

    const questions = await ctx.db
      .query("codingQuestions")
      .withIndex("by_dayId_and_difficulty", (q) =>
        q.eq("dayId", args.dayId).eq("difficulty", args.difficulty)
      )
      .collect();

    return questions.sort((a, b) => a.order - b.order);
  },
});

export const submitCodingAnswer = mutation({
  args: {
    dayId: v.id("days"),
    questionId: v.id("codingQuestions"),
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
    code: v.string(),
    language: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");

    // Determine if this difficulty tier is the scored one
    // The first tier the user submits for this day is the scored tier
    const existingForDay = await ctx.db
      .query("codingSubmissions")
      .withIndex("by_userId_and_dayId", (q) =>
        q.eq("userId", userId).eq("dayId", args.dayId)
      )
      .collect();

    let isScored = true;
    if (existingForDay.length > 0) {
      // Check if they already have scored submissions for a specific difficulty
      const scoredSubs = existingForDay.filter(s => s.isScored === true);
      if (scoredSubs.length > 0) {
        const scoredDifficulty = scoredSubs[0].difficulty;
        // If attempting a different tier, this one is not scored
        isScored = (scoredDifficulty === args.difficulty);
      } else {
        // No scored submissions yet — use the difficulty of the earliest submission
        const earliest = existingForDay.sort((a, b) => a.submittedAt - b.submittedAt)[0];
        isScored = (earliest.difficulty === args.difficulty);
      }
    }

    const existing = await ctx.db
      .query("codingSubmissions")
      .withIndex("by_userId_and_questionId", (q) =>
        q.eq("userId", userId).eq("questionId", args.questionId)
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        code: args.code,
        language: args.language,
        difficulty: args.difficulty,
        submittedAt: Date.now(),
        isScored,
        status: isScored ? (existing.status === "Reviewed" ? "Reviewed" : "Pending Review") : existing.status,
      });
      return existing._id;
    } else {
      return await ctx.db.insert("codingSubmissions", {
        userId,
        dayId: args.dayId,
        questionId: args.questionId,
        difficulty: args.difficulty,
        code: args.code,
        language: args.language,
        submittedAt: Date.now(),
        isScored,
        status: isScored ? "Pending Review" : undefined,
      });
    }
  },
});

export const getMyCodingSubmissions = query({
  args: {
    dayId: v.id("days"),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];

    return await ctx.db
      .query("codingSubmissions")
      .withIndex("by_userId_and_dayId", (q) =>
        q.eq("userId", userId).eq("dayId", args.dayId)
      )
      .collect();
  },
});

export const getMyCodingFeedback = query({
  args: {
    dayId: v.id("days"),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return null;

    return await ctx.db
      .query("codingFeedback")
      .withIndex("by_userId_and_dayId", (q) =>
        q.eq("userId", userId).eq("dayId", args.dayId)
      )
      .first();
  },
});

// ----------------------------------------------------
// INTERNAL FUNCTIONS (Used by AI evaluation action)
// ----------------------------------------------------

export const getQuestionsAndSubmissionsForEval = internalQuery({
  args: {
    userId: v.id("users"),
    dayId: v.id("days"),
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
  },
  handler: async (ctx, args) => {
    const questions = await ctx.db
      .query("codingQuestions")
      .withIndex("by_dayId_and_difficulty", (q) =>
        q.eq("dayId", args.dayId).eq("difficulty", args.difficulty)
      )
      .collect();

    const submissions = await ctx.db
      .query("codingSubmissions")
      .withIndex("by_userId_and_dayId", (q) =>
        q.eq("userId", args.userId).eq("dayId", args.dayId)
      )
      .collect();

    const sortedQuestions = questions.sort((a, b) => a.order - b.order);

    return sortedQuestions.map((q) => {
      const sub = submissions.find((s) => s.questionId === q._id);
      return {
        question: q,
        submission: sub || null,
      };
    });
  },
});

export const saveCodingFeedbackInternal = internalMutation({
  args: {
    userId: v.id("users"),
    dayId: v.id("days"),
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
    feedback: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("codingFeedback")
      .withIndex("by_userId_and_dayId", (q) =>
        q.eq("userId", args.userId).eq("dayId", args.dayId)
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        difficulty: args.difficulty,
        feedback: args.feedback,
        generatedAt: Date.now(),
      });
      return existing._id;
    } else {
      return await ctx.db.insert("codingFeedback", {
        userId: args.userId,
        dayId: args.dayId,
        difficulty: args.difficulty,
        feedback: args.feedback,
        generatedAt: Date.now(),
      });
    }
  },
});
