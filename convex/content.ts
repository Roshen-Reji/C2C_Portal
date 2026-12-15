import { query, mutation, action } from "./_generated/server";
import { v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { auth } from "./auth";
import { attendancePointsForDay, quizPointsForDay, codingLevelMatches, viewingCodingLevelOf, dayCountsForStudent } from "./points";
import { isDaySubmissionLocked, validateDayDeadlines } from "./deadlines";

// Returns the authoritative Convex server clock so client UIs do not rely on skewed local device clocks.
export const getServerTime = action({
  args: {},
  handler: async () => Date.now(),
});

// Middleware to check admin status
async function checkAdmin(ctx: any) {
  const userId = await auth.getUserId(ctx);
  if (!userId) throw new Error("Unauthorized");
  const user = await ctx.db.get(userId);
  if (user?.role !== "admin") throw new Error("Requires admin role");
  return userId;
}

export const getWeeks = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("weeks").withIndex("by_order").collect();
  },
});

export const getDays = query({
  args: { weekId: v.optional(v.id("weeks")) },
  handler: async (ctx, args) => {
    let days;
    if (args.weekId) {
      days = await ctx.db
        .query("days")
        .withIndex("by_weekId", (q) => q.eq("weekId", args.weekId as any))
        .collect();
    } else {
      days = await ctx.db.query("days").collect();
    }

    // Filter days based on user department and year if they are a student
    const userId = await auth.getUserId(ctx);
    let daysWithStatus = days;

    if (userId) {
      const user = await ctx.db.get(userId);
      if (user && (!user.role || user.role === "student")) {
        const effectiveDepartment = user.viewingDepartment || user.department;
        const effectiveYear = user.viewingYear || user.year;
        days = days.filter((day) => {
          const depMatch = effectiveDepartment === "ALL" || !day.targetDepartments || day.targetDepartments.length === 0 ||
            (effectiveDepartment && day.targetDepartments.includes(effectiveDepartment));
          const yearMatch = effectiveYear === "ALL" || !day.targetYears || day.targetYears.length === 0 ||
            (effectiveYear && day.targetYears.includes(effectiveYear));
          return depMatch && yearMatch && codingLevelMatches(day, viewingCodingLevelOf(user));
        });
      }

      const mySubmissions = await ctx.db
        .query("submissions")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect();

      const myProgress = await ctx.db
        .query("userProgress")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect();

      daysWithStatus = days.map(day => {
        const hasTask = !!day.taskDescription;
        const sub = mySubmissions.find(s => s.dayId === day._id);
        const taskCompleted = hasTask ? !!sub : (!!sub || (myProgress.find(p => p.dayId === day._id)?.quizCompleted || false));
        return { ...day, isCompleted: taskCompleted };
      });
    } else {
      daysWithStatus = days.map(day => ({ ...day, isCompleted: false }));
    }

    return daysWithStatus.sort((a, b) => (a.order || 0) - (b.order || 0));
  },
});

export const getDay = query({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.dayId);
  },
});

export const getNextIncompleteDay = query({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    const currentDay = await ctx.db.get(args.dayId);
    if (!currentDay) return null;

    let days = await ctx.db.query("days").collect();

    const userId = await auth.getUserId(ctx);
    if (!userId) return null;

    const user = await ctx.db.get(userId);
    if (user && (!user.role || user.role === "student")) {
      const effectiveDepartment = user.viewingDepartment || user.department;
      const effectiveYear = user.viewingYear || user.year;
      days = days.filter((day) => {
        const depMatch = effectiveDepartment === "ALL" || !day.targetDepartments || day.targetDepartments.length === 0 ||
          (effectiveDepartment && day.targetDepartments.includes(effectiveDepartment));
        const yearMatch = effectiveYear === "ALL" || !day.targetYears || day.targetYears.length === 0 ||
          (effectiveYear && day.targetYears.includes(effectiveYear));
        return depMatch && yearMatch && codingLevelMatches(day, viewingCodingLevelOf(user));
      });
    }

    days.sort((a, b) => (a.order || 0) - (b.order || 0));
    days = days.filter(d => (d.order || 0) > (currentDay.order || 0) && !d.deleted);

    if (days.length === 0) return null;

    const mySubmissions = await ctx.db
      .query("submissions")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .collect();

    const myProgress = await ctx.db
      .query("userProgress")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .collect();

    for (const day of days) {
      const hasTask = !!day.taskDescription;
      const sub = mySubmissions.find(s => s.dayId === day._id);
      const taskCompleted = hasTask ? !!sub : (!!sub || (myProgress.find(p => p.dayId === day._id)?.quizCompleted || false));

      if (!taskCompleted) {
        return day._id;
      }
    }

    return null;
  },
});

export const getQuiz = query({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("quizzes")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .first();
  }
});

export const createWeek = mutation({
  args: { title: v.string(), description: v.optional(v.string()), status: v.string(), order: v.number(), unlockAt: v.optional(v.number()), deadlineAt: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    return await ctx.db.insert("weeks", args);
  },
});

