import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

export default defineSchema({
  ...authTables,
  
  users: defineTable({
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    image: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),

    // Custom App Fields
    role: v.optional(v.union(v.literal("student"), v.literal("volunteer"), v.literal("admin"))),
    participantId: v.optional(v.string()),
    streakCount: v.optional(v.number()),
    lastActiveDate: v.optional(v.string()),
    totalPoints: v.optional(v.number()),
    assignedVolunteerId: v.optional(v.id("users")),
    department: v.optional(v.string()),
    viewingDepartment: v.optional(v.string()),
    year: v.optional(v.string()),
    viewingYear: v.optional(v.string()),
    // The coding level this student picks once, alongside department/year,
    // when they first open the roadmap. Like year, it decides which days they
    // see: a day with targetCodingLevels is only shown to students at one of
    // those levels. Permanent for the student; admin-overridable.
    codingDifficulty: v.optional(v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced"))),
    // Browse mode for coding levels, like viewingYear: a level or "ALL".
    // Only changes what the student sees; scoring always uses codingDifficulty.
    viewingCodingLevel: v.optional(v.string()),
  }).index("by_email", ["email"]).index("by_participantId", ["participantId"]).index("by_assignedVolunteerId", ["assignedVolunteerId"]),

  weeks: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    status: v.string(), // e.g. "active"
    order: v.number(),
    unlockAt: v.optional(v.number()), // timestamp
    deadlineAt: v.optional(v.number()), // timestamp
  }).index("by_order", ["order"]),

  days: defineTable({
    weekId: v.id("weeks"),
    title: v.string(),
    description: v.optional(v.string()),
    videoUrl: v.optional(v.string()),
    videoTitle: v.optional(v.string()),
    isLiveSession: v.optional(v.boolean()),
    googleMeetLink: v.optional(v.string()),
    references: v.optional(v.array(v.string())),
    unlockAt: v.optional(v.number()), // timestamp
    deadlineAt: v.optional(v.number()), // timestamp
    lateDeadlineAt: v.optional(v.number()), // absolute lock timestamp
    quizPointsOnTime: v.optional(v.number()),
    quizPointsLate: v.optional(v.number()),
    taskPointsOnTime: v.optional(v.number()),
    taskPointsLate: v.optional(v.number()),
    feedbackEnabled: v.optional(v.boolean()),
    attendanceEnabled: v.optional(v.boolean()),
    // Points awarded for attendance on this day. Optional for backwards
    // compatibility: days created before this field existed fall back to the
    // historical hardcoded default of 5 (see ATTENDANCE_POINTS_DEFAULT).
    attendancePoints: v.optional(v.number()),
    attendanceFeedbackQuestion: v.optional(v.string()),
    starRatingEnabled: v.optional(v.boolean()),
    feedbackQuestion: v.optional(v.string()),
    codingEnabled: v.optional(v.boolean()),
    codingPointsTotal: v.optional(v.number()),
    order: v.number(),
    taskDescription: v.optional(v.string()),
    taskRequirements: v.optional(v.array(v.string())),
    descriptiveQuestions: v.optional(v.array(v.string())),
    targetDepartments: v.optional(v.array(v.string())),
    targetYears: v.optional(v.array(v.string())),
    // Coding levels this day is for. Empty/unset = every level. Works like
    // targetYears: students only see days that match their codingDifficulty.
    targetCodingLevels: v.optional(v.array(v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")))),
    deleted: v.boolean(),
  }).index("by_weekId", ["weekId"]).index("by_order", ["order"]),

  descriptiveSubmissions: defineTable({
    userId: v.id("users"),
    dayId: v.id("days"),
    answers: v.array(v.object({ question: v.string(), answer: v.string() })),
    status: v.string(), // "Pending Review", "Reviewed"
    pointsAwarded: v.optional(v.number()), // 0 to 3 points
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.number()),
    submittedAt: v.number(),
  }).index("by_userId_dayId", ["userId", "dayId"]).index("by_userId", ["userId"]).index("by_dayId", ["dayId"]),

  userProgress: defineTable({
    userId: v.id("users"),
    dayId: v.id("days"),
    videoCompleted: v.boolean(),
    quizCompleted: v.boolean(),
    submissionCompleted: v.boolean(),
    overallCompleted: v.boolean(),
    quizScore: v.optional(v.number()),
    quizTotal: v.optional(v.number()),
    quizState: v.optional(v.object({
      activeSectionIndex: v.optional(v.number()),
      currentIndex: v.number(),
      score: v.number(),
      selections: v.array(v.any()),
      currentQuestionStartTime: v.number(),
    })),
    completedSections: v.optional(v.array(v.number())),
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
    feedbackResponse: v.optional(v.string()),
    studentRating: v.optional(v.number()),
    attendanceMarked: v.optional(v.boolean()),
    videoWatchPercent: v.number(),
  }).index("by_userId", ["userId"]).index("by_dayId", ["dayId"]).index("by_userId_dayId", ["userId", "dayId"]).index("by_quizCompleted", ["quizCompleted"]),

  submissions: defineTable({
    userId: v.id("users"),
    dayId: v.id("days"),
    link: v.optional(v.string()),
    content: v.optional(v.string()),
    status: v.string(), // "Pending Review", "Approved", "Needs Revision"
    isLate: v.optional(v.boolean()),
    pointsAwarded: v.optional(v.boolean()),
    awardedScore: v.optional(v.number()),
    submittedAt: v.number(),
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.number()),
  }).index("by_userId", ["userId"]).index("by_dayId", ["dayId"]).index("by_userId_dayId", ["userId", "dayId"]),

  quizzes: defineTable({
    dayId: v.id("days"),
    timeLimit: v.optional(v.number()), // seconds per question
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
    feedbackEnabled: v.optional(v.boolean()),
    feedbackQuestion: v.optional(v.string()),
  }).index("by_dayId", ["dayId"]),

  quizAttempts: defineTable({
    progressId: v.id("userProgress"),
    userId: v.id("users"),
    dayId: v.id("days"),
    quizState: v.optional(v.object({
      activeSectionIndex: v.optional(v.number()),
      currentIndex: v.number(),
      score: v.number(),
      selections: v.array(v.any()),
      currentQuestionStartTime: v.number(),
    })),
    completedSections: v.optional(v.array(v.number())),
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
  }).index("by_progressId", ["progressId"]).index("by_userId_dayId", ["userId", "dayId"]),

  codingQuestions: defineTable({
    dayId: v.id("days"),
    // Legacy: questions used to be split into tiers inside one day. New
    // questions leave this unset — the day itself targets a coding level.
    difficulty: v.optional(v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced"))),
    title: v.string(),
    description: v.string(),
    sampleInput: v.optional(v.string()),
    sampleOutput: v.optional(v.string()),
    maxPoints: v.optional(v.number()),
    order: v.number(),
  })
    .index("by_dayId_and_difficulty", ["dayId", "difficulty"])
    .index("by_dayId", ["dayId"]),

  codingRoundConfig: defineTable({
    dayId: v.id("days"),
    timerEnabled: v.boolean(),
    timerDuration: v.optional(v.number()), // total seconds for the round if enabled
  }).index("by_dayId", ["dayId"]),

  codingSubmissions: defineTable({
    userId: v.id("users"),
    dayId: v.id("days"),
    questionId: v.id("codingQuestions"),
    difficulty: v.optional(v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced"))),
    code: v.string(),
    language: v.string(),
    submittedAt: v.number(),
    status: v.optional(v.string()),
    pointsAwarded: v.optional(v.number()),
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.number()),
    isScored: v.optional(v.boolean()),
  })
    .index("by_userId_and_dayId", ["userId", "dayId"])
    .index("by_userId_and_questionId", ["userId", "questionId"])
    .index("by_dayId", ["dayId"]),

  // One row per student per coding day, created when they first open the
  // round. Anchors the round timer on the server (like quizState's
  // currentQuestionStartTime) so refreshing or leaving never resets it.
  codingAttempts: defineTable({
    userId: v.id("users"),
    dayId: v.id("days"),
    startedAt: v.number(),
  }).index("by_userId_and_dayId", ["userId", "dayId"]),

  // Autosaved work-in-progress code. Private to the student: reviewers only
  // ever see codingSubmissions. When a timed round ends, drafts are
  // submitted automatically (see coding.finalizeTimedRound).
  codingDrafts: defineTable({
    userId: v.id("users"),
    dayId: v.id("days"),
    questionId: v.id("codingQuestions"),
    code: v.string(),
    language: v.string(),
    updatedAt: v.number(),
  })
    .index("by_userId_and_dayId", ["userId", "dayId"])
    .index("by_userId_and_questionId", ["userId", "questionId"])
    .index("by_questionId", ["questionId"]),

  codingFeedback: defineTable({
    userId: v.id("users"),
    dayId: v.id("days"),
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
    feedback: v.string(),
    generatedAt: v.number(),
  }).index("by_userId_and_dayId", ["userId", "dayId"]),

  // Per-difficulty reference/content board visible throughout the coding round.
  // One document per difficulty level — shared across all days.
  codingReferenceMaterial: defineTable({
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
    title: v.string(),
    description: v.optional(v.string()),
    links: v.optional(v.array(v.object({
      label: v.string(),
      url: v.string(),
    }))),
    updatedAt: v.number(),
  }).index("by_difficulty", ["difficulty"]),
});
