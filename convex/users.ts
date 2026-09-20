import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";

export const current = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (userId === null) {
      return null;
    }
    return await ctx.db.get(userId);
  },
});

export const listUsers = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (userId === null) return [];
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin" && user?.role !== "volunteer") {
      return [];
    }
    return await ctx.db.query("users").collect();
  },
});

export const setRole = mutation({
  args: { targetUserId: v.id("users"), role: v.union(v.literal("student"), v.literal("volunteer"), v.literal("admin")) },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin") throw new Error("Requires admin role");
    
    await ctx.db.patch(args.targetUserId, { role: args.role });
    await assignIdForRole(ctx, args.targetUserId, args.role);
  },
});

async function assignIdForRole(ctx: any, targetUserId: any, newRole: string) {
  const allUsers = await ctx.db.query("users").collect();
  
  if (newRole === "admin") {
    let maxAdminId = 0;
    for (const u of allUsers) {
      if (u.participantId && u.participantId.startsWith("C2CADMIN-")) {
        const numPart = parseInt(u.participantId.split("-")[1]);
        if (!isNaN(numPart) && numPart > maxAdminId) {
          maxAdminId = numPart;
        }
      }
    }
    const nextNumber = maxAdminId + 1;
    const newId = `C2CADMIN-${nextNumber.toString().padStart(3, '0')}`;
    await ctx.db.patch(targetUserId, { participantId: newId });
  } else if (newRole === "volunteer") {
    let maxVolId = 0;
    for (const u of allUsers) {
      if (u.participantId && u.participantId.startsWith("C2CVOL-")) {
        const numPart = parseInt(u.participantId.split("-")[1]);
        if (!isNaN(numPart) && numPart > maxVolId) {
          maxVolId = numPart;
        }
      }
    }
    const nextNumber = maxVolId + 1;
    const newId = `C2CVOL-${nextNumber.toString().padStart(3, '0')}`;
    await ctx.db.patch(targetUserId, { participantId: newId });
  } else {
    let maxStudentId = 100;
    for (const u of allUsers) {
      if (u.participantId && u.participantId.startsWith("C2C2026-")) {
        const numPart = parseInt(u.participantId.split("-")[1]);
        if (!isNaN(numPart) && numPart > maxStudentId) {
          maxStudentId = numPart;
        }
      }
    }
    const nextNumber = maxStudentId + 1;
    const newId = `C2C2026-${nextNumber}`;
    await ctx.db.patch(targetUserId, { participantId: newId });
  }
}

export const deleteUser = mutation({
  args: { targetUserId: v.id("users") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    
    // Prevent self-deletion
    if (userId === args.targetUserId) {
      throw new Error("Cannot delete your own account");
    }

    const user = await ctx.db.get(userId);
    if (user?.role !== "admin") throw new Error("Requires admin role");
    
    // Cascading deletes for userProgress
    const progressDocs = await ctx.db.query("userProgress")
      .withIndex("by_userId", (q) => q.eq("userId", args.targetUserId))
      .collect();
    for (const doc of progressDocs) {
      await ctx.db.delete(doc._id);
    }
    
    // Cascading deletes for submissions
    const submissions = await ctx.db.query("submissions")
      .withIndex("by_userId", (q) => q.eq("userId", args.targetUserId))
      .collect();
    for (const doc of submissions) {
      await ctx.db.delete(doc._id);
    }

    // Revoke authentication sessions and accounts
    const authSessions = await ctx.db.query("authSessions")
      .withIndex("userId", (q) => q.eq("userId", args.targetUserId))
      .collect();
    for (const session of authSessions) {
      await ctx.db.delete(session._id);
    }

    const authAccounts = await ctx.db.query("authAccounts")
      .filter((q) => q.eq(q.field("userId"), args.targetUserId))
      .collect();
    for (const account of authAccounts) {
      await ctx.db.delete(account._id);
    }

    // Unassign students from this volunteer
    const assignedStudents = await ctx.db.query("users")
      .withIndex("by_assignedVolunteerId", (q) => q.eq("assignedVolunteerId", args.targetUserId))
      .collect();
    for (const student of assignedStudents) {
      await ctx.db.patch(student._id, { assignedVolunteerId: undefined });
    }

    await ctx.db.delete(args.targetUserId);
  },
});

