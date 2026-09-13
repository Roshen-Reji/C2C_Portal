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
    order: v.number(),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    const { questionId, ...data } = args;

    if (questionId) {
      await ctx.db.patch(questionId, data);
      return questionId;
    } else {
      return await ctx.db.insert("codingQuestions", data);
    }
  },
});

export const deleteCodingQuestion = mutation({
  args: {
    questionId: v.id("codingQuestions"),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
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
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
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