export const createDay = mutation({
  args: {
    weekId: v.id("weeks"),
    title: v.string(),
    description: v.optional(v.string()),
    order: v.number(),
    targetDepartments: v.optional(v.array(v.string())),
    targetYears: v.optional(v.array(v.string())),
    targetCodingLevels: v.optional(v.array(v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")))),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    return await ctx.db.insert("days", { ...args, deleted: false });
  },
});

export const updateWeek = mutation({
  args: {
    weekId: v.id("weeks"),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    status: v.optional(v.string()),
    order: v.optional(v.number()),
    unlockAt: v.optional(v.union(v.number(), v.null())),
    deadlineAt: v.optional(v.union(v.number(), v.null())),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    const { weekId, ...rawUpdates } = args;
    const updates: Record<string, unknown> = { ...rawUpdates };
    // Map explicit nulls from the client back to undefined so ctx.db.patch unsets cleared fields.
    for (const key of ["unlockAt", "deadlineAt"] as const) {
      if (updates[key] === null) updates[key] = undefined;
    }
    return await ctx.db.patch(weekId, updates);
  },
});

export const deleteWeek = mutation({
  args: { weekId: v.id("weeks") },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);

    // Deleting a week must also delete its days — otherwise a day's weekId
    // points at nothing, and anything that resolves that day's week (e.g.
    // listSubmissions, listQuizSubmissions) shows "Unknown Week" forever even
    // though the day itself, and any submissions/progress on it, still exist.
    const orphanedDays = await ctx.db
      .query("days")
      .withIndex("by_weekId", (q) => q.eq("weekId", args.weekId))
      .collect();
    for (const day of orphanedDays) {
      await ctx.db.delete(day._id);
    }

    return await ctx.db.delete(args.weekId);
  },
});

/**
 * Purpose: Update an existing day node with metadata and time gates.
 *
 * @param {Object} args - Object containing dayId and any fields to update (e.g., unlockAt, pointsOnTime).
 * @returns {Promise<void>}
 *
 * Errors:
 *   - UNAUTHORIZED
 *   - REQUIRES_ADMIN_ROLE
 *
 * Side Effects:
 *   - Patches the days table
 */