export const getLeaderboard = query({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const students = users.filter((u) => u.role === "student" || !u.role);
    
    // Fetch dependencies for dynamic point calculation
    const allDays = await ctx.db.query("days").collect();
    const activeDays = allDays.filter(d => !d.deleted);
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

    const progressDocs = await ctx.db.query("userProgress").collect();
    const submissions = await ctx.db.query("submissions").collect();
    const descSubmissions = await ctx.db.query("descriptiveSubmissions").collect();
    const codingSubmissions = await ctx.db.query("codingSubmissions").collect();

    // Group by user
    const progressByUser = new Map();
    for (const p of progressDocs) {
      if (!progressByUser.has(p.userId)) progressByUser.set(p.userId, new Map());
      progressByUser.get(p.userId).set(p.dayId, p);
    }
    const submissionsByUser = new Map();
    for (const s of submissions) {
      if (!submissionsByUser.has(s.userId)) submissionsByUser.set(s.userId, new Map());
      submissionsByUser.get(s.userId).set(s.dayId, s);
    }
    const descSubByUser = new Map();
    for (const s of descSubmissions) {
      if (!descSubByUser.has(s.userId)) descSubByUser.set(s.userId, new Map());
      descSubByUser.get(s.userId).set(s.dayId, s);
    }
    // Group coding submissions by user -> day (sum scored points)
    const codingPointsByUser = new Map();
    for (const cs of codingSubmissions) {
      if (cs.isScored && cs.pointsAwarded !== undefined && cs.pointsAwarded > 0) {
        if (!codingPointsByUser.has(cs.userId)) codingPointsByUser.set(cs.userId, new Map());
        const dayMap = codingPointsByUser.get(cs.userId);
        dayMap.set(cs.dayId, (dayMap.get(cs.dayId) || 0) + cs.pointsAwarded);
      }
    }
    const unlockedDayIds = new Set(unlockedDays.map(d => d._id));

    const studentsWithStats = students.map((student) => {
      const userProgress = progressByUser.get(student._id) || new Map();
      const userSubs = submissionsByUser.get(student._id) || new Map();
      const userDescSubs = descSubByUser.get(student._id) || new Map();
      const userCodingPoints = codingPointsByUser.get(student._id) || new Map();

      let actualTotal = 0;
      let firstSubmissionTime = Infinity;

      for (const day of activeDays) {
        // BUG 4 fix: a day that targets specific departments only contributes to this
        // student's leaderboard score if it targets the student's CURRENT department.
        // Department-agnostic days (no targetDepartments) always count. This prevents
        // "farming" points by completing the same day-order under multiple departments
        // after switching, while leaving the underlying progress/submission rows (and
        // the incrementally-tracked student.totalPoints) untouched for backwards
        // compatibility — see BUG 4 in fix.md.
        // If the student has no department set, don't exclude department-restricted
        // days — only exclude a day when the student HAS a department and it does
        // not match, otherwise students with no department would lose credit for
        // every department-targeted day they completed.
        const isDeptRestricted = day.targetDepartments && day.targetDepartments.length > 0;
        const countsForLeaderboard = !isDeptRestricted ||
          !student.department || day.targetDepartments!.includes(student.department);
        if (!countsForLeaderboard) {
          continue;
        }

        const isUnlocked = unlockedDayIds.has(day._id);
        const progress = userProgress.get(day._id);
        const submission = userSubs.get(day._id);
        const descSub = userDescSubs.get(day._id);
        const codingPts = userCodingPoints.get(day._id) || 0;

        if (!isUnlocked && !progress?.quizCompleted && !submission?.pointsAwarded && !descSub?.pointsAwarded && codingPts === 0 && !progress?.attendanceMarked) {
          continue;
        }

        // Scale by the day's configured quizPointsOnTime, matching the
        // actual award logic in submitQuizAnswer — using the raw quizScore
        // disagrees with what a student was actually awarded whenever the
        // day scales points (including deliberately setting them to 0).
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
        if (submission) {
          if (submission.submittedAt && submission.submittedAt < firstSubmissionTime) {
            firstSubmissionTime = submission.submittedAt;
          }
          if (submission.pointsAwarded) {
            if (submission.awardedScore !== undefined) {
              taskPoints = Math.max(0, submission.awardedScore);
            } else {
              taskPoints = submission.isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0);
            }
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

      // Only return fields the leaderboard actually needs to display — this
      // query has no auth/role check (any logged-in student can see the
      // leaderboard), so spreading the full student document here leaked
      // every student's email, participantId, and assignedVolunteerId to
      // every other student. Use participantId (already public/visible in
      // the app) rather than a raw email for the no-name fallback so a
      // student who never set a display name doesn't have their email shown
      // to classmates.
      return {
        _id: student._id,
        name: student.name || student.participantId || "Participant",
        participantId: student.participantId,
        image: student.image,
        department: student.department,
        year: student.year,
        totalPoints: actualTotal,
        firstSubmissionTime
      };
    });

    return studentsWithStats.sort((a, b) => {
      const pointsDiff = b.totalPoints - a.totalPoints;
      if (pointsDiff !== 0) return pointsDiff;
      // Tiebreaker: earlier first submission wins
      return a.firstSubmissionTime - b.firstSubmissionTime;
    });
  }
});

export const updateProfile = mutation({
  args: { 
    name: v.optional(v.string()),
    department: v.optional(v.string()),
    year: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("User not found");
    
    const updates: any = {};
    if (args.name !== undefined) updates.name = args.name;
    if (args.department !== undefined && !user.department) updates.department = args.department;
    if (args.year !== undefined && !user.year) updates.year = args.year;
    
    if (Object.keys(updates).length > 0) {
      await ctx.db.patch(userId, updates);
    }
  },
});

export const setViewingMode = mutation({
  args: { 
    department: v.optional(v.union(v.string(), v.null())), 
    year: v.optional(v.union(v.string(), v.null())) 
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const updates: any = {};
    if (args.department !== undefined) updates.viewingDepartment = args.department === null ? undefined : args.department;
    if (args.year !== undefined) updates.viewingYear = args.year === null ? undefined : args.year;
    await ctx.db.patch(userId, updates);
  }
});

// Deprecated: kept for backward compatibility with clients that haven't refreshed
export const setViewingDepartment = mutation({
  args: { department: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const updates: any = {};
    if (args.department !== undefined) updates.viewingDepartment = args.department;
    await ctx.db.patch(userId, updates);
  }
});

export const adminUpdateDepartment = mutation({
  args: { targetUserId: v.id("users"), department: v.optional(v.string()), year: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const admin = await ctx.db.get(userId);
    if (admin?.role !== "admin") throw new Error("Requires admin role");
    
    const updates: any = {};
    if (args.department !== undefined) updates.department = args.department;
    if (args.year !== undefined) updates.year = args.year;
    
    await ctx.db.patch(args.targetUserId, updates);
  }
});

export const getRecentActivity = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    
    // Fetch user's submissions
    const submissions = await ctx.db
      .query("submissions")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .order("desc")
      .take(15);

    const activities = [];

    for (const sub of submissions) {
      if (!sub.submittedAt) continue;
      const day = await ctx.db.get(sub.dayId);
      activities.push({
        _id: `sub_${sub._id}`,
        type: "submission",
        description: `Submitted ${day?.title || 'Task'}`,
        timestamp: sub.submittedAt,
      });
    }

    // Fetch user's quiz progress
    const progressDocs = await ctx.db
      .query("userProgress")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .order("desc")
      .take(15);
      
    for (const prog of progressDocs) {
      if (prog.quizCompleted) {
        const day = await ctx.db.get(prog.dayId);
        activities.push({
          _id: `quiz_${prog._id}`,
          type: "quiz",
          description: `Completed Quiz for ${day?.title || 'Node'}`,
          timestamp: prog._creationTime,
        });
      }
    }

    activities.sort((a, b) => b.timestamp - a.timestamp);
    return activities.slice(0, 5);
  }
});

