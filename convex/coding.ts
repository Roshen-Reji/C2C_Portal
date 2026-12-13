import { query, mutation, internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";
import { internal } from "./_generated/api";
import { codingLevelMatches, dayCountsForStudent, viewingCodingLevelOf } from "./points";
import { isDaySubmissionLocked } from "./deadlines";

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

const codingLevel = v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced"));

/**
 * The student's coding level. Chosen once, alongside department and year, the
 * first time they open the roadmap, and permanent from then on (admins can
 * override it). Like year, it decides which days the student sees: days with
 * targetCodingLevels only show up for students at one of those levels.
 */
function lockedTierOf(user: any): "beginner" | "intermediate" | "advanced" | null {
  return user?.codingDifficulty ?? null;
}

function isStudent(user: any) {
  return !!user && (!user.role || user.role === "student");
}

/**
 * Whether an answer to `question` by `student` counts toward their points.
 *
 * It counts when the day is meant for the student (department, year and
 * coding level all match — the same rule the leaderboard uses) and, for
 * legacy days that still split questions into tiers, the question is at the
 * student's level. Staff previewing a round never score.
 */
function answerIsScored(student: any, day: any, question: any): boolean {
  if (!isStudent(student) || !day || !question) return false;
  if (question.dayId !== day._id) return false;
  if (!dayCountsForStudent(day, student)) return false;
  return !question.difficulty || question.difficulty === lockedTierOf(student);
}

/**
 * Keep day.codingPointsTotal equal to the most coding points a student can
 * earn on the day: the sum of every question's max points. Legacy questions
 * tagged with a tier are summed per tier and only the largest tier counts,
 * since a student is only scored on one tier. The leaderboard and completion
 * reports read this field as the day's coding maximum.
 */
async function syncDayCodingPoints(ctx: any, dayId: any) {
  const questions = await ctx.db
    .query("codingQuestions")
    .withIndex("by_dayId", (q: any) => q.eq("dayId", dayId))
    .collect();

  let untagged = 0;
  const perTier = new Map<string, number>();
  for (const q of questions) {
    const pts = q.maxPoints ?? 10;
    if (!q.difficulty) untagged += pts;
    else perTier.set(q.difficulty, (perTier.get(q.difficulty) || 0) + pts);
  }
  const largestTier = Math.max(0, ...perTier.values());
  await ctx.db.patch(dayId, { codingPointsTotal: untagged + largestTier });
}

// ----------------------------------------------------
// ADMIN FUNCTIONS
// ----------------------------------------------------

export const getCodingQuestionsAdmin = query({
  args: {
    dayId: v.id("days"),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    const questions = await ctx.db
      .query("codingQuestions")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .collect();
    return questions.sort((a, b) => a.order - b.order);
  },
});

export const upsertCodingQuestion = mutation({
  args: {
    questionId: v.optional(v.id("codingQuestions")),
    dayId: v.id("days"),
    title: v.string(),
    description: v.string(),
    sampleInput: v.optional(v.string()),
    sampleOutput: v.optional(v.string()),
    maxPoints: v.number(),
    order: v.number(),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    const { questionId, ...data } = args;

    const day = await ctx.db.get(args.dayId);
    if (!day) throw new Error("Day not found");
    if (!Number.isFinite(args.maxPoints) || args.maxPoints < 1) {
      throw new Error("Max points must be at least 1.");
    }

    let qId = questionId;
    if (questionId) {
      const existing = await ctx.db.get(questionId);
      if (!existing || existing.dayId !== args.dayId) throw new Error("Question not found");
      await ctx.db.patch(questionId, data);

      // Lowering a question's max below a mark already given would leave the
      // student holding more points than the question is now worth.
      if (args.maxPoints < (existing.maxPoints ?? 10)) {
        const subs = await ctx.db
          .query("codingSubmissions")
          .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
          .filter((q) => q.eq(q.field("questionId"), questionId))
          .collect();
        for (const sub of subs) {
          const awarded = sub.pointsAwarded ?? 0;
          if (awarded <= args.maxPoints) continue;
          await ctx.db.patch(sub._id, { pointsAwarded: args.maxPoints });
          if (sub.isScored) {
            const student = await ctx.db.get(sub.userId);
            if (student) {
              await ctx.db.patch(student._id, {
                totalPoints: Math.max(0, (student.totalPoints || 0) - (awarded - args.maxPoints)),
              });
            }
          }
        }
      }
    } else {
      qId = await ctx.db.insert("codingQuestions", data);
    }

    await syncDayCodingPoints(ctx, args.dayId);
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

    const drafts = await ctx.db
      .query("codingDrafts")
      .withIndex("by_questionId", (q) => q.eq("questionId", args.questionId))
      .collect();
    for (const draft of drafts) await ctx.db.delete(draft._id);

    await ctx.db.delete(args.questionId);
    await syncDayCodingPoints(ctx, question.dayId);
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

    // Only answers that can earn points reach the review queue. Staff
    // previews and answers on days not meant for the student are left out so
    // reviewers never mark work that cannot count.
    const scoredOnly = allCodingSubs.filter((s) => s.isScored === true);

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
        studentCodingLevel: student?.codingDifficulty || null,
        dayTitle: day?.title || "Unknown Day",
        weekTitle: week?.title || "Unknown Week",
        weekOrder: week?.order ?? 999,
        dayOrder: day?.order ?? 999,
        questionTitle: question?.title || "Unknown Question",
        questionDescription: question?.description || "",
        questionSampleInput: question?.sampleInput || "",
        questionSampleOutput: question?.sampleOutput || "",
        questionMaxPoints: question?.maxPoints ?? 10,
        codingPointsTotal: day?.codingPointsTotal || 0,
      };
    }).sort((a, b) => b.submittedAt - a.submittedAt);
  },
});

