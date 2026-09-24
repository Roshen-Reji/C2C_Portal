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

/**
 * The student's locked coding tier. Chosen once, on the first coding round
 * they open, and permanent from then on (admins can override it).
 *
 * Only this tier is scored, surfaced to staff for review and worth points.
 * Any other tier a student opens is practice: it saves their code so they can
 * come back to it, but never reaches the admin review queue and never awards
 * points. This replaces the old per-day rule that inferred the scored tier
 * from whichever difficulty happened to be submitted first on that day.
 */
function lockedTierOf(user: any): "beginner" | "intermediate" | "advanced" | null {
  return user?.codingDifficulty ?? null;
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

    // Staff only review the student's locked tier. Practice attempts at other
    // difficulties are saved for the student's own benefit but never enter the
    // review queue and never award points, so surfacing them here would just
    // invite reviewers to score work that cannot count.
    const scoredOnly = allCodingSubs.filter((s) => {
      const student = userMap.get(s.userId);
      const locked = student?.codingDifficulty;
      // Fall back to the stored isScored flag for submissions made before
      // tiers were locked on the user record.
      return locked ? s.difficulty === locked : s.isScored === true;
    });

    // For volunteers, only show their assigned students
    const filteredSubs = user.role === "volunteer"
      ? scoredOnly.filter(s => {
          const student = userMap.get(s.userId);
          return student?.assignedVolunteerId === userId;
        })
      : scoredOnly;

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
    let clampedPoints = Math.max(0, Math.min(args.pointsAwarded, maxPoints));

    const wasScored = submission.isScored === true;
    const oldPoints = submission.pointsAwarded || 0;

    // Enforce the day's overall coding cap, not just this question's max.
    // Per-question clamping alone let the day total overflow once a student
    // was reviewed across several questions.
    const day = await ctx.db.get(submission.dayId);
    const dayCap = day?.codingPointsTotal ?? 0;
    if (wasScored && dayCap > 0) {
      const sameDaySubs = await ctx.db
        .query("codingSubmissions")
        .withIndex("by_userId_and_dayId", (q) =>
          q.eq("userId", submission.userId).eq("dayId", submission.dayId)
        )
        .collect();

      const otherScoredPoints = sameDaySubs
        .filter((s) => s._id !== submission._id && s.isScored)
        .reduce((sum, s) => sum + (s.pointsAwarded || 0), 0);

      const remaining = Math.max(0, dayCap - otherScoredPoints);
      clampedPoints = Math.min(clampedPoints, remaining);
    }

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

// ----------------------------------------------------
// STUDENT FUNCTIONS
// ----------------------------------------------------

/**
 * The current student's locked tier, or null if they have never chosen one.
 * The coding round page uses null to decide whether to show the one-time
 * difficulty prompt or go straight into the locked tier.
 */
export const getMyCodingDifficulty = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    return lockedTierOf(user);
  },
});

/**
 * Lock the student's coding tier. This is a one-time choice: once set it can
 * only be changed by an admin (adminSetCodingDifficulty), so a student cannot
 * re-pick an easier tier after seeing the questions.
 */
export const lockMyCodingDifficulty = mutation({
  args: {
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");

    const user = await ctx.db.get(userId);
    if (!user) throw new Error("User not found");

    const existing = lockedTierOf(user);
    if (existing) {
      // Idempotent when re-confirming the same tier (double-click, retry);
      // a genuine change attempt is refused so the lock means something.
      if (existing === args.difficulty) return existing;
      throw new Error("CODING_DIFFICULTY_ALREADY_LOCKED");
    }

    await ctx.db.patch(userId, { codingDifficulty: args.difficulty });
    return args.difficulty;
  },
});

/**
 * Admin override for a student's locked tier.
 *
 * Changing the tier changes which submissions count, so this also re-points
 * scoring at the new tier and reverses any points from the old one — leaving
 * stale scored submissions behind would strand points on work that no longer
 * counts (the same class of "dead points" bug fixed elsewhere).
 */