export const getDashboardStats = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin" && user?.role !== "volunteer") return null;

    const users = await ctx.db.query("users").collect();
    const students = users.filter(u => u.role === "student" || !u.role);
    const totalStudents = students.length;
    
    // The new definition of "active": participant has completed ALL tasks and quizzes for ALL days whose deadline has passed
    const now = Date.now();
    const allDays = await ctx.db.query("days").collect();
    
    // Only require tasks/quizzes for days where the proper deadline has already passed
    const pastDeadlineDays = allDays.filter(d => 
      !d.deleted && 
      d.deadlineAt && now >= d.deadlineAt
    );
    
    const quizzes = await ctx.db.query("quizzes").collect();
    // A day actually "has a quiz" only if the quiz has questions defined
    const daysWithQuiz = new Set(
      quizzes
        .filter((q) => (q.questions && q.questions.length > 0) || (q.sections && q.sections.some((s) => s.questions && s.questions.length > 0)))
        .map((q) => q.dayId)
    );

    const submissions = await ctx.db.query("submissions").collect();
    const progressDocs = await ctx.db.query("userProgress").collect();

    // A day only counts toward a student's "active" requirement if it actually
    // targets that student's department/year — otherwise every student would be
    // required to also complete every other department's content to be "active",
    // which is never satisfiable once more than one department exists. A student
    // with no department/year set is not filtered on that axis (see the
    // department-scoping fix applied to getLeaderboard/getUserPointsBreakdown/
    // getBootcampCompletionReport for the same reasoning).
    const dayAppliesToStudent = (day: typeof pastDeadlineDays[number], student: typeof students[number]) => {
      const depOk = !day.targetDepartments || day.targetDepartments.length === 0 ||
        !student.department || day.targetDepartments.includes(student.department);
      const yearOk = !day.targetYears || day.targetYears.length === 0 ||
        !student.year || day.targetYears.includes(student.year);
      return depOk && yearOk;
    };

    let activeStudents = 0;
    for (const student of students) {
      const requirements = pastDeadlineDays
        .filter((d) => dayAppliesToStudent(d, student))
        .map(d => ({
          dayId: d._id,
          hasTask: !!d.taskDescription,
          hasQuiz: daysWithQuiz.has(d._id)
        }));

      let isFullyActive = true;
      for (const req of requirements) {
        if (req.hasTask) {
          const hasSub = submissions.some(s => s.userId === student._id && s.dayId === req.dayId);
          if (!hasSub) {
            isFullyActive = false;
            break;
          }
        }
        if (req.hasQuiz) {
          const prog = progressDocs.find(p => p.userId === student._id && p.dayId === req.dayId);
          if (!prog || !prog.quizCompleted) {
            isFullyActive = false;
            break;
          }
        }
      }
      if (isFullyActive) {
        activeStudents++;
      }
    }

    const totalVolunteers = users.filter(u => u.role === "volunteer").length;

    // Submissions already collected above to find today's count. 
    
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const submissionsToday = submissions.filter(sub => (sub.submittedAt || 0) >= startOfToday.getTime()).length;
    
    const totalSubmissions = submissions.length;

    return {
      totalStudents,
      activeStudents,
      totalVolunteers,
      submissionsToday,
      totalSubmissions,
    };
  }
});