export const updateDay = mutation({
  args: {
    dayId: v.id("days"),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    videoUrl: v.optional(v.string()),
    videoTitle: v.optional(v.string()),
    isLiveSession: v.optional(v.boolean()),
    googleMeetLink: v.optional(v.string()),
    unlockAt: v.optional(v.union(v.number(), v.null())),
    deadlineAt: v.optional(v.union(v.number(), v.null())),
    lateDeadlineAt: v.optional(v.union(v.number(), v.null())),
    quizPointsOnTime: v.optional(v.union(v.number(), v.null())),
    taskPointsOnTime: v.optional(v.number()),
    taskPointsLate: v.optional(v.number()),
    feedbackEnabled: v.optional(v.boolean()),
    attendanceEnabled: v.optional(v.boolean()),
    attendancePoints: v.optional(v.union(v.number(), v.null())),
    attendanceFeedbackQuestion: v.optional(v.union(v.string(), v.null())),
    starRatingEnabled: v.optional(v.boolean()),
    feedbackQuestion: v.optional(v.union(v.string(), v.null())),
    codingEnabled: v.optional(v.boolean()),
    codingPointsTotal: v.optional(v.number()),
    references: v.optional(v.array(v.string())),
    order: v.optional(v.number()),
    taskDescription: v.optional(v.string()),
    descriptiveQuestions: v.optional(v.array(v.string())),
    targetDepartments: v.optional(v.array(v.string())),
    targetYears: v.optional(v.array(v.string())),
    targetCodingLevels: v.optional(v.array(v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")))),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    const { dayId, ...rawUpdates } = args;
    const updates: Record<string, unknown> = { ...rawUpdates };
    // Map explicit nulls from the client back to undefined so ctx.db.patch unsets cleared fields.
    for (const key of [
      "unlockAt",
      "deadlineAt",
      "lateDeadlineAt",
      "quizPointsOnTime",
      "attendancePoints",
      "attendanceFeedbackQuestion",
      "feedbackQuestion",
    ] as const) {
      if (updates[key] === null) updates[key] = undefined;
    }

    if ("deadlineAt" in updates || "lateDeadlineAt" in updates) {
      const existing = await ctx.db.get(dayId);
      const nextDeadlineAt =
        "deadlineAt" in updates ? (updates.deadlineAt as number | undefined) : existing?.deadlineAt;
      const nextLateDeadlineAt =
        "lateDeadlineAt" in updates ? (updates.lateDeadlineAt as number | undefined) : existing?.lateDeadlineAt;
      const deadlineError = validateDayDeadlines(nextDeadlineAt, nextLateDeadlineAt);
      if (deadlineError) {
        throw new Error(deadlineError);
      }
    }

    return await ctx.db.patch(dayId, updates);
  },
});

export const deleteDay = mutation({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    return await ctx.db.delete(args.dayId);
  },
});

export const upsertQuiz = mutation({
  args: {
    dayId: v.id("days"),
    timeLimit: v.optional(v.number()),
    isComprehensive: v.optional(v.boolean()),
    passage: v.optional(v.string()),
    questions: v.optional(v.array(
      v.object({
        question: v.string(),
        options: v.array(v.string()),
        answerIndex: v.number(),
        imageUrl: v.optional(v.string()),
      })
    )),
    sections: v.optional(v.array(
      v.object({
        id: v.string(),
        title: v.string(),
        type: v.union(v.literal("normal"), v.literal("comprehensive")),
        timeLimit: v.optional(v.number()),
        passage: v.optional(v.string()),
        questions: v.array(
          v.object({
            id: v.string(),
            question: v.string(),
            options: v.array(v.string()),
            answerIndex: v.number(),
            imageUrl: v.optional(v.string()),
          })
        ),
      })
    )),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    const existing = await ctx.db
      .query("quizzes")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .first();

    const quizData = {
      questions: args.questions,
      timeLimit: args.timeLimit,
      isComprehensive: args.isComprehensive,
      passage: args.passage,
      sections: args.sections,
    };

    if (existing) {
      await ctx.db.patch(existing._id, quizData);
    } else {
      await ctx.db.insert("quizzes", { dayId: args.dayId, ...quizData });
    }
  },
});

/**
 * Returns aggregated progress stats for the current user:
 *   totalDays, completedDays, submittedDays, approvedDays.
 * Used to drive the real progress bars on the dashboard.
 */
export const getMyProgress = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return null;

    const allDays = await ctx.db.query("days").collect();
    const mySubmissions = await ctx.db
      .query("submissions")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .collect();

    const myProgress = await ctx.db
      .query("userProgress")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .collect();

    const user = await ctx.db.get(userId);
    let activeDays = allDays.filter((d) => !d.deleted);

    if (user && (!user.role || user.role === "student")) {
      const effectiveDepartment = user.viewingDepartment || user.department;
      activeDays = activeDays.filter((day) => {
        const depMatch = !day.targetDepartments || day.targetDepartments.length === 0 ||
          (effectiveDepartment && day.targetDepartments.includes(effectiveDepartment));
        const yearMatch = !day.targetYears || day.targetYears.length === 0 ||
          (user.year && day.targetYears.includes(user.year));
        return depMatch && yearMatch && codingLevelMatches(day, user.codingDifficulty);
      });
    }

    const allWeeks = await ctx.db.query("weeks").collect();
    const sortedWeeks = allWeeks.sort((a, b) => a.order - b.order);

    const now = Date.now();
    let nextDayId = null;

    const unlockedDays: any[] = [];
    for (const week of sortedWeeks) {
      if (week.unlockAt && now < week.unlockAt) continue;
      const weekDays = activeDays.filter(d => d.weekId === week._id);
      for (const day of weekDays) {
        if (day.unlockAt && now < day.unlockAt) continue;
        unlockedDays.push(day);
      }
    }

    const totalDays = unlockedDays.length;

    // Filter out submissions for deleted/locked days, or days that no longer have tasks
    const unlockedDayIds = new Set(unlockedDays.map(d => d._id.toString()));
    const unlockedTaskDayIds = new Set(unlockedDays.filter(d => !!d.taskDescription).map(d => d._id.toString()));

    const validSubmissions = mySubmissions.filter(s => unlockedTaskDayIds.has(s.dayId.toString()));
    const validProgress = myProgress.filter(p => unlockedDayIds.has(p.dayId.toString()));

    // Use Sets to deduplicate multiple submissions for the same day (e.g. from admins testing)
    const submittedDayIds = new Set(validSubmissions.map(s => s.dayId.toString()));
    const approvedDayIds = new Set(validSubmissions.filter(s => s.status === "Approved").map(s => s.dayId.toString()));
    const quizCompletedDayIds = new Set(validProgress.filter(p => p.quizCompleted).map(p => p.dayId.toString()));

    const submittedDays = submittedDayIds.size;
    const approvedDays = approvedDayIds.size;
    const quizCompleted = quizCompletedDayIds.size;

    for (const week of sortedWeeks) {
      if (week.unlockAt && now < week.unlockAt) continue;
      const weekDays = activeDays
        .filter(d => d.weekId === week._id)
        .sort((a, b) => (a.order || 0) - (b.order || 0));

      for (const day of weekDays) {
        if (day.unlockAt && now < day.unlockAt) continue;

        const hasTask = !!day.taskDescription;
        const sub = mySubmissions.find(s => s.dayId === day._id);
        const taskCompleted = hasTask ? !!sub : (!!sub || (myProgress.find(p => p.dayId === day._id)?.quizCompleted || false));

        if (!taskCompleted) {
          nextDayId = day._id;
          break;
        }
      }
      if (nextDayId) break;
    }

    let activePendingTasksCount = 0;
    for (const day of unlockedDays) {
      if (isDaySubmissionLocked(day, now)) continue; // Locked, so not "active pending"

      if (day.taskDescription) {
        const sub = mySubmissions.find(s => s.dayId === day._id);
        if (!sub || sub.status === "Needs Revision") {
          activePendingTasksCount++;
        }
      }
    }

    const totalTasks = unlockedDays.filter(d => !!d.taskDescription).length;
    const allQuizzes = await ctx.db.query("quizzes").collect();
    const totalQuizzes = allQuizzes.filter(q => unlockedDays.some(d => d._id === q.dayId) && ((q.questions && q.questions.length > 0) || (q.sections && q.sections.length > 0))).length;

    return {
      totalDays,
      totalTasks,
      totalQuizzes,
      submittedDays,
      approvedDays,
      quizCompleted,
      nextDayId,
      activePendingTasks: activePendingTasksCount
    };
  },
});

