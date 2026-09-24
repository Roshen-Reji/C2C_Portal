import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";
import { attendancePointsForDay } from "./points";

/**
 * Purpose: Middleware to enforce admin or volunteer roles for grading paths.
 * 
 * @param {any} ctx - Convex context with auth 
 * @returns {Promise<string>} - The authenticated user's ID
 * 
 * Errors:
 *  - UNAUTHORIZED
 *  - REQUIRES_REVIEWER_ROLE
 */
async function checkReviewer(ctx: any) {
  const userId = await auth.getUserId(ctx);
  if (!userId) throw new Error("UNAUTHORIZED");
  const user = await ctx.db.get(userId);
  if (user?.role !== "admin" && user?.role !== "volunteer") {
    throw new Error("REQUIRES_REVIEWER_ROLE");
  }
  return userId;
}

/**
 * Purpose: Retrieve all student submissions with resolved user and day titles.
 * 
 * @returns {Promise<Array>} - List of submissions with metadata
 * 
 * Errors:
 *  - UNAUTHORIZED
 *  - REQUIRES_REVIEWER_ROLE
 */
export const listSubmissions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin" && user?.role !== "volunteer") return [];
    
    let submissions = [];
    const userMap = new Map();

    if (user?.role === "volunteer") {
      const assignedStudents = await ctx.db.query("users")
        .withIndex("by_assignedVolunteerId", q => q.eq("assignedVolunteerId", userId))
        .collect();
      
      for (const s of assignedStudents) {
        userMap.set(s._id, s);
        const studentSubs = await ctx.db.query("submissions")
          .withIndex("by_userId", q => q.eq("userId", s._id))
          .collect();
        submissions.push(...studentSubs);
      }
    } else {
      submissions = await ctx.db.query("submissions").collect();
      const allUsers = await ctx.db.query("users").collect();
      for (const u of allUsers) {
        userMap.set(u._id, u);
      }
    }

    const allDays = await ctx.db.query("days").collect();
    const dayMap = new Map(allDays.map(d => [d._id, d]));

    const allWeeks = await ctx.db.query("weeks").collect();
    const weekMap = new Map(allWeeks.map(w => [w._id, w]));

    // We need to resolve users and days for the UI
    const resolved = submissions.map((sub) => {
      const student = userMap.get(sub.userId);
      const day = dayMap.get(sub.dayId);
      const week = day ? weekMap.get(day.weekId) : null;
      const maxPoints = sub.isLate ? (day?.taskPointsLate || 0) : (day?.taskPointsOnTime || 0);
      return Object.assign({}, sub, {
        userName: student?.name || student?.email || "Unknown User",
        studentDepartment: student?.department || "—",
        studentYear: student?.year || "—",
        assignedVolunteerId: student?.assignedVolunteerId,
        dayTitle: day?.title || "Unknown Day",
        weekTitle: week?.title || "Unknown Week",
        weekOrder: week?.order ?? 999,
        dayOrder: day?.order ?? 999,
        maxPoints,
        hasTask: !!(day?.taskDescription)
      });
    });

    // Only show submissions that actually have a link to review
    // (This hides "Node Completion" auto-submissions from the review queue)
    return resolved.filter(sub => sub.link && sub.link.trim() !== "");
  },
});

/**
 * Purpose: Update the grading status of a submission (e.g. Approved, Needs Revision).
 *          If marking as Approved, grant the appropriate points.
 * 
 * @param {Object} args - { submissionId: Id<"submissions">, status: string }
 * 
 * Errors:
 *  - UNAUTHORIZED
 *  - REQUIRES_REVIEWER_ROLE
 *  - SUBMISSION_NOT_FOUND
 *  - DAY_NOT_FOUND
 */
export const updateStatus = mutation({
  args: { 
    submissionId: v.id("submissions"), 
    status: v.string(),
    awardedScore: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const userId = await checkReviewer(ctx);
    
    const submission = await ctx.db.get(args.submissionId);
    if (!submission) throw new Error("SUBMISSION_NOT_FOUND");
    
    const day = await ctx.db.get(submission.dayId);
    if (!day) throw new Error("DAY_NOT_FOUND");
    
    const user = await ctx.db.get(submission.userId);
    
    let pointsDelta = 0;

    if (args.status === "Approved") {
      const maxPoints = submission.isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0);
      const newScore = args.awardedScore !== undefined ? Math.max(0, args.awardedScore) : maxPoints;
      
      if (submission.pointsAwarded) {
        // Already approved, updating points
        const oldScore = submission.awardedScore !== undefined ? submission.awardedScore : (submission.isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0));
        pointsDelta = newScore - oldScore;
      } else {
        // Newly approved
        pointsDelta = newScore;
      }
      
      if (user && pointsDelta !== 0) {
        await ctx.db.patch(user._id, { totalPoints: (user.totalPoints || 0) + pointsDelta });
      }
      
      return await ctx.db.patch(args.submissionId, { 
        status: args.status, 
        pointsAwarded: true,
        awardedScore: newScore,
        reviewedBy: userId,
        reviewedAt: Date.now(),
      });
    } else {
      // If it WAS previously approved, claw back the points
      if (submission.pointsAwarded && user) {
        const oldScore = submission.awardedScore !== undefined ? submission.awardedScore : (submission.isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0));
        await ctx.db.patch(user._id, { totalPoints: (user.totalPoints || 0) - oldScore });
      }

      return await ctx.db.patch(args.submissionId, { 
        status: args.status,
        pointsAwarded: false,
        awardedScore: undefined,
        reviewedBy: userId,
        reviewedAt: Date.now(),
      });
    }
  },
});