export const generateParticipantId = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return;
    
    const user = await ctx.db.get(userId);
    if (!user || user.participantId) return; // Already has one

    await assignIdForRole(ctx, userId, user.role || "student");
  }
});

export const fixMissingIds = mutation({
  args: {},
  handler: async (ctx) => {
    const allUsers = await ctx.db.query("users").collect();
    let fixedCount = 0;
    for (const user of allUsers) {
      if (!user.participantId) {
        await assignIdForRole(ctx, user._id, user.role || "student");
        fixedCount++;
      }
    }
    return fixedCount;
  }
});

export const assignStudentsToVolunteer = mutation({
  args: { volunteerId: v.id("users"), studentIds: v.array(v.id("users")) },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin") throw new Error("Requires admin role");

    const currentAssignments = await ctx.db.query("users")
      .withIndex("by_assignedVolunteerId", (q) => q.eq("assignedVolunteerId", args.volunteerId))
      .collect();
      
    for (const student of currentAssignments) {
      if (!args.studentIds.includes(student._id)) {
        await ctx.db.patch(student._id, { assignedVolunteerId: undefined });
      }
    }
    
    for (const studentId of args.studentIds) {
      await ctx.db.patch(studentId, { assignedVolunteerId: args.volunteerId });
    }
  }
});

export const getVolunteersOverview = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin") return [];

    const allUsers = await ctx.db.query("users").collect();
    const volunteers = allUsers.filter(u => u.role === "volunteer");

    const submissions = await ctx.db.query("submissions").collect();
    // Coding submissions are tracked in a separate table with their own status
    // field — the admin Coding page counts a submission as pending when
    // `!status || status === "Pending Review"` (see coding-submissions/page.js),
    // so mirror that here. Without this, a volunteer's pending count only ever
    // reflected task submissions and always showed 0 whenever pending work was
    // exclusively coding reviews.
    const codingSubmissions = await ctx.db.query("codingSubmissions").collect();

    return volunteers.map(vol => {
      const assignedStudents = allUsers.filter(u => u.assignedVolunteerId === vol._id);
      const studentIds = new Set(assignedStudents.map(s => s._id));

      const volunteerSubmissions = submissions.filter(s => studentIds.has(s.userId));
      const pendingTaskReviews = volunteerSubmissions.filter(s => s.status === "Pending Review").length;

      const volunteerCodingSubmissions = codingSubmissions.filter(s => studentIds.has(s.userId));
      const pendingCodingReviews = volunteerCodingSubmissions.filter(s => !s.status || s.status === "Pending Review").length;

      const pendingReviews = pendingTaskReviews + pendingCodingReviews;

      const reviewsCompleted = submissions.filter(s => s.reviewedBy === vol._id).length
        + codingSubmissions.filter(s => s.reviewedBy === vol._id).length;
      return {
        ...vol,
        assignedStudentCount: assignedStudents.length,
        assignedStudentIds: assignedStudents.map(s => s._id),
        pendingReviews,
        reviewsCompleted
      };
    });
  }
});

export const getMyStudents = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    
    const user = await ctx.db.get(userId);
    if (user?.role !== "volunteer" && user?.role !== "admin") return [];
    
    const allUsers = await ctx.db.query("users").collect();
    return allUsers.filter(u => u.assignedVolunteerId === userId);
  }
});

export const getSubmissionTimeSeries = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin" && user?.role !== "volunteer") return [];

    // Limit to latest 1000 items to prevent massive bandwidth usage on full table scans
    const submissions = await ctx.db.query("submissions").order("desc").take(1000);
    const progress = await ctx.db.query("userProgress").order("desc").take(1000);

    const timeSeriesMap = new Map<string, { date: string; taskSubmissions: number; quizzes: number }>();

    // Process submissions
    for (const sub of submissions) {
      if (!sub.submittedAt) continue;
      const date = new Date(sub.submittedAt).toISOString().split("T")[0];
      if (!timeSeriesMap.has(date)) {
        timeSeriesMap.set(date, { date, taskSubmissions: 0, quizzes: 0 });
      }
      timeSeriesMap.get(date)!.taskSubmissions += 1;
    }

    // Process quizzes
    for (const p of progress) {
      if (!p.quizCompleted || !p._creationTime) continue;
      // Using _creationTime as a proxy for quiz completion date
      const date = new Date(p._creationTime).toISOString().split("T")[0];
      if (!timeSeriesMap.has(date)) {
        timeSeriesMap.set(date, { date, taskSubmissions: 0, quizzes: 0 });
      }
      timeSeriesMap.get(date)!.quizzes += 1;
    }

    const sortedDates = Array.from(timeSeriesMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    return sortedDates;
  }
});