export const saveQuizResult = mutation({
  args: {
    dayId: v.id("days"),
    score: v.number(),
    total: v.number(),
    feedbackResponse: v.optional(v.string()),
    quizAnswers: v.optional(
      v.array(
        v.object({
          question: v.string(),
          selectedIndex: v.union(v.number(), v.null()),
          correctIndex: v.number(),
          isCorrect: v.boolean(),
          options: v.array(v.string()),
        })
      )
    ),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("UNAUTHORIZED");

    const existing = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();

    const day = await ctx.db.get(args.dayId);
    if (!day) throw new Error("DAY_NOT_FOUND");

    const currentUser = await ctx.db.get(userId);
    // A day targeting other departments/years is practice only: no points and
    // no attendance. Marking attendance while skipping the award (as this did)
    // left the student with attendance recorded but nothing earned.
    // Browsing = the day isn't meant for this student's own department, year
    // or coding level.
    const isBrowsing = !dayCountsForStudent(day, currentUser);

    const shouldMarkAttendance = day.attendanceEnabled === true && !isBrowsing && (!existing || !existing.attendanceMarked);
    const attendancePts = shouldMarkAttendance ? attendancePointsForDay(day) : 0;

    // Only award quiz points the FIRST time they complete the quiz; attendance
    // is guarded separately by its own flag above.
    if (currentUser && !isBrowsing) {
      const quizPointsEarned = (!existing || !existing.quizCompleted)
        ? quizPointsForDay(day, args.score, args.total)
        : 0;

      const pointsToAdd = quizPointsEarned + attendancePts;
      if (pointsToAdd !== 0) {
        await ctx.db.patch(userId, { totalPoints: (currentUser.totalPoints || 0) + pointsToAdd });
      }
    }

    if (existing) {
      await ctx.db.patch(existing._id, {
        quizCompleted: true,
        quizScore: args.score,
        quizTotal: args.total,
        ...(shouldMarkAttendance ? { attendanceMarked: true } : {}),
        ...(args.feedbackResponse !== undefined ? { feedbackResponse: args.feedbackResponse } : {}),
      });
      if (args.quizAnswers !== undefined) {
        let attempt = await ctx.db.query("quizAttempts").withIndex("by_progressId", q => q.eq("progressId", existing._id)).first();
        if (attempt) {
          await ctx.db.patch(attempt._id, { quizAnswers: args.quizAnswers });
        } else {
          await ctx.db.insert("quizAttempts", { progressId: existing._id, userId, dayId: args.dayId, quizAnswers: args.quizAnswers });
        }
      }
    } else {
      const newId = await ctx.db.insert("userProgress", {
        userId,
        dayId: args.dayId,
        videoCompleted: false,
        quizCompleted: true,
        submissionCompleted: false,
        overallCompleted: false,
        quizScore: args.score,
        quizTotal: args.total,
        videoWatchPercent: 0,
        ...(shouldMarkAttendance ? { attendanceMarked: true } : {}),
        ...(args.feedbackResponse !== undefined ? { feedbackResponse: args.feedbackResponse } : {}),
      });
      if (args.quizAnswers !== undefined) {
        await ctx.db.insert("quizAttempts", { progressId: newId, userId, dayId: args.dayId, quizAnswers: args.quizAnswers });
      }
    }
  },
});

export const startOrResumeQuiz = mutation({
  args: { dayId: v.id("days"), sectionIndex: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("UNAUTHORIZED");

    const day = await ctx.db.get(args.dayId);
    if (!day) throw new Error("Day not found");

    // Admin/Volunteer check
    const user = await ctx.db.get(userId);
    const isStaff = user?.role === "admin" || user?.role === "volunteer";

    // Enforce lock deadline for students
    if (!isStaff && isDaySubmissionLocked(day, Date.now())) {
      throw new Error("Quiz is locked. The submission deadline has passed.");
    }

    // Validate the requested section actually has questions before creating
    // any state for it — otherwise a student could start (and the frontend
    // would render blank for) a section an admin added but never populated
    // with questions. The frontend already filters these out of the day
    // view, but this guards the mutation itself against any other path
    // reaching it (a stale link, a race with an admin edit, etc).
    const quiz = await ctx.db
      .query("quizzes")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .first();
    if (quiz) {
      const targetQuestions = quiz.sections && args.sectionIndex !== undefined
        ? quiz.sections[args.sectionIndex]?.questions
        : quiz.questions;
      if (!targetQuestions || targetQuestions.length === 0) {
        throw new Error("QUIZ_SECTION_EMPTY");
      }
    }

    let existing = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();

    if (existing && existing.completedSections && args.sectionIndex !== undefined) {
      if (existing.completedSections.includes(args.sectionIndex)) {
        throw new Error("Section already completed");
      }
    }

    if (!existing) {
      const newId = await ctx.db.insert("userProgress", {
        userId,
        dayId: args.dayId,
        videoCompleted: false,
        quizCompleted: false,
        submissionCompleted: false,
        overallCompleted: false,
        videoWatchPercent: 0,
        quizState: {
          activeSectionIndex: args.sectionIndex,
          currentIndex: 0,
          score: 0,
          selections: [],
          currentQuestionStartTime: Date.now(),
        },
        completedSections: [],
      });
      existing = await ctx.db.get(newId);
    } else if (!existing.quizState) {
      await ctx.db.patch(existing._id, {
        quizState: {
          activeSectionIndex: args.sectionIndex,
          currentIndex: 0,
          score: 0,
          selections: [],
          currentQuestionStartTime: Date.now(),
        }
      });
      existing = await ctx.db.get(existing._id);
    } else if (existing.quizState.activeSectionIndex !== args.sectionIndex) {
      // Re-initialize state if they are starting a different section
      await ctx.db.patch(existing._id, {
        quizState: {
          activeSectionIndex: args.sectionIndex,
          currentIndex: 0,
          score: 0,
          selections: [],
          currentQuestionStartTime: Date.now(),
        }
      });
      existing = await ctx.db.get(existing._id);
    }

    if (!existing || !existing.quizState) return null;
    return {
      ...existing.quizState,
      serverNow: Date.now()
    };
  }
});