/**
 * A volunteer/admin marks one answer. The mark is capped at the question's max
 * points and only the difference from any earlier mark is applied to the
 * student's totalPoints, so re-marking never double counts.
 */
/**
 * Admin: wipe one student's coding round for one day so they can redo it.
 *
 * Deletes every answer they have for the day (scored and practice), their
 * drafts, their timer start and any AI feedback. Marks already given on
 * scored answers are taken back off totalPoints in the same transaction.
 * The leaderboard/profile views sum from codingSubmissions, so removing the
 * rows removes the marks there too.
 */
export const resetStudentCodingRound = mutation({
  args: {
    userId: v.id("users"),
    dayId: v.id("days"),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);

    const student = await ctx.db.get(args.userId);
    if (!student) throw new Error("Student not found");

    const subs = await ctx.db
      .query("codingSubmissions")
      .withIndex("by_userId_and_dayId", (q) => q.eq("userId", args.userId).eq("dayId", args.dayId))
      .collect();

    let pointsRemoved = 0;
    for (const sub of subs) {
      // Only scored answers ever added to totalPoints (see reviewCodingSubmission).
      if (sub.isScored && (sub.pointsAwarded ?? 0) > 0) {
        pointsRemoved += sub.pointsAwarded ?? 0;
      }
      await ctx.db.delete(sub._id);
    }

    const drafts = await ctx.db
      .query("codingDrafts")
      .withIndex("by_userId_and_dayId", (q) => q.eq("userId", args.userId).eq("dayId", args.dayId))
      .collect();
    for (const draft of drafts) await ctx.db.delete(draft._id);

    // Removing the attempt restarts the timer on their next open. A finalize
    // job already scheduled for the old attempt finds no attempt and no-ops.
    const attempts = await ctx.db
      .query("codingAttempts")
      .withIndex("by_userId_and_dayId", (q) => q.eq("userId", args.userId).eq("dayId", args.dayId))
      .collect();
    for (const attempt of attempts) await ctx.db.delete(attempt._id);

    const feedback = await ctx.db
      .query("codingFeedback")
      .withIndex("by_userId_and_dayId", (q) => q.eq("userId", args.userId).eq("dayId", args.dayId))
      .collect();
    for (const f of feedback) await ctx.db.delete(f._id);

    if (pointsRemoved > 0) {
      await ctx.db.patch(args.userId, {
        totalPoints: Math.max(0, (student.totalPoints || 0) - pointsRemoved),
      });
    }

    return { deletedAnswers: subs.length, pointsRemoved };
  },
});