export const getUserPointsBreakdown = query({
  args: { targetUserId: v.id("users") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return null;
    
    const caller = await ctx.db.get(userId);
    if (caller?.role !== "admin" && caller?.role !== "volunteer" && userId !== args.targetUserId) {
      return null;
    }

    const targetUser = await ctx.db.get(args.targetUserId);
    if (!targetUser) return null;

    const allDays = await ctx.db.query("days").collect();
    const activeDays = allDays.filter((d) => !d.deleted);
    const allWeeks = await ctx.db.query("weeks").collect();
    const sortedWeeks = allWeeks.sort((a, b) => a.order - b.order);
    
    const now = Date.now();
    const unlockedDays = [];
    
    for (const week of sortedWeeks) {
      if (week.unlockAt && now < week.unlockAt) continue;
      const weekDays = activeDays
        .filter(d => d.weekId === week._id)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
        
      for (const day of weekDays) {
        if (day.unlockAt && now < day.unlockAt) continue;
        unlockedDays.push({ day, week });
      }
    }

    const progressDocs = await ctx.db.query("userProgress").withIndex("by_userId", (q) => q.eq("userId", args.targetUserId)).collect();
    const submissions = await ctx.db.query("submissions").withIndex("by_userId", (q) => q.eq("userId", args.targetUserId)).collect();
    const descSubmissions = await ctx.db.query("descriptiveSubmissions").withIndex("by_userId", (q) => q.eq("userId", args.targetUserId)).collect();
    const codingSubs = await ctx.db.query("codingSubmissions").withIndex("by_userId_and_dayId", (q) => q.eq("userId", args.targetUserId)).collect();

    const progressByDay = new Map(progressDocs.map(p => [p.dayId, p]));
    const submissionsByDay = new Map(submissions.map(s => [s.dayId, s]));
    const descSubmissionsByDay = new Map(descSubmissions.map(s => [s.dayId, s]));
    // Group coding points by day (sum scored reviewed points)
    const codingPointsByDay = new Map();
    for (const cs of codingSubs) {
      if (cs.isScored && cs.pointsAwarded !== undefined && cs.pointsAwarded > 0) {
        codingPointsByDay.set(cs.dayId, (codingPointsByDay.get(cs.dayId) || 0) + cs.pointsAwarded);
      }
    }

    let totalCalculatedPoints = 0;

    // Only include days that actually target this student's department —
    // matching getLeaderboard's actualTotal (BUG 4 fix) exactly, so the
    // profile drawer's "TOTAL EARNED" always agrees with the leaderboard
    // instead of counting other departments' content the student was only
    // ever browsing. A student with no department set isn't filtered (same
    // reasoning as the leaderboard/completion-report fixes elsewhere).
    const deptFilteredDays = unlockedDays.filter(({ day }) => {
      const isDeptRestricted = day.targetDepartments && day.targetDepartments.length > 0;
      return !isDeptRestricted || !targetUser.department || day.targetDepartments!.includes(targetUser.department);
    });

    const breakdown = deptFilteredDays.map(({ day, week }) => {
      const progress = progressByDay.get(day._id);
      const submission = submissionsByDay.get(day._id);
      const descSub = descSubmissionsByDay.get(day._id);

      // Scale by the day's configured quizPointsOnTime, matching the actual
      // award logic — see the same fix in getLeaderboard above.
      let quizPoints = 0;
      let quizCompletedAt = null;
      if (progress && progress.quizCompleted && progress.quizScore !== undefined) {
        const maxQuizPoints = day.quizPointsOnTime;
        if (maxQuizPoints !== undefined && maxQuizPoints >= 0 && progress.quizTotal && progress.quizTotal > 0) {
          quizPoints = Math.round((progress.quizScore / progress.quizTotal) * maxQuizPoints);
        } else {
          quizPoints = progress.quizScore;
        }
        quizCompletedAt = progress._creationTime;
      }

      let taskPoints = 0;
      let taskCompletedAt = null;
      if (submission && submission.pointsAwarded) {
        if (submission.awardedScore !== undefined) {
          taskPoints = Math.max(0, submission.awardedScore);
        } else {
          taskPoints = submission.isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0);
        }
        taskCompletedAt = submission.submittedAt;
      }

      let attendancePoints = 0;
      if (progress && progress.attendanceMarked) {
        if (descSub && descSub.pointsAwarded !== undefined) {
          attendancePoints = descSub.pointsAwarded;
        } else {
          attendancePoints = 5;
        }
      }

      const codingPts = codingPointsByDay.get(day._id) || 0;

      const totalPointsForDay = quizPoints + taskPoints + attendancePoints + codingPts;
      totalCalculatedPoints += totalPointsForDay;

      return {
        dayId: day._id,
        dayTitle: day.title,
        dayOrder: day.order,
        weekTitle: week.title,
        weekOrder: week.order,
        quizPoints,
        maxQuizPoints: day.quizPointsOnTime || 0,
        quizCompletedAt,
        taskPoints,
        maxTaskPoints: (submission && submission.isLate ? day.taskPointsLate : day.taskPointsOnTime) || 0,
        taskCompletedAt,
        attendancePoints,
        codingPoints: codingPts,
        maxCodingPoints: day.codingPointsTotal || 0,
        totalPointsForDay,
      };
    });

    // FINDING 2: scope the attendance denominator to days that actually apply to
    // this student's department/year (mirrors convex/content.ts getDays filtering),
    // not every active day with attendanceEnabled across all departments/years —
    // otherwise this disagrees with the admin Completion page's per-student totals.
    // If the student has no department/year set, don't filter by that axis at all —
    // treat every department/year-targeted day as applying to them (matches
    // pre-existing behavior for such students; without this, students with no
    // department set would have every department-targeted day excluded,
    // collapsing their denominator to 0).
    const attendanceRequiredDays = activeDays.filter((d) => {
      if (!d.attendanceEnabled) return false;
      const depOk = !d.targetDepartments || d.targetDepartments.length === 0 ||
        !targetUser.department || d.targetDepartments.includes(targetUser.department);
      const yearOk = !d.targetYears || d.targetYears.length === 0 ||
        !targetUser.year || d.targetYears.includes(targetUser.year);
      return depOk && yearOk;
    });

    return {
      user: {
        _id: targetUser._id,
        name: targetUser.name,
        participantId: targetUser.participantId,
        totalPoints: targetUser.totalPoints,
        calculatedPoints: totalCalculatedPoints,
        image: targetUser.image,
        attendanceRequired: attendanceRequiredDays.length,
        attendanceMarked: progressDocs.filter(p => p.attendanceMarked).length,
      },
      breakdown
    };
  }
});