export const submitQuizAnswer = mutation({
  args: {
    dayId: v.id("days"),
    selectedIndex: v.union(v.number(), v.null()),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("UNAUTHORIZED");

    const existing = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();

    if (!existing || !existing.quizState || existing.quizCompleted) return null;

    const quiz = await ctx.db
      .query("quizzes")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .first();

    if (!quiz) return null;

    const day = await ctx.db.get(args.dayId);
    const user = await ctx.db.get(userId);
    const isStaff = user?.role === "admin" || user?.role === "volunteer";

    // Enforce lock deadline for students
    if (!isStaff && isDaySubmissionLocked(day, Date.now())) {
      throw new Error("Quiz is locked. The submission deadline has passed.");
    }

    const state = existing.quizState;
    const activeSectionIndex = state.activeSectionIndex ?? 0;
    const isMultiSection = !!quiz.sections && quiz.sections.length > 0;
    const questionsList = isMultiSection
      ? quiz.sections![activeSectionIndex]?.questions
      : quiz.questions;

    if (!questionsList) return null;

    const currentQ = questionsList[state.currentIndex];
    if (!currentQ) return null;

    const timeElapsed = Date.now() - state.currentQuestionStartTime;
    // Buffer of 5s to account for network latency
    const sectionTimeLimit = isMultiSection ? quiz.sections![activeSectionIndex]?.timeLimit : undefined;
    const effectiveTimeLimit = sectionTimeLimit ?? quiz.timeLimit;
    const timeLimitMs = effectiveTimeLimit ? effectiveTimeLimit * 1000 : Infinity;

    let isCorrect = false;
    // If timeLimit is strict, timeout submissions automatically fail
    if (timeLimitMs === Infinity || timeElapsed <= timeLimitMs + 5000) {
      if (args.selectedIndex === currentQ.answerIndex) {
        isCorrect = true;
      }
    }

    const newScore = state.score + (isCorrect ? 1 : 0);
    const newSelection = {
      question: currentQ.question,
      options: currentQ.options,
      selectedIndex: args.selectedIndex,
      correctIndex: currentQ.answerIndex,
      isCorrect
    };

    const newSelections = [...state.selections, newSelection];
    const isLast = state.currentIndex === questionsList.length - 1;

    if (isLast) {
      let isFullyCompleted = true;
      let newlyCompletedSections: number[] = existing.completedSections || [];

      if (isMultiSection) {
        if (!newlyCompletedSections.includes(activeSectionIndex)) {
          newlyCompletedSections.push(activeSectionIndex);
        }
        isFullyCompleted = newlyCompletedSections.length === quiz.sections!.length;
      } else {
        if (!newlyCompletedSections.includes(activeSectionIndex)) {
          newlyCompletedSections.push(activeSectionIndex);
        }
        isFullyCompleted = true;
      }

      const newQuizScore = (existing.quizScore || 0) + newScore;

      // A day restricted to other departments/years is "browsing" — the
      // student may take it for practice but earns nothing from it, and it
      // must NOT mark attendance either. Marking attendance while skipping
      // the award left students with attendance recorded but zero points,
      // and permanently suppressed the award on any later legitimate attempt
      // (attendanceToAdd is only non-zero the first time).
      const isBrowsing = !dayCountsForStudent(day, user);

      // Auto-mark attendance if the day has attendance enabled and ANY one quiz is done
      const shouldMarkAttendance = day?.attendanceEnabled === true && !isBrowsing;
      const attendanceToAdd = (shouldMarkAttendance && !existing.attendanceMarked)
        ? attendancePointsForDay(day)
        : 0;

      // Award points logic ONLY when fully completed and not already completed
      if (isFullyCompleted && user && !isBrowsing) {
        const quizTotalQuestions = (existing.quizTotal || 0) + questionsList.length;
        // Quiz points are only awarded once — on the transition into the
        // completed state. Attendance is tracked by its own flag, so it can
        // still be granted here even if the quiz itself was already scored.
        const quizPointsEarned = existing.quizCompleted
          ? 0
          : quizPointsForDay(day, newQuizScore, quizTotalQuestions);

        const pointsToAdd = quizPointsEarned + attendanceToAdd;
        if (pointsToAdd !== 0) {
          await ctx.db.patch(userId, { totalPoints: (user.totalPoints || 0) + pointsToAdd });
        }
      }

      await ctx.db.patch(existing._id, {
        quizCompleted: isFullyCompleted,
        quizScore: newQuizScore,
        quizTotal: (existing.quizTotal || 0) + questionsList.length,
        quizState: undefined, // Clear state
        completedSections: newlyCompletedSections,
        ...(shouldMarkAttendance ? { attendanceMarked: true } : {})
      });

      let attempt = await ctx.db.query("quizAttempts").withIndex("by_progressId", q => q.eq("progressId", existing._id)).first();
      const updatedAnswers = attempt?.quizAnswers ? [...attempt.quizAnswers, ...newSelections] : newSelections;
      if (attempt) {
        await ctx.db.patch(attempt._id, { quizAnswers: updatedAnswers });
      } else {
        await ctx.db.insert("quizAttempts", { progressId: existing._id, userId, dayId: args.dayId, quizAnswers: updatedAnswers });
      }

      return { finished: true, score: newScore, selections: newSelections, isFullyCompleted };
    } else {
      const newState = {
        activeSectionIndex: activeSectionIndex,
        currentIndex: state.currentIndex + 1,
        score: newScore,
        selections: newSelections,
        currentQuestionStartTime: Date.now(),
      };
      await ctx.db.patch(existing._id, { quizState: newState });
      return { finished: false, state: { ...newState, serverNow: Date.now() } };
    }
  }
});