export const reviewCodingSubmission = mutation({
  args: {
    submissionId: v.id("codingSubmissions"),
    pointsAwarded: v.number(),
  },
  handler: async (ctx, args) => {
    const reviewerId = await checkReviewer(ctx);
    const reviewer = await ctx.db.get(reviewerId);
    const submission = await ctx.db.get(args.submissionId);
    if (!submission) throw new Error("Submission not found");
    if (!submission.isScored) throw new Error("This answer does not count toward points.");

    const student = await ctx.db.get(submission.userId);
    if (reviewer?.role === "volunteer" && student?.assignedVolunteerId !== reviewerId) {
      throw new Error("You can only mark your assigned students.");
    }

    const question = await ctx.db.get(submission.questionId);
    const maxPoints = question?.maxPoints ?? 10;
    const requested = Number.isFinite(args.pointsAwarded) ? args.pointsAwarded : 0;
    const clampedPoints = Math.max(0, Math.min(requested, maxPoints));

    const diff = clampedPoints - (submission.pointsAwarded || 0);

    await ctx.db.patch(args.submissionId, {
      status: "Reviewed",
      pointsAwarded: clampedPoints,
      reviewedBy: reviewerId,
      reviewedAt: Date.now(),
    });

    if (diff !== 0 && student) {
      await ctx.db.patch(student._id, {
        totalPoints: Math.max(0, (student.totalPoints || 0) + diff),
      });
    }
  },
});

// ----------------------------------------------------
// STUDENT FUNCTIONS
// ----------------------------------------------------

/**
 * The current student's coding level, or null if they have never chosen one.
 * The roadmap uses null to ask for it alongside department and year.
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
 * Set the student's coding level. This is a one-time choice: once set it can
 * only be changed by an admin (adminSetCodingDifficulty).
 */
export const lockMyCodingDifficulty = mutation({
  args: {
    difficulty: codingLevel,
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");

    const user = await ctx.db.get(userId);
    if (!user) throw new Error("User not found");

    const existing = lockedTierOf(user);
    if (existing) {
      // Idempotent when re-confirming the same level (double-click, retry);
      // a genuine change attempt is refused so the lock means something.
      if (existing === args.difficulty) return existing;
      throw new Error("CODING_DIFFICULTY_ALREADY_LOCKED");
    }

    await ctx.db.patch(userId, { codingDifficulty: args.difficulty });
    return args.difficulty;
  },
});

/**
 * Admin override for a student's coding level.
 *
 * Changing the level changes which days are meant for the student, so every
 * coding answer is re-checked: answers that no longer count give back their
 * points and leave the review queue, and answers that now count are credited.
 */