export const getStaffProfileStats = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin" && user?.role !== "volunteer") return null;

    if (user.role === "admin") {
      const users = await ctx.db.query("users").collect();
      const students = users.filter(u => u.role === "student" || !u.role);
      const totalVolunteers = users.filter(u => u.role === "volunteer").length;
      const submissions = await ctx.db.query("submissions").collect();
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const submissionsToday = submissions.filter(sub => sub.submittedAt >= startOfToday.getTime()).length;
      
      return {
        role: "admin",
        totalStudents: students.length,
        totalVolunteers,
        submissionsToday,
        totalSubmissions: submissions.length,
      };
    } else {
      const users = await ctx.db.query("users").collect();
      const assignedStudents = users.filter(u => u.assignedVolunteerId === userId);
      const studentIds = new Set(assignedStudents.map(s => s._id));
      
      const submissions = await ctx.db.query("submissions").collect();
      const volunteerSubmissions = submissions.filter(s => studentIds.has(s.userId));
      const pendingReviews = volunteerSubmissions.filter(s => s.status === "Pending Review").length;
      const reviewsCompleted = submissions.filter(s => s.reviewedBy === userId).length;

      const timeSeriesMap = new Map();
      for (const sub of submissions) {
        if (!sub.reviewedAt || sub.reviewedBy !== userId) continue;
        const date = new Date(sub.reviewedAt).toISOString().split("T")[0];
        if (!timeSeriesMap.has(date)) {
          timeSeriesMap.set(date, { date, count: 0 });
        }
        timeSeriesMap.get(date).count += 1;
      }
      const activityHeatmap = Array.from(timeSeriesMap.values()).sort((a, b) => a.date.localeCompare(b.date));

      return {
        role: "volunteer",
        assignedStudentCount: assignedStudents.length,
        assignedStudents: assignedStudents.map(s => ({ _id: s._id, name: s.name, totalPoints: s.totalPoints || 0 })),
        pendingReviews,
        reviewsCompleted,
        activityHeatmap
      };
    }
  }
});