export const getDayProgress = query({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return null;
    const progress = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();

    if (!progress) return null;

    let quizAnswers = progress.quizAnswers;
    const attempt = await ctx.db.query("quizAttempts").withIndex("by_progressId", q => q.eq("progressId", progress._id)).first();
    if (attempt && attempt.quizAnswers) {
      quizAnswers = attempt.quizAnswers;
    }

    return {
      ...progress,
      quizAnswers,
    };
  }
});

export const listFeedbackResponses = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin" && user?.role !== "volunteer") return [];

    // Get all progress records that have a feedback response
    const allProgress = await ctx.db.query("userProgress").collect();
    const withFeedback = allProgress.filter(p => p.feedbackResponse && p.feedbackResponse.trim());

    // Resolve user, day, week for each
    return Promise.all(withFeedback.map(async (p) => {
      const student = await ctx.db.get(p.userId);
      const day = await ctx.db.get(p.dayId);
      const week = day ? await ctx.db.get(day.weekId) : null;
      return {
        _id: p._id,
        studentName: student?.name || student?.email || "Unknown Student",
        dayTitle: day?.title || "Unknown Day",
        dayId: p.dayId,
        weekTitle: week?.title || "Unknown Week",
        weekOrder: week?.order ?? 999,
        dayOrder: day?.order ?? 999,
        feedbackResponse: p.feedbackResponse,
        quizScore: p.quizScore,
        quizTotal: p.quizTotal,
        studentRating: p.studentRating,
        starRatingEnabled: day?.starRatingEnabled,
        attendanceMarked: p.attendanceMarked,
      };
    }));
  },
});

export const submitDayFeedback = mutation({
  args: {
    dayId: v.id("days"),
    feedbackResponse: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("UNAUTHORIZED");

    const day = await ctx.db.get(args.dayId);
    if (!day) throw new Error("DAY_NOT_FOUND");
    if (!day.attendanceEnabled) throw new Error("ATTENDANCE_NOT_ENABLED");

    const existing = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();

    if (!existing?.attendanceMarked) {
      const user = await ctx.db.get(userId);
      const attendanceValue = attendancePointsForDay(day);
      if (user && attendanceValue > 0 && dayCountsForStudent(day, user)) {
        await ctx.db.patch(user._id, { totalPoints: (user.totalPoints || 0) + attendanceValue });
      }
    }

    if (existing) {
      await ctx.db.patch(existing._id, {
        feedbackResponse: args.feedbackResponse,
        attendanceMarked: true,
      });
    } else {
      await ctx.db.insert("userProgress", {
        userId,
        dayId: args.dayId,
        videoCompleted: false,
        quizCompleted: false,
        submissionCompleted: false,
        overallCompleted: false,
        videoWatchPercent: 0,
        feedbackResponse: args.feedbackResponse,
        attendanceMarked: true,
      });
    }
  },
});

export const markAttendance = mutation({
  args: {
    userId: v.id("users"),
    dayId: v.id("days"),
    marked: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actingUserId = await auth.getUserId(ctx);
    if (!actingUserId) throw new Error("UNAUTHORIZED");
    const actingUser = await ctx.db.get(actingUserId);
    if (actingUser?.role !== "admin" && actingUser?.role !== "volunteer") {
      throw new Error("REQUIRES_STAFF_ROLE");
    }

    // Volunteers can only mark attendance for their assigned students
    if (actingUser.role === "volunteer") {
      const student = await ctx.db.get(args.userId);
      if (student?.assignedVolunteerId !== actingUserId) {
        throw new Error("NOT_YOUR_STUDENT");
      }
    }

    const existing = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", args.userId).eq("dayId", args.dayId))
      .first();

    const wasMarked = existing ? existing.attendanceMarked : false;
    const attendanceDay = await ctx.db.get(args.dayId);
    // Award/deduct the day's configured attendance value via the shared helper,
    // not a local copy of the rule. The inline version here ignored
    // attendanceEnabled and so paid 5 points on days that have attendance
    // switched off — points no read path ever credits, which is why stored
    // totals drifted above what the leaderboard recomputes.
    const attendanceValue = attendancePointsForDay(attendanceDay);

    if (args.marked && !wasMarked) {
      const user = await ctx.db.get(args.userId);
        if (user && attendanceValue > 0 && dayCountsForStudent(attendanceDay, user)) {
          await ctx.db.patch(user._id, { totalPoints: (user.totalPoints || 0) + attendanceValue });
        }
      } else if (!args.marked && wasMarked) {
        const user = await ctx.db.get(args.userId);
          if (user && attendanceValue > 0 && dayCountsForStudent(attendanceDay, user)) {
            await ctx.db.patch(user._id, { totalPoints: Math.max(0, (user.totalPoints || 0) - attendanceValue) });
          }
        }

        if (existing) {
          await ctx.db.patch(existing._id, { attendanceMarked: args.marked });
        } else {
          await ctx.db.insert("userProgress", {
            userId: args.userId,
            dayId: args.dayId,
            videoCompleted: false,
            quizCompleted: false,
            submissionCompleted: false,
            overallCompleted: false,
            videoWatchPercent: 0,
            attendanceMarked: args.marked,
          });
        }
      },
    });