export const adminSetCodingDifficulty = mutation({
  args: {
    targetUserId: v.id("users"),
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);

    const target = await ctx.db.get(args.targetUserId);
    if (!target) throw new Error("User not found");
    if (lockedTierOf(target) === args.difficulty) return args.difficulty;

    const subs = await ctx.db
      .query("codingSubmissions")
      .withIndex("by_userId_and_dayId", (q) => q.eq("userId", args.targetUserId))
      .collect();

    let pointsDelta = 0;
    for (const sub of subs) {
      const shouldScore = sub.difficulty === args.difficulty;
      if (sub.isScored && !shouldScore) {
        // No longer the scored tier: take back whatever it awarded.
        pointsDelta -= sub.pointsAwarded || 0;
      } else if (!sub.isScored && shouldScore) {
        // Now the scored tier: credit any review it already received.
        pointsDelta += sub.pointsAwarded || 0;
      }

      if (sub.isScored !== shouldScore) {
        await ctx.db.patch(sub._id, {
          isScored: shouldScore,
          // Submissions in the scored tier need a review state; practice ones
          // are pulled out of the review queue entirely.
          status: shouldScore ? (sub.status || "Pending Review") : undefined,
        });
      }
    }

    await ctx.db.patch(args.targetUserId, { codingDifficulty: args.difficulty });

    if (pointsDelta !== 0) {
      const fresh = await ctx.db.get(args.targetUserId);
      if (fresh) {
        await ctx.db.patch(args.targetUserId, {
          totalPoints: Math.max(0, (fresh.totalPoints || 0) + pointsDelta),
        });
      }
    }

    return args.difficulty;
  },
});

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

    const user = await ctx.db.get(userId);
    const lockedTier = lockedTierOf(user);
    if (!lockedTier) {
      // The round page locks the tier before letting anyone code, so reaching
      // here means the client skipped that step.
      throw new Error("CODING_DIFFICULTY_NOT_SET");
    }

    // Only the student's locked tier is scored. Everything else is practice:
    // saved so they can revisit it, but kept out of the review queue and worth
    // no points. Previously this was inferred per-day from whichever tier was
    // submitted first, so the scored tier could differ day to day.
    const isScored = args.difficulty === lockedTier;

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

// ----------------------------------------------------
// REFERENCE MATERIAL (per-difficulty content board)
// ----------------------------------------------------

/**
 * Fetch the reference/content material for a given difficulty tier.
 * Returns null if no material has been set for that tier yet.
 * Public query — students need to read this during the coding round.
 */
export const getReferenceMaterial = query({
  args: {
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("codingReferenceMaterial")
      .withIndex("by_difficulty", (q) => q.eq("difficulty", args.difficulty))
      .first();
  },
});

/**
 * Create or update the reference material for a difficulty tier (admin only).
 * Upsert semantics: one document per difficulty.
 */
export const upsertReferenceMaterial = mutation({
  args: {
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
    title: v.string(),
    description: v.optional(v.string()),
    links: v.optional(v.array(v.object({
      label: v.string(),
      url: v.string(),
    }))),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);

    const existing = await ctx.db
      .query("codingReferenceMaterial")
      .withIndex("by_difficulty", (q) => q.eq("difficulty", args.difficulty))
      .first();

    const data = {
      difficulty: args.difficulty,
      title: args.title,
      description: args.description,
      links: args.links,
      updatedAt: Date.now(),
    };

    if (existing) {
      await ctx.db.patch(existing._id, data);
      return existing._id;
    } else {
      return await ctx.db.insert("codingReferenceMaterial", data);
    }
  },
});

/**
 * Delete the reference material for a difficulty tier (admin only).
 */
export const deleteReferenceMaterial = mutation({
  args: {
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);

    const existing = await ctx.db
      .query("codingReferenceMaterial")
      .withIndex("by_difficulty", (q) => q.eq("difficulty", args.difficulty))
      .first();

    if (existing) {
      await ctx.db.delete(existing._id);
    }
  },
});