export const adminSetCodingDifficulty = mutation({
  args: {
    targetUserId: v.id("users"),
    difficulty: codingLevel,
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);

    const target = await ctx.db.get(args.targetUserId);
    if (!target) throw new Error("User not found");
    if (lockedTierOf(target) === args.difficulty) return args.difficulty;

    const updatedStudent = { ...target, codingDifficulty: args.difficulty };

    const subs = await ctx.db
      .query("codingSubmissions")
      .withIndex("by_userId_and_dayId", (q) => q.eq("userId", args.targetUserId))
      .collect();

    let pointsDelta = 0;
    for (const sub of subs) {
      const day = await ctx.db.get(sub.dayId);
      const question = await ctx.db.get(sub.questionId);
      const shouldScore = answerIsScored(updatedStudent, day, question);

      if (sub.isScored && !shouldScore) {
        // No longer counts: take back whatever it awarded.
        pointsDelta -= sub.pointsAwarded || 0;
      } else if (!sub.isScored && shouldScore) {
        // Now counts: credit any mark it already received.
        pointsDelta += sub.pointsAwarded || 0;
      }

      if (!!sub.isScored !== shouldScore) {
        await ctx.db.patch(sub._id, {
          isScored: shouldScore,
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

/**
 * The questions for a day's coding round. Students get questions for days
 * they can currently see — their own level, or the level they are browsing —
 * and, on legacy tiered days, only that level's questions. Staff get every
 * question so they can preview.
 *
 * Each question carries `counts`: whether an answer to it earns points and
 * goes to reviewers. It is false for anything reached through browse mode,
 * so the page can label those answers as practice.
 */
export const getCodingQuestionsForRound = query({
  args: {
    dayId: v.id("days"),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    const day = await ctx.db.get(args.dayId);
    if (!user || !day || !day.codingEnabled) return [];

    const questions = await ctx.db
      .query("codingQuestions")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .collect();

    let visible = questions;
    if (isStudent(user)) {
      const level = viewingCodingLevelOf(user);
      visible = codingLevelMatches(day, level)
        ? questions.filter((q) => !q.difficulty || level === "ALL" || q.difficulty === level)
        : [];
    }

    return visible
      .sort((a, b) => a.order - b.order)
      .map((q) => ({ ...q, counts: answerIsScored(user, day, q) }));
  },
});

// ----------------------------------------------------
// STUDENT: TIMED ROUND, DRAFTS AND SUBMISSIONS
// ----------------------------------------------------

// Network allowance on the round deadline, same as the quiz's 5s buffer.
const TIME_GRACE_MS = 5000;

/**
 * When this student's round ends, or null if the day has no timer (or the
 * student has not opened the round yet). Read from the current config each
 * time so an admin extending the timer mid-round takes effect.
 */
async function roundEndsAt(ctx: any, dayId: any, attempt: any): Promise<number | null> {
  if (!attempt) return null;
  const config = await ctx.db
    .query("codingRoundConfig")
    .withIndex("by_dayId", (q: any) => q.eq("dayId", dayId))
    .first();
  if (!config?.timerEnabled || !config.timerDuration) return null;
  return attempt.startedAt + config.timerDuration * 1000;
}

async function getAttempt(ctx: any, userId: any, dayId: any) {
  return await ctx.db
    .query("codingAttempts")
    .withIndex("by_userId_and_dayId", (q: any) => q.eq("userId", userId).eq("dayId", dayId))
    .first();
}

/** Same rule as tasks and quizzes: lock once the day's effective deadline passes. */
function dayIsLocked(day: any) {
  return isDaySubmissionLocked(day, Date.now());
}

/**
 * Why a student can't change answers on this day right now, or null if they
 * can. Staff are never limited.
 */
async function writeBlockReason(ctx: any, user: any, day: any): Promise<string | null> {
  if (!isStudent(user)) return null;
  if (dayIsLocked(day)) return "CODING_LOCKED";
  const attempt = await getAttempt(ctx, user._id, day._id);
  const endsAt = await roundEndsAt(ctx, day._id, attempt);
  if (endsAt !== null && Date.now() > endsAt + TIME_GRACE_MS) return "CODING_TIME_UP";
  return null;
}

/**
 * Create or update the student's submission for one question and clear its
 * draft. Shared by manual submit and the automatic submit at time-up.
 */
async function writeSubmission(ctx: any, user: any, day: any, question: any, code: string, language: string) {
  const isScored = answerIsScored(user, day, question);

  const existing = await ctx.db
    .query("codingSubmissions")
    .withIndex("by_userId_and_questionId", (q: any) =>
      q.eq("userId", user._id).eq("questionId", question._id)
    )
    .first();

  let id = existing?._id;
  if (existing) {
    // Once marked, the answer is frozen so the mark always matches the code
    // the reviewer actually read.
    if (existing.status === "Reviewed") throw new Error("CODING_ALREADY_REVIEWED");
    await ctx.db.patch(existing._id, {
      code,
      language,
      difficulty: question.difficulty,
      submittedAt: Date.now(),
      isScored,
      status: isScored ? "Pending Review" : undefined,
    });
  } else {
    id = await ctx.db.insert("codingSubmissions", {
      userId: user._id,
      dayId: day._id,
      questionId: question._id,
      difficulty: question.difficulty,
      code,
      language,
      submittedAt: Date.now(),
      isScored,
      status: isScored ? "Pending Review" : undefined,
    });
  }

  const draft = await ctx.db
    .query("codingDrafts")
    .withIndex("by_userId_and_questionId", (q: any) =>
      q.eq("userId", user._id).eq("questionId", question._id)
    )
    .first();
  if (draft) await ctx.db.delete(draft._id);

  return id;
}

/**
 * Open the coding round. Like startOrResumeQuiz: the first open stamps the
 * start time on the server, later opens resume from it, so the timer keeps
 * running across refreshes and tab closes. Returns what the page needs to
 * show the countdown (serverNow lets the client correct for clock skew).
 */
export const startOrResumeCodingRound = mutation({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const user = await ctx.db.get(userId);
    const day = await ctx.db.get(args.dayId);
    if (!user || !day) throw new Error("Day not found");

    if (!isStudent(user)) {
      return { endsAt: null, serverNow: Date.now(), locked: false, timeUp: false };
    }

    let attempt = await getAttempt(ctx, userId, args.dayId);
    if (!attempt && !dayIsLocked(day)) {
      const attemptId = await ctx.db.insert("codingAttempts", {
        userId,
        dayId: args.dayId,
        startedAt: Date.now(),
      });
      attempt = await ctx.db.get(attemptId);

      const endsAt = await roundEndsAt(ctx, args.dayId, attempt);
      if (endsAt !== null) {
        // Submit any autosaved drafts when time runs out, even if the
        // student has closed the page by then.
        await ctx.scheduler.runAt(endsAt + TIME_GRACE_MS, internal.coding.finalizeTimedRound, {
          userId,
          dayId: args.dayId,
        });
      }
    }

    const serverNow = Date.now();
    const endsAt = await roundEndsAt(ctx, args.dayId, attempt);
    return {
      endsAt,
      serverNow,
      locked: isDaySubmissionLocked(day, serverNow),
      timeUp: endsAt !== null && serverNow > endsAt,
    };
  },
});

/**
 * At the end of a timed round, submit every draft that was saved before the
 * deadline. If an admin extended the timer since this was scheduled, it
 * reschedules itself for the new end time instead.
 */
export const finalizeTimedRound = internalMutation({
  args: { userId: v.id("users"), dayId: v.id("days") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    const day = await ctx.db.get(args.dayId);
    if (!user || !day) return null;

    const attempt = await getAttempt(ctx, args.userId, args.dayId);
    const endsAt = await roundEndsAt(ctx, args.dayId, attempt);
    if (endsAt === null) return null; // timer turned off: drafts stay drafts
    if (Date.now() < endsAt + TIME_GRACE_MS) {
      await ctx.scheduler.runAt(endsAt + TIME_GRACE_MS, internal.coding.finalizeTimedRound, args);
      return null;
    }

    const drafts = await ctx.db
      .query("codingDrafts")
      .withIndex("by_userId_and_dayId", (q) => q.eq("userId", args.userId).eq("dayId", args.dayId))
      .collect();

    for (const draft of drafts) {
      const question = await ctx.db.get(draft.questionId);
      if (!question || draft.updatedAt > endsAt + TIME_GRACE_MS) {
        await ctx.db.delete(draft._id);
        continue;
      }
      try {
        await writeSubmission(ctx, user, day, question, draft.code, draft.language);
      } catch {
        // Already marked: the marked answer stands.
        await ctx.db.delete(draft._id);
      }
    }
    return null;
  },
});

/** Autosave work in progress. Never visible to reviewers. */
export const saveCodingDraft = mutation({
  args: {
    dayId: v.id("days"),
    questionId: v.id("codingQuestions"),
    code: v.string(),
    language: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const user = await ctx.db.get(userId);
    const day = await ctx.db.get(args.dayId);
    const question = await ctx.db.get(args.questionId);
    if (!user || !day || !question || question.dayId !== args.dayId) throw new Error("Question not found");

    const blocked = await writeBlockReason(ctx, user, day);
    if (blocked) return { saved: false, reason: blocked };

    const existing = await ctx.db
      .query("codingDrafts")
      .withIndex("by_userId_and_questionId", (q) =>
        q.eq("userId", userId).eq("questionId", args.questionId)
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, { code: args.code, language: args.language, updatedAt: Date.now() });
    } else {
      await ctx.db.insert("codingDrafts", {
        userId,
        dayId: args.dayId,
        questionId: args.questionId,
        code: args.code,
        language: args.language,
        updatedAt: Date.now(),
      });
    }
    return { saved: true, reason: null };
  },
});

/** Throw away a draft, e.g. when the student reverts to their submitted answer. */
export const discardCodingDraft = mutation({
  args: { questionId: v.id("codingQuestions") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const draft = await ctx.db
      .query("codingDrafts")
      .withIndex("by_userId_and_questionId", (q) =>
        q.eq("userId", userId).eq("questionId", args.questionId)
      )
      .first();
    if (draft) await ctx.db.delete(draft._id);
    return null;
  },
});

export const getMyCodingDrafts = query({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    return await ctx.db
      .query("codingDrafts")
      .withIndex("by_userId_and_dayId", (q) => q.eq("userId", userId).eq("dayId", args.dayId))
      .collect();
  },
});

export const submitCodingAnswer = mutation({
  args: {
    dayId: v.id("days"),
    questionId: v.id("codingQuestions"),
    code: v.string(),
    language: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");

    const user = await ctx.db.get(userId);
    if (!user) throw new Error("User not found");
    if (isStudent(user) && !lockedTierOf(user)) {
      throw new Error("CODING_DIFFICULTY_NOT_SET");
    }

    const day = await ctx.db.get(args.dayId);
    const question = await ctx.db.get(args.questionId);
    if (!day || !question || question.dayId !== args.dayId) throw new Error("Question not found");
    if (
      isStudent(user) &&
      !codingLevelMatches(day, lockedTierOf(user)) &&
      !codingLevelMatches(day, viewingCodingLevelOf(user))
    ) {
      throw new Error("CODING_DAY_NOT_FOR_YOUR_LEVEL");
    }

    const blocked = await writeBlockReason(ctx, user, day);
    if (blocked) throw new Error(blocked);

    // Browse-mode answers (another department, year or level) are saved as
    // practice: never scored and never shown to reviewers. This depends only
    // on the student's own department/year/level, not on what they are
    // browsing, so browsing can never add or remove real points.
    return await writeSubmission(ctx, user, day, question, args.code, args.language);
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

// ----------------------------------------------------
// INTERNAL FUNCTIONS (Used by AI evaluation action)
// ----------------------------------------------------

export const getQuestionsAndSubmissionsForEval = internalQuery({
  args: {
    userId: v.id("users"),
    dayId: v.id("days"),
    difficulty: codingLevel,
  },
  handler: async (ctx, args) => {
    const questions = await ctx.db
      .query("codingQuestions")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .collect();

    const submissions = await ctx.db
      .query("codingSubmissions")
      .withIndex("by_userId_and_dayId", (q) =>
        q.eq("userId", args.userId).eq("dayId", args.dayId)
      )
      .collect();

    const sortedQuestions = questions
      .filter((q) => !q.difficulty || q.difficulty === args.difficulty)
      .sort((a, b) => a.order - b.order);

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
    difficulty: codingLevel,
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