export const markBulkAttendance = mutation({
  args: {
    dayId: v.id("days"),
    userIds: v.array(v.id("users")),
  },
  handler: async (ctx, args) => {
    const actingUserId = await auth.getUserId(ctx);
    if (!actingUserId) throw new Error("UNAUTHORIZED");
    const actingUser = await ctx.db.get(actingUserId);
    if (actingUser?.role !== "admin" && actingUser?.role !== "volunteer") {
      throw new Error("REQUIRES_STAFF_ROLE");
    }

    const bulkDay = await ctx.db.get(args.dayId);
    // Same shared rule as markAttendance — see the note there on why the
    // inline copy over-awarded on attendance-disabled days.
    const bulkAttendanceValue = attendancePointsForDay(bulkDay);

    for (const uid of args.userIds) {
      // Volunteers can only mark attendance for their assigned students
      if (actingUser.role === "volunteer") {
        const student = await ctx.db.get(uid);
        if (student?.assignedVolunteerId !== actingUserId) {
          continue; // Skip non-assigned students
        }
      }

      const existing = await ctx.db
        .query("userProgress")
        .withIndex("by_userId_dayId", (q) => q.eq("userId", uid).eq("dayId", args.dayId))
        .first();

      const wasMarked = existing ? existing.attendanceMarked : false;

      if (!wasMarked) {
        const user = await ctx.db.get(uid);
          if (user && bulkAttendanceValue > 0 && dayCountsForStudent(bulkDay, user)) {
            await ctx.db.patch(user._id, { totalPoints: (user.totalPoints || 0) + bulkAttendanceValue });
          }
        }

        if (existing) {
          await ctx.db.patch(existing._id, { attendanceMarked: true });
        } else {
          await ctx.db.insert("userProgress", {
            userId: uid,
            dayId: args.dayId,
            videoCompleted: false,
            quizCompleted: false,
            submissionCompleted: false,
            overallCompleted: false,
            videoWatchPercent: 0,
            attendanceMarked: true,
          });
        }
      }
    },
  });

export const getAttendanceForDay = query({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    const actingUserId = await auth.getUserId(ctx);
    if (!actingUserId) return [];
    const actingUser = await ctx.db.get(actingUserId);
    if (actingUser?.role !== "admin" && actingUser?.role !== "volunteer") return [];

    let students;
    if (actingUser.role === "volunteer") {
      students = await ctx.db.query("users")
        .withIndex("by_assignedVolunteerId", (q) => q.eq("assignedVolunteerId", actingUserId))
        .collect();
    } else {
      const allUsers = await ctx.db.query("users").collect();
      students = allUsers.filter(u => u.role === "student" || !u.role);
    }

    const progressRecords = await ctx.db.query("userProgress")
      .withIndex("by_dayId", (q) => q.eq("dayId", args.dayId))
      .collect();
    const progressMap = new Map(progressRecords.map(p => [p.userId.toString(), p]));

    return students.map(s => {
      const progress = progressMap.get(s._id.toString());
      return {
        userId: s._id,
        name: s.name || s.email || "Unknown",
        email: s.email || "",
        participantId: s.participantId || "",
        attendanceMarked: progress?.attendanceMarked || false,
        feedbackResponse: progress?.feedbackResponse || "",
      };
    });
  },
});

export const reorderDays = mutation({
  args: {
    updates: v.array(v.object({ dayId: v.id("days"), order: v.number() })),
  },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);
    for (const update of args.updates) {
      await ctx.db.patch(update.dayId, { order: update.order });
    }
  },
});

export const listQuizSubmissions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin" && user?.role !== "volunteer") return [];

    const withQuiz = await ctx.db.query("userProgress")
      .withIndex("by_quizCompleted", (q) => q.eq("quizCompleted", true))
      .collect();

    const allUsers = await ctx.db.query("users").collect();
    const userMap = new Map(allUsers.map(u => [u._id, u]));

    const allDays = await ctx.db.query("days").collect();
    const dayMap = new Map(allDays.map(d => [d._id, d]));

    const allWeeks = await ctx.db.query("weeks").collect();
    const weekMap = new Map(allWeeks.map(w => [w._id, w]));

    const results = withQuiz.map((p) => {
      const student = userMap.get(p.userId);

      // If the user is a volunteer, only show their assigned students
      if (user.role === "volunteer" && student?.assignedVolunteerId !== userId) {
        return null;
      }

      const day = dayMap.get(p.dayId);
      const week = day ? weekMap.get(day.weekId) : null;
      return {
        _id: p._id,
        studentId: p.userId,
        studentName: student?.name || student?.email || "Unknown Student",
        studentEmail: student?.email,
        studentDepartment: student?.department || "—",
        studentYear: student?.year || "—",
        dayTitle: day?.title || "Unknown Day",
        dayId: p.dayId,
        weekTitle: week?.title || "Unknown Week",
        weekOrder: week?.order ?? 999,
        dayOrder: day?.order ?? 999,
        quizScore: p.quizScore,
        quizTotal: p.quizTotal,
      };
    });

    return results.filter(Boolean);
  },
});