export const getBootcampCompletionReport = query({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    console.log("getBootcampCompletionReport executing, userId:", userId);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    console.log("getBootcampCompletionReport user role:", user?.role);
    if (user?.role !== "admin" && user?.role !== "volunteer") {
      return null;
    }

    const allUsers = await ctx.db.query("users").collect();
    const students = allUsers.filter((u) => u.role === "student" || !u.role);
    const volunteers = allUsers.filter((u) => u.role === "volunteer");
    const volunteerMap = new Map(volunteers.map((v) => [v._id, v.name || v.email]));

    const allDays = await ctx.db.query("days").collect();
    const activeDays = allDays.filter((d) => !d.deleted);

    const quizzes = await ctx.db.query("quizzes").collect();
    const daysWithQuiz = new Set(
      quizzes
        .filter((q) => (q.questions && q.questions.length > 0) || (q.sections && q.sections.some((s) => s.questions && s.questions.length > 0)))
        .map((q) => q.dayId)
    );

    const taskDays = activeDays.filter((d) => !!d.taskDescription);
    const quizDays = activeDays.filter((d) => daysWithQuiz.has(d._id));
    // Attendance-eligible days are only the ones that actually award the flat
    // attendance point (attendanceEnabled === true) — see submitTask/reviewDescriptiveSubmission,
    // which only set attendanceMarked when the day has attendance enabled.
    const attendanceDaysList = activeDays.filter((d) => d.attendanceEnabled === true);

    // Days a given student can ever earn points/attendance on: department/year
    // targeted content only counts for students it actually targets — mirrors the
    // filtering in convex/content.ts getDays and the leaderboard calc in getLeaderboard,
    // so "total possible points/days" line up with what a student could realistically earn.
    // If the student has no department/year set, don't filter by that axis —
    // otherwise a student with no department would have every department-targeted
    // day excluded, collapsing their possible-points/days denominators to 0.
    const dayAppliesToStudent = (day: any, student: any) => {
      const depOk = !day.targetDepartments || day.targetDepartments.length === 0 ||
        !student.department || day.targetDepartments.includes(student.department);
      const yearOk = !day.targetYears || day.targetYears.length === 0 ||
        !student.year || day.targetYears.includes(student.year);
      return depOk && yearOk;
    };

    // Maximum possible points for a day: task + quiz + attendance (flat 5, or
    // descriptive-answer points if the day uses a descriptive submission instead
    // of a link task — reviewDescriptiveSubmission awards points instead of the
    // flat 5) + coding points. This must mirror every source that can increment
    // student.totalPoints (submitTask, quiz completion, reviewDescriptiveSubmission,
    // coding review) or the numerator/denominator will disagree — see FINDING 1.
    // Coding uses day.codingPointsTotal (not a sum over codingQuestions) because a
    // student is only ever scored on ONE difficulty tier per day (see coding.ts
    // submitCodingAnswer), and every tier's questions are capped at codingPointsTotal
    // (see coding.ts upsertCodingQuestion) — summing all tiers would overcount 3x.
    const maxPointsForDay = (d: any) => {
      let max = 0;
      if (d.taskDescription) max += d.taskPointsOnTime || 0;
      if (daysWithQuiz.has(d._id)) max += d.quizPointsOnTime || 0;
      if (d.attendanceEnabled === true) max += 5;
      max += d.codingPointsTotal || 0;
      return max;
    };

    const submissions = await ctx.db.query("submissions").collect();
    const progressDocs = await ctx.db.query("userProgress").collect();
    const descSubmissions = await ctx.db.query("descriptiveSubmissions").collect();
    const codingSubmissions = await ctx.db.query("codingSubmissions").collect();

    // Same department-only filter and scoring rules as getLeaderboard's
    // actualTotal (BUG 4 fix) — kept in sync deliberately so the "Department
    // Score" shown here always matches what the leaderboard ranks on. This is
    // DIFFERENT from totalPoints (below): totalPoints is the raw, all-time,
    // all-department total; departmentScore only counts days that target the
    // student's current department, so switching departments to "farm" points
    // in a department you're not enrolled in doesn't inflate it.
    const computeDepartmentScore = (student: any) => {
      let total = 0;
      for (const day of activeDays) {
        const isDeptRestricted = day.targetDepartments && day.targetDepartments.length > 0;
        const countsForLeaderboard = !isDeptRestricted ||
          !student.department || day.targetDepartments!.includes(student.department);
        if (!countsForLeaderboard) continue;

        const progress = progressDocs.find((p) => p.userId === student._id && p.dayId === day._id);
        const submission = submissions.find((s) => s.userId === student._id && s.dayId === day._id);
        const descSub = descSubmissions.find((s) => s.userId === student._id && s.dayId === day._id);
        const codingPts = codingSubmissions
          .filter((s) => s.userId === student._id && s.dayId === day._id && s.isScored && (s.pointsAwarded || 0) > 0)
          .reduce((sum, s) => sum + (s.pointsAwarded || 0), 0);

        // Scale by the day's configured quizPointsOnTime, matching the
        // actual award logic — see the same fix in getLeaderboard.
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
          taskPoints = submission.awardedScore !== undefined
            ? Math.max(0, submission.awardedScore)
            : (submission.isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0));
        }

        let attendancePoints = 0;
        if (progress && progress.attendanceMarked) {
          attendancePoints = descSub && descSub.pointsAwarded !== undefined ? descSub.pointsAwarded : 5;
        }

        total += quizPoints + taskPoints + attendancePoints + codingPts;
      }
      return total;
    };

    const report = students.map((student) => {
      const studentSubs = submissions.filter((s) => s.userId === student._id);
      const studentProgs = progressDocs.filter((p) => p.userId === student._id);

      // Per-student denominators: only count days whose department/year targeting
      // actually applies to this student (FINDING 2) — otherwise "total days"/
      // "total possible points" mixes in content meant for other departments/years.
      const studentDays = activeDays.filter((d) => dayAppliesToStudent(d, student));
      const studentTaskDays = studentDays.filter((d) => !!d.taskDescription);
      const studentQuizDays = studentDays.filter((d) => daysWithQuiz.has(d._id));
      const studentAttendanceDays = studentDays.filter((d) => d.attendanceEnabled === true);
      const studentTotalPossiblePoints = studentDays.reduce((sum, d) => sum + maxPointsForDay(d), 0);

      // Tasks stats
      let completedTasksCount = 0;
      let approvedTasksCount = 0;
      for (const day of studentTaskDays) {
        const sub = studentSubs.find((s) => s.dayId === day._id);
        if (sub) {
          completedTasksCount++;
          if (sub.status === "Approved") {
            approvedTasksCount++;
          }
        }
      }

      // Quizzes stats
      let completedQuizzesCount = 0;
      for (const day of studentQuizDays) {
        const prog = studentProgs.find((p) => p.dayId === day._id);
        if (prog && prog.quizCompleted) {
          completedQuizzesCount++;
        }
      }

      // Attendance / Day Completion stats
      let completedAttendanceCount = 0;
      for (const day of studentAttendanceDays) {
        const prog = studentProgs.find((p) => p.dayId === day._id);
        const sub = studentSubs.find((s) => s.dayId === day._id);

        const isAttendanceMarked = prog?.attendanceMarked;
        const hasCompletedTask = sub !== undefined;
        const hasCompletedQuiz = prog?.quizCompleted;

        if (isAttendanceMarked || hasCompletedTask || hasCompletedQuiz) {
          completedAttendanceCount++;
        }
      }

      return {
        userId: student._id,
        name: student.name || student.email || "Unknown Student",
        email: student.email || "N/A",
        participantId: student.participantId || "N/A",
        department: student.department || "—",
        year: student.year || "—",
        totalPoints: student.totalPoints || 0,
        // Department-filtered score matching the leaderboard's ranking total —
        // see computeDepartmentScore above. Shown alongside totalPoints so it's
        // clear why the two numbers can legitimately differ.
        departmentScore: computeDepartmentScore(student),
        assignedVolunteerId: student.assignedVolunteerId,
        assignedVolunteerName: student.assignedVolunteerId
          ? (volunteerMap.get(student.assignedVolunteerId) || "Unknown")
          : "Unassigned",
        completedTasksCount,
        approvedTasksCount,
        completedQuizzesCount,
        completedAttendanceCount,
        // Per-student denominators (FINDING 1 & 2): department/year-scoped, and
        // possiblePoints now includes attendance + coding points so it lines up
        // with everything that can contribute to totalPoints.
        taskDaysTotal: studentTaskDays.length,
        quizDaysTotal: studentQuizDays.length,
        attendanceDaysTotal: studentAttendanceDays.length,
        possiblePoints: studentTotalPossiblePoints,
      };
    });

    console.log("getBootcampCompletionReport returning report size:", report.length);
    return {
      // Global (department/year-agnostic) fallback denominators, kept for backwards
      // compatibility. Per-student values on each report row (taskDaysTotal,
      // quizDaysTotal, attendanceDaysTotal, possiblePoints) should be preferred
      // wherever a specific student's percentage/eligibility is computed, since
      // department/year-targeted content differs per student (FINDING 2).
      totalTasks: taskDays.length,
      totalQuizzes: quizDays.length,
      totalAttendanceDays: attendanceDaysList.length,
      totalPossiblePoints: activeDays.reduce((sum, d) => sum + maxPointsForDay(d), 0),
      report,
    };
  },
});