/**
 * Purpose: Upsert a student's task submission, tagging it as late if past the proper deadline,
 *          and strictly blocking if past the absolute lock deadline.
 * 
 * @param {Object} args - { dayId: Id<"days">, link: string }
 * 
 * Errors:
 *  - UNAUTHORIZED
 *  - DAY_NOT_FOUND
 *  - SUBMISSIONS_PERMANENTLY_LOCKED
 * 
 * Side Effects:
 *  - Inserts or patches a row in the submissions table
 */
export const submitTask = mutation({
  args: { dayId: v.id("days"), link: v.optional(v.string()), feedbackResponse: v.optional(v.string()), studentRating: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("UNAUTHORIZED");
    
    // Fetch day to check deadlines
    const day = await ctx.db.get(args.dayId);
    if (!day) throw new Error("DAY_NOT_FOUND");

    const now = Date.now();

    // "Late Submission" is enabled for a day if and only if a lateDeadlineAt window is configured.
    // If it is not configured, late submissions are OFF and must be rejected outright once the
    // proper deadline has passed — no submission record, no file/link save, no points of any kind.
    const isPastDeadline = !!(day.deadlineAt && now > day.deadlineAt);

    // Enforce lock BEFORE any read/write of the submissions or userProgress tables so that a
    // rejected submission never creates or mutates a DB record.
    if (isPastDeadline) {
      if (!day.lateDeadlineAt) {
        // Late submission is disabled for this day: hard reject, no DB writes at all.
        throw new Error("SUBMISSION_DEADLINE_PASSED");
      } else if (now > day.lateDeadlineAt) {
        // Late submission is enabled but even the late window has closed.
        throw new Error("SUBMISSIONS_PERMANENTLY_LOCKED");
      }
    }

    // Determine if late (past proper submission deadline). At this point we know we are either
    // before the deadline, or within a properly configured (and still open) late window.
    const isLate = isPastDeadline;
    const hasTask = !!day.taskDescription;
    
    const currentUser = await ctx.db.get(userId);
    const isBrowsingDept = day.targetDepartments && day.targetDepartments.length > 0 && currentUser?.department && !day.targetDepartments.includes(currentUser.department);
    const isBrowsingYear = day.targetYears && day.targetYears.length > 0 && currentUser?.year && !day.targetYears.includes(currentUser.year);
    const isBrowsing = isBrowsingDept || isBrowsingYear;
    
    // Auto-approve if there is no task required
    const initialStatus = hasTask ? "Pending Review" : "Approved";
    const pointsAwarded = (!hasTask) && !isBrowsing;

    const existing = await ctx.db
      .query("submissions")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();
      
    if (existing) {
      // If we are auto-approving a re-submission or they re-submit after being locked, handled earlier.
      // We don't double award points if already awarded.
      // Preserve "On Time" status (isLate = false) if they had submitted on time originally
      const updatedIsLate = existing.isLate === false ? false : isLate;

      const shouldAwardNow = pointsAwarded && !existing.pointsAwarded;
      if (shouldAwardNow) {
        const user = await ctx.db.get(userId);
        if (user) {
          const pointsToAdd = updatedIsLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0);
          await ctx.db.patch(userId, { totalPoints: (user.totalPoints || 0) + pointsToAdd });
        }
      }
      return await ctx.db.patch(existing._id, { 
        link: args.link, 
        isLate: updatedIsLate, 
        status: initialStatus,
        pointsAwarded: existing.pointsAwarded || shouldAwardNow,
        ...(shouldAwardNow ? { awardedScore: updatedIsLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0) } : {})
      });
    }

    if (pointsAwarded) {
      const user = await ctx.db.get(userId);
      if (user) {
        const pointsToAdd = isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0);
        await ctx.db.patch(userId, { totalPoints: (user.totalPoints || 0) + pointsToAdd });
      }
    }

    const subId = await ctx.db.insert("submissions", {
      userId,
      dayId: args.dayId,
      link: args.link,
      status: initialStatus,
      isLate,
      pointsAwarded,
      submittedAt: now,
      awardedScore: pointsAwarded ? (isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0)) : undefined,
    });

    const progress = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();

    // Auto-mark attendance if the day has attendance enabled
    const shouldMarkAttendance = day.attendanceEnabled === true;

    if (progress) {
      await ctx.db.patch(progress._id, {
        submissionCompleted: true,
        ...(args.feedbackResponse !== undefined ? { feedbackResponse: args.feedbackResponse } : {}),
        ...(args.studentRating !== undefined ? { studentRating: args.studentRating } : {}),
        ...(shouldMarkAttendance ? { attendanceMarked: true } : {}),
      });
    } else {
      await ctx.db.insert("userProgress", {
        userId,
        dayId: args.dayId,
        videoCompleted: false,
        quizCompleted: false,
        submissionCompleted: true,
        overallCompleted: false,
        videoWatchPercent: 0,
        ...(args.feedbackResponse !== undefined ? { feedbackResponse: args.feedbackResponse } : {}),
        ...(args.studentRating !== undefined ? { studentRating: args.studentRating } : {}),
        ...(shouldMarkAttendance ? { attendanceMarked: true } : {}),
      });
    }

    return subId;
  },
});