export const resetAllQuizAttempts = mutation({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    await checkAdmin(ctx);

    const allProgress = await ctx.db.query("userProgress").collect();
    const completions = allProgress.filter(p =>
      p.dayId === args.dayId &&
      (p.quizCompleted || (p.completedSections && p.completedSections.length > 0) || p.quizState)
    );

    const day = await ctx.db.get(args.dayId);
    if (!day) return;

    // Attendance on a quiz-only day is auto-granted by completing the quiz,
    // so resetting the attempt must also revoke it. Leaving attendanceMarked
    // set stranded "dead points": the student kept the attendance award for an
    // attempt that no longer exists, and because the award is guarded by that
    // same flag, re-taking the quiz never re-granted it either.
    const revokesAttendance = day.attendanceEnabled === true && !day.taskDescription;
    const attendanceValue = attendancePointsForDay(day);

    for (const p of completions) {
      const user = await ctx.db.get(p.userId);

      let pointsToRemove = 0;
      if (p.quizScore && p.quizScore > 0) {
        pointsToRemove += quizPointsForDay(day, p.quizScore, p.quizTotal || 0);
      }
      if (revokesAttendance && p.attendanceMarked) {
        pointsToRemove += attendanceValue;
      }

      if (user && pointsToRemove > 0) {
        await ctx.db.patch(user._id, { totalPoints: Math.max(0, (user.totalPoints || 0) - pointsToRemove) });
      }

      await ctx.db.patch(p._id, {
        quizCompleted: false,
        quizScore: undefined,
        quizTotal: undefined,
        quizAnswers: undefined,
        quizState: undefined,
        completedSections: [],
        ...(revokesAttendance ? { attendanceMarked: false } : {}),
      });
      const attempt = await ctx.db.query("quizAttempts").withIndex("by_progressId", q => q.eq("progressId", p._id)).first();
      if (attempt) {
        await ctx.db.delete(attempt._id);
      }
    }
  }
});

export const resetSingleQuizAttempt = mutation({
  args: { progressId: v.id("userProgress") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const actingUser = await ctx.db.get(userId);
    if (actingUser?.role !== "admin" && actingUser?.role !== "volunteer") {
      throw new Error("Requires staff role");
    }

    const progress = await ctx.db.get(args.progressId);
    if (!progress) return;
    const hasAttemptData = progress.quizCompleted || progress.quizState || (progress.completedSections && progress.completedSections.length > 0);
    if (!hasAttemptData) return;

    const student = await ctx.db.get(progress.userId);
    if (actingUser.role === "volunteer" && student?.assignedVolunteerId !== userId) {
      throw new Error("You can only reset quizzes for your assigned students");
    }

    const day = await ctx.db.get(progress.dayId);

    // Attendance on a quiz-only day is auto-granted by completing the quiz, so
    // resetting the attempt must revoke it too. Leaving attendanceMarked set
    // stranded "dead points": the student kept the attendance award for an
    // attempt that no longer exists, and since the award is guarded by that
    // same flag, re-taking the quiz never re-granted it either.
    const revokesAttendance = day?.attendanceEnabled === true && !day?.taskDescription;
    const attendanceValue = attendancePointsForDay(day);

    if (day) {
      const user = await ctx.db.get(progress.userId);

      let pointsToRemove = 0;
      if (progress.quizScore && progress.quizScore > 0) {
        pointsToRemove += quizPointsForDay(day, progress.quizScore, progress.quizTotal || 0);
      }
      if (revokesAttendance && progress.attendanceMarked) {
        pointsToRemove += attendanceValue;
      }

      if (user && pointsToRemove > 0) {
        await ctx.db.patch(user._id, { totalPoints: Math.max(0, (user.totalPoints || 0) - pointsToRemove) });
      }
    }

    // Reset ALL progress records for this user & day in case of duplicates (race condition)
    const duplicates = await ctx.db.query("userProgress")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", progress.userId).eq("dayId", progress.dayId))
      .collect();

    for (const dup of duplicates) {
      await ctx.db.patch(dup._id, {
        quizCompleted: false,
        quizScore: undefined,
        quizTotal: undefined,
        quizAnswers: undefined,
        quizState: undefined,
        completedSections: [],
        ...(revokesAttendance ? { attendanceMarked: false } : {}),
      });

      const attempt = await ctx.db.query("quizAttempts").withIndex("by_progressId", q => q.eq("progressId", dup._id)).first();
      if (attempt) {
        await ctx.db.delete(attempt._id);
      }
    }
  }
});

export const getQuizAttemptDetails = query({
  args: { progressId: v.id("userProgress") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId as Id<"users">);
    if (user?.role !== "admin" && user?.role !== "volunteer") return [];

    const progress = await ctx.db.get(args.progressId);
    if (!progress) return [];

    const attempt = await ctx.db.query("quizAttempts").withIndex("by_progressId", q => q.eq("progressId", args.progressId)).first();

    return attempt?.quizAnswers || progress.quizAnswers || [];
  }
});
