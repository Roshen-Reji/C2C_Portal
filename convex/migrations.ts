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

/**
 * One-off repair: clear quizPointsOnTime on days where it is exactly 0 but a
 * quiz with questions exists.
 *
 * The admin day form used to initialise this field to 0 and save it verbatim,
 * so any quiz created without explicitly typing a points value was stored as
 * "worth 0 points" and awarded nothing on completion — students saw their
 * attempt recorded in the admin quiz tab while the leaderboard and their
 * profile stayed at zero. Clearing the field restores the intended default of
 * 1 point per correct answer (see quizPointsForDay). Days an admin genuinely
 * wants to be scoreless can be set back to 0 explicitly, which is now
 * preserved and labelled in the editor.
 *
 * Only touches days that actually have quiz questions, and is idempotent.
 */
export const clearAccidentalZeroQuizPoints = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const user = await ctx.db.get(userId);
    if (user?.role !== "admin") throw new Error("Requires admin role");

    const quizzes = await ctx.db.query("quizzes").collect();
    const dayIdsWithQuestions = new Set(
      quizzes
        .filter((q) =>
          (q.questions && q.questions.length > 0) ||
          (q.sections && q.sections.some((s) => s.questions && s.questions.length > 0))
        )
        .map((q) => q.dayId)
    );

    const updated: string[] = [];
    for (const dayId of dayIdsWithQuestions) {
      const day = await ctx.db.get(dayId);
      if (!day || day.deleted) continue;
      if (day.quizPointsOnTime === 0) {
        await ctx.db.patch(day._id, { quizPointsOnTime: undefined });
        updated.push(day.title);
      }
    }

    return { updatedCount: updated.length, days: updated };
  },
});

/**
 * One-off backfill for the move to a permanent, per-student coding tier.
 *
 * Difficulty used to be decided per day, inferred from whichever tier the
 * student happened to submit first. It is now a single locked choice on the
 * user record (users.codingDifficulty), so existing students need that field
 * populated or they would be re-prompted and could pick a different tier than
 * the one their existing reviewed work sits in.
 *
 * For each student with coding submissions, adopts the tier that already
 * carries their scored work (falling back to their earliest submission), then
 * re-points isScored at that tier and reverses points stranded on any other —
 * the same reconciliation adminSetCodingDifficulty performs.
 *
 * Admin-only and idempotent: students who already have a tier are skipped.
 */
export const backfillCodingDifficulty = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const caller = await ctx.db.get(userId);
    if (caller?.role !== "admin") throw new Error("Requires admin role");

    const allSubs = await ctx.db.query("codingSubmissions").collect();

    const byUser = new Map<string, typeof allSubs>();
    for (const sub of allSubs) {
      const list = byUser.get(sub.userId) || [];
      list.push(sub);
      byUser.set(sub.userId, list);
    }

    const results: Array<{ user: string; tier: string; pointsDelta: number }> = [];

    for (const [uid, subs] of byUser) {
      const student = await ctx.db.get(uid as any);
      if (!student) continue;
      if ((student as any).codingDifficulty) continue; // already locked

      const scored = subs.filter((s) => s.isScored);
      const source = scored.length > 0
        ? scored.sort((a, b) => a.submittedAt - b.submittedAt)[0]
        : subs.sort((a, b) => a.submittedAt - b.submittedAt)[0];
      // Answers from level-targeted days carry no tier to adopt.
      if (!source || !source.difficulty) continue;

      const tier = source.difficulty;
      let pointsDelta = 0;

      for (const sub of subs) {
        const shouldScore = sub.difficulty === tier;
        if (sub.isScored && !shouldScore) {
          pointsDelta -= sub.pointsAwarded || 0;
        } else if (!sub.isScored && shouldScore) {
          pointsDelta += sub.pointsAwarded || 0;
        }
        if (sub.isScored !== shouldScore) {
          await ctx.db.patch(sub._id, {
            isScored: shouldScore,
            status: shouldScore ? (sub.status || "Pending Review") : undefined,
          });
        }
      }

      await ctx.db.patch(uid as any, { codingDifficulty: tier });

      if (pointsDelta !== 0) {
        const fresh = await ctx.db.get(uid as any);
        if (fresh) {
          await ctx.db.patch(uid as any, {
            totalPoints: Math.max(0, ((fresh as any).totalPoints || 0) + pointsDelta),
          });
        }
      }

      results.push({
        user: (student as any).name || (student as any).email || uid,
        tier,
        pointsDelta,
      });
    }

    return { lockedCount: results.length, results };
  },
});

/**
 * One-off repair: clamp coding points that exceed their day's cap.
 *
 * reviewCodingSubmission now enforces the day's codingPointsTotal across all
 * of a student's questions, but historical awards predate that check — a
 * question whose maxPoints was set before the day's cap was lowered could
 * award more than the day allows. Scales the day's scored awards down
 * proportionally to fit and corrects the student's totalPoints by the same
 * amount. Admin-only and idempotent.
 */
export const clampCodingPointsToDayCap = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    const caller = await ctx.db.get(userId);
    if (caller?.role !== "admin") throw new Error("Requires admin role");

    const allSubs = await ctx.db.query("codingSubmissions").collect();

    // Group scored submissions by (student, day) — the cap applies per day.
    const groups = new Map<string, typeof allSubs>();
    for (const sub of allSubs) {
      if (!sub.isScored) continue;
      const key = `${sub.userId}|${sub.dayId}`;
      const list = groups.get(key) || [];
      list.push(sub);
      groups.set(key, list);
    }

    const fixed: Array<{ user: string; day: string; from: number; to: number }> = [];

    for (const [key, subs] of groups) {
      const [uid, dayId] = key.split("|");
      const day = await ctx.db.get(dayId as any);
      const cap = (day as any)?.codingPointsTotal ?? 0;
      if (!cap || cap <= 0) continue;

      const total = subs.reduce((sum, s) => sum + (s.pointsAwarded || 0), 0);
      if (total <= cap) continue;

      // Scale each award down proportionally so the day sums to the cap.
      let remaining = cap;
      let applied = 0;
      for (let i = 0; i < subs.length; i++) {
        const sub = subs[i];
        const original = sub.pointsAwarded || 0;
        const isLast = i === subs.length - 1;
        const scaled = isLast
          ? Math.max(0, remaining)
          : Math.min(remaining, Math.floor((original / total) * cap));
        remaining -= scaled;
        applied += scaled;
        if (scaled !== original) {
          await ctx.db.patch(sub._id, { pointsAwarded: scaled });
        }
      }

      const student = await ctx.db.get(uid as any);
      if (student) {
        const delta = applied - total;
        if (delta !== 0) {
          await ctx.db.patch(uid as any, {
            totalPoints: Math.max(0, ((student as any).totalPoints || 0) + delta),
          });
        }
        fixed.push({
          user: (student as any).name || (student as any).email || uid,
          day: (day as any)?.title || dayId,
          from: total,
          to: applied,
        });
      }
    }

    return { fixedCount: fixed.length, fixed };
  },
});