export const getSubmission = query({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return null;

    return await ctx.db
      .query("submissions")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();
  },
});

export const deleteSubmission = mutation({
  args: { submissionId: v.id("submissions") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("UNAUTHORIZED");
    
    const actingUser = await ctx.db.get(userId);
    if (actingUser?.role !== "admin") {
      throw new Error("Only admins can delete submissions");
    }
    
    const submission = await ctx.db.get(args.submissionId);
    if (!submission) throw new Error("SUBMISSION_NOT_FOUND");
    
    // Deduct points if they were already awarded
    if (submission.pointsAwarded) {
      const day = await ctx.db.get(submission.dayId);
      const oldScore = submission.awardedScore !== undefined ? submission.awardedScore : (submission.isLate ? (day?.taskPointsLate || 0) : (day?.taskPointsOnTime || 0));
      const user = await ctx.db.get(submission.userId);
      if (user) {
        await ctx.db.patch(user._id, { totalPoints: Math.max(0, (user.totalPoints || 0) - oldScore) });
      }
    }
    
    // Update user progress to reflect submission is no longer completed
    const progress = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) => q.eq("userId", submission.userId).eq("dayId", submission.dayId))
      .first();
      
    if (progress) {
      await ctx.db.patch(progress._id, { submissionCompleted: false });
    }
    
    await ctx.db.delete(args.submissionId);
  }
});

export const submitDescriptiveAnswers = mutation({
  args: {
    dayId: v.id("days"),
    answers: v.array(v.object({ question: v.string(), answer: v.string() })),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("UNAUTHORIZED");
    
    const existing = await ctx.db.query("descriptiveSubmissions")
      .withIndex("by_userId_dayId", q => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();
      
    if (existing) {
      throw new Error("Already submitted descriptive answers for this day");
    }

    await ctx.db.insert("descriptiveSubmissions", {
      userId,
      dayId: args.dayId,
      answers: args.answers,
      status: "Pending Review",
      submittedAt: Date.now(),
    });
  }
});

export const getDescriptiveSubmissions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin" && user?.role !== "volunteer") return [];
    
    let submissions = [];
    const userMap = new Map();

    if (user?.role === "volunteer") {
      const assignedStudents = await ctx.db.query("users")
        .withIndex("by_assignedVolunteerId", q => q.eq("assignedVolunteerId", userId))
        .collect();
      
      for (const s of assignedStudents) {
        userMap.set(s._id, s);
        const studentSubs = await ctx.db.query("descriptiveSubmissions")
          .withIndex("by_userId", q => q.eq("userId", s._id))
          .collect();
        submissions.push(...studentSubs);
      }
    } else {
      submissions = await ctx.db.query("descriptiveSubmissions").collect();
      const allUsers = await ctx.db.query("users").collect();
      for (const u of allUsers) {
        userMap.set(u._id, u);
      }
    }

    const allDays = await ctx.db.query("days").collect();
    const dayMap = new Map(allDays.map(d => [d._id, d]));

    const allWeeks = await ctx.db.query("weeks").collect();
    const weekMap = new Map(allWeeks.map(w => [w._id, w]));

    return submissions.map(sub => {
      const student = userMap.get(sub.userId);
      const day = dayMap.get(sub.dayId);
      const week = day ? weekMap.get(day.weekId) : null;
      return {
        ...sub,
        userName: student?.name || student?.email || "Unknown",
        studentDepartment: student?.department || "—",
        studentYear: student?.year || "—",
        assignedVolunteerId: student?.assignedVolunteerId,
        dayTitle: day?.title || "Unknown Day",
        weekTitle: week?.title || "Unknown Week",
        weekOrder: week?.order ?? 999,
        dayOrder: day?.order ?? 999,
      };
    }).sort((a, b) => b.submittedAt - a.submittedAt);
  }
});