export const updateQuizScore = mutation({
  args: { 
    targetUserId: v.id("users"), 
    dayId: v.id("days"), 
    newScore: v.number() 
  },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    
    const caller = await ctx.db.get(userId);
    if (caller?.role !== "admin" && caller?.role !== "volunteer") {
      throw new Error("Unauthorized");
    }

    const progress = await ctx.db
      .query("userProgress")
      .withIndex("by_userId_dayId", (q) => 
        q.eq("userId", args.targetUserId).eq("dayId", args.dayId)
      )
      .first();

    if (progress) {
      if (args.newScore < 0) {
        throw new Error("Score cannot be negative.");
      }

      const maxScore = progress.quizTotal || 0;
      if (maxScore > 0 && args.newScore > maxScore) {
        throw new Error(`Score cannot exceed the maximum points (${maxScore}).`);
      }

      // newScore/oldScore are raw "questions correct" counts (bounded by
      // quizTotal, the question count — see the frontend's maxScore), not
      // points. Convert both to actual points the same way submitQuizAnswer
      // does (scaled by the day's quizPointsOnTime) before adjusting
      // totalPoints — adding the raw delta directly double-counted or
      // under-counted points on any day that scales them, including a day
      // deliberately configured to award 0 points.
      const day = await ctx.db.get(args.dayId);
      const maxQuizPoints = day?.quizPointsOnTime;
      const toPoints = (rawScore: number) => {
        if (maxQuizPoints !== undefined && maxQuizPoints >= 0 && maxScore > 0) {
          return Math.round((rawScore / maxScore) * maxQuizPoints);
        }
        return rawScore;
      };

      const oldScore = progress.quizScore || 0;
      const delta = toPoints(args.newScore) - toPoints(oldScore);

      if (delta !== 0) {
        const user = await ctx.db.get(args.targetUserId);
        if (user) {
          await ctx.db.patch(user._id, {
            totalPoints: Math.max(0, (user.totalPoints || 0) + delta)
          });
        }
      }

      await ctx.db.patch(progress._id, { quizScore: args.newScore });
    } else {
      throw new Error("No quiz progress found for this day.");
    }
  },
});