export const reviewDescriptiveSubmission = mutation({
  args: {
    submissionId: v.id("descriptiveSubmissions"),
    pointsAwarded: v.number(),
  },
  handler: async (ctx, args) => {
    const reviewerId = await checkReviewer(ctx);
    const submission = await ctx.db.get(args.submissionId);
    if (!submission) throw new Error("Not found");
    
    const clampedPoints = Math.max(0, args.pointsAwarded);
    const oldPoints = submission.pointsAwarded || 0;

    // The review score REPLACES the day's flat attendance award rather than
    // stacking on it — that is how every read path (getLeaderboard,
    // getUserPointsBreakdown, getBootcampCompletionReport, recalculatePoints)
    // has always scored this slot, via attendanceSlotPoints. This mutation
    // previously added the score on top of an attendance award the student had
    // already been paid (by completing the quiz, or by staff marking them
    // present), so the stored totalPoints came out higher than every view that
    // recomputes it. Deduct that superseded award the first time we grade.
    const day = await ctx.db.get(submission.dayId);
    const progressBefore = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) =>
        q.eq("userId", submission.userId).eq("dayId", submission.dayId)
      )
      .first();

    const supersededAttendance =
      oldPoints === 0 && progressBefore?.attendanceMarked
        ? attendancePointsForDay(day)
        : 0;

    const diff = clampedPoints - oldPoints - supersededAttendance;

    // update submission
    await ctx.db.patch(args.submissionId, {
      status: "Reviewed",
      pointsAwarded: clampedPoints,
      reviewedBy: reviewerId,
      reviewedAt: Date.now(),
    });

    if (diff !== 0) {
      const user = await ctx.db.get(submission.userId);
      if (user) {
        await ctx.db.patch(user._id, { totalPoints: Math.max(0, (user.totalPoints || 0) + diff) });
      }
    }

    // Mark attendance if >= 1 points
    if (clampedPoints >= 1) {
      const progress = await ctx.db.query("userProgress")
        .withIndex("by_userId_dayId", q => q.eq("userId", submission.userId).eq("dayId", submission.dayId))
        .first();
        
      if (progress) {
        await ctx.db.patch(progress._id, { attendanceMarked: true });
      } else {
        await ctx.db.insert("userProgress", {
          userId: submission.userId,
          dayId: submission.dayId,
          attendanceMarked: true,
          videoCompleted: false,
          quizCompleted: false,
          submissionCompleted: false,
          overallCompleted: false,
          videoWatchPercent: 0,
        });
      }
    } else if (clampedPoints === 0 && (submission.pointsAwarded || 0) >= 1) {
      // Unmark attendance if they drop the score to 0
      const progress = await ctx.db.query("userProgress")
        .withIndex("by_userId_dayId", q => q.eq("userId", submission.userId).eq("dayId", submission.dayId))
        .first();
      if (progress) {
        await ctx.db.patch(progress._id, { attendanceMarked: false });
      }
    }
  }
});

export const getDescriptiveSubmission = query({
  args: { dayId: v.id("days") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return null;
    return await ctx.db.query("descriptiveSubmissions")
      .withIndex("by_userId_dayId", q => q.eq("userId", userId).eq("dayId", args.dayId))
      .first();
  }
});

export const deleteDescriptiveSubmission = mutation({
  args: { submissionId: v.id("descriptiveSubmissions") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("UNAUTHORIZED");
    
    const actingUser = await ctx.db.get(userId);
    if (actingUser?.role !== "admin") {
      throw new Error("Only admins can delete submissions");
    }
    
    const submission = await ctx.db.get(args.submissionId);
    if (!submission) throw new Error("SUBMISSION_NOT_FOUND");
    
    if (submission.pointsAwarded) {
      const user = await ctx.db.get(submission.userId);
      if (user) {
        // Removing the review hands the day's attendance slot back to the flat
        // attendance award (that is what attendanceSlotPoints will score once
        // this row is gone), so restore it instead of leaving the student short
        // by the award this review had superseded.
        const day = await ctx.db.get(submission.dayId);
        const progress = await ctx.db
          .query("userProgress")
          .withIndex("by_userId_dayId", (q) =>
            q.eq("userId", submission.userId).eq("dayId", submission.dayId)
          )
          .first();
        const restoredAttendance = progress?.attendanceMarked
          ? attendancePointsForDay(day)
          : 0;
        await ctx.db.patch(user._id, {
          totalPoints: Math.max(
            0,
            (user.totalPoints || 0) - submission.pointsAwarded + restoredAttendance
          ),
        });
      }
    }
    
    await ctx.db.delete(args.submissionId);
  }
});
