"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";

export default function CodingSubmissionsPage() {
  const currentUser = useQuery(api.users.current);
  const submissionsResult = useQuery(api.coding.listCodingSubmissionsAdmin);
  const submissions = useMemo(() => submissionsResult || [], [submissionsResult]);
  const reviewSubmission = useMutation(api.coding.reviewCodingSubmission);
  const setScoredTier = useMutation(api.coding.setScoredCodingTier);

  const [searchQuery, setSearchQuery] = useState("");
  const [weekFilter, setWeekFilter] = useState("All");
  const [dayFilter, setDayFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [expandedUser, setExpandedUser] = useState(null);
  const [expandedDay, setExpandedDay] = useState(null);
  const [scores, setScores] = useState({});
  const [successId, setSuccessId] = useState(null);

  // Derive unique weeks and days from submissions
  const uniqueWeeks = useMemo(() => {
    const map = new Map();
    submissions.forEach(s => {
      if (!map.has(s.weekTitle)) map.set(s.weekTitle, s.weekOrder);
    });
    return Array.from(map.entries()).sort((a, b) => a[1] - b[1]).map(e => e[0]);
  }, [submissions]);

  const uniqueDays = useMemo(() => {
    const filtered = weekFilter === "All" ? submissions : submissions.filter(s => s.weekTitle === weekFilter);
    const map = new Map();
    filtered.forEach(s => {
      if (!map.has(s.dayTitle)) map.set(s.dayTitle, s.dayOrder);
    });
    return Array.from(map.entries()).sort((a, b) => a[1] - b[1]).map(e => e[0]);
  }, [submissions, weekFilter]);

  // Filter submissions
  const filteredSubmissions = useMemo(() => {
    return submissions.filter(sub => {
      const matchesSearch = sub.userName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                            sub.questionTitle?.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesWeek = weekFilter === "All" || sub.weekTitle === weekFilter;
      const matchesDay = dayFilter === "All" || sub.dayTitle === dayFilter;
      const matchesStatus = statusFilter === "All" || 
                            (statusFilter === "Pending Review" && (!sub.status || sub.status === "Pending Review")) ||
                            sub.status === statusFilter;
      return matchesSearch && matchesWeek && matchesDay && matchesStatus;
    });
  }, [submissions, searchQuery, weekFilter, dayFilter, statusFilter]);

  // Group: user -> day -> submissions
  const groupedData = useMemo(() => {
    const userMap = new Map();
    for (const sub of filteredSubmissions) {
      if (!userMap.has(sub.userId)) {
        userMap.set(sub.userId, {
          userId: sub.userId,
          userName: sub.userName,
          studentDepartment: sub.studentDepartment,
          studentYear: sub.studentYear,
          days: new Map(),
        });
      }
      const userData = userMap.get(sub.userId);
      const dayKey = `${sub.dayId}`;
      if (!userData.days.has(dayKey)) {
        userData.days.set(dayKey, {
          dayId: sub.dayId,
          dayTitle: sub.dayTitle,
          dayOrder: sub.dayOrder,
          weekTitle: sub.weekTitle,
          weekOrder: sub.weekOrder,
          codingPointsTotal: sub.codingPointsTotal,
          submissions: [],
        });
      }
      userData.days.get(dayKey).submissions.push(sub);
    }

    // Convert maps to sorted arrays
    return Array.from(userMap.values())
      .map(u => ({
        ...u,
        days: Array.from(u.days.values()).sort((a, b) => (a.weekOrder - b.weekOrder) || (a.dayOrder - b.dayOrder)),
      }))
      .sort((a, b) => a.userName.localeCompare(b.userName));
  }, [filteredSubmissions]);

  const handleReview = async (submissionId, points) => {
    try {
      await reviewSubmission({ submissionId, pointsAwarded: points });
      setSuccessId(submissionId);
      setTimeout(() => setSuccessId(null), 2000);
    } catch (err) {
      alert("Failed: " + err.message);
    }
  };

  const pendingCount = submissions.filter(s => !s.status || s.status === "Pending Review").length;
  const reviewedCount = submissions.filter(s => s.status === "Reviewed").length;
  const scoredCount = submissions.filter(s => s.isScored).length;

  if (currentUser === undefined) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto"
    >
      {/* Header */}
      <div className="mb-8">
        <p className="font-mono text-[9px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-1">ADMIN // CODING_SUBMISSIONS</p>
        <h1 className="font-mono text-2xl font-bold uppercase tracking-tight text-black dark:text-white">
          Coding Round Reviews
        </h1>
        <p className="font-mono text-xs text-black/50 dark:text-white/50 mt-1">
          Review student coding submissions and assign points per question.
        </p>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-4 bg-[#F8F9FA] dark:bg-[#111111]">
          <p className="font-mono text-[9px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-1">PENDING</p>
          <p className="font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">{pendingCount}</p>
        </div>
        <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-4 bg-[#F8F9FA] dark:bg-[#111111]">
          <p className="font-mono text-[9px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-1">REVIEWED</p>
          <p className="font-mono text-2xl font-bold text-green-600 dark:text-green-400">{reviewedCount}</p>
        </div>
        <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-4 bg-[#F8F9FA] dark:bg-[#111111]">
          <p className="font-mono text-[9px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-1" title="Counts toward the student's total points — independent of review status. A submission can be pending AND count toward score.">COUNTS_TOWARD_SCORE</p>
          <p className="font-mono text-2xl font-bold text-blue-600 dark:text-blue-400">{scoredCount}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-6">
        <input
          type="text"
          placeholder="Search by name or question..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          className="font-mono text-xs border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-2.5 bg-white dark:bg-[#0a0a0a] text-black dark:text-white outline-none focus:border-black dark:focus:border-white transition-colors flex-1 min-w-[200px]"
        />
        <select
          value={weekFilter}
          onChange={e => { setWeekFilter(e.target.value); setDayFilter("All"); }}
          className="font-mono text-xs border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-3 py-2.5 bg-white dark:bg-[#0a0a0a] text-black dark:text-white outline-none"
        >
          <option value="All">All Weeks</option>
          {uniqueWeeks.map(w => <option key={w} value={w}>{w}</option>)}
        </select>
        <select
          value={dayFilter}
          onChange={e => setDayFilter(e.target.value)}
          className="font-mono text-xs border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-3 py-2.5 bg-white dark:bg-[#0a0a0a] text-black dark:text-white outline-none"
        >
          <option value="All">All Days</option>
          {uniqueDays.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="font-mono text-xs border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-3 py-2.5 bg-white dark:bg-[#0a0a0a] text-black dark:text-white outline-none"
        >
          <option value="All">All Status</option>
          <option value="Pending Review">Pending Review</option>
          <option value="Reviewed">Reviewed</option>
        </select>
      </div>

      {/* Grouped List */}
      {groupedData.length === 0 ? (
        <div className="text-center py-16 border border-black/[0.06] dark:border-white/[0.06] rounded-xl bg-[#F8F9FA] dark:bg-[#111111]">
          <p className="font-mono text-xs text-black/40 dark:text-white/40 uppercase tracking-wider">
            No coding submissions found
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {groupedData.map(userData => {
            const isUserExpanded = expandedUser === userData.userId;
            const totalSubs = userData.days.reduce((acc, d) => acc + d.submissions.length, 0);
            const pendingSubs = userData.days.reduce((acc, d) => acc + d.submissions.filter(s => !s.status || s.status === "Pending Review").length, 0);

            return (
              <div key={userData.userId} className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl overflow-hidden bg-white dark:bg-[#0a0a0a]">
                {/* User Header */}
                <button
                  onClick={() => setExpandedUser(isUserExpanded ? null : userData.userId)}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-black/5 dark:bg-white/5 flex items-center justify-center font-mono text-xs font-bold text-black/50 dark:text-white/50">
                      {userData.userName.charAt(0).toUpperCase()}
                    </div>
                    <div className="text-left">
                      <p className="font-mono text-sm font-bold text-black dark:text-white">{userData.userName}</p>
                      <p className="font-mono text-[10px] text-black/40 dark:text-white/40">
                        {userData.studentDepartment} • {userData.studentYear} • {totalSubs} submissions
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {pendingSubs > 0 && (
                      <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-1 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 font-bold">
                        {pendingSubs} PENDING
                      </span>
                    )}
                    <svg
                      className={`w-4 h-4 text-black/30 dark:text-white/30 transition-transform ${isUserExpanded ? "rotate-180" : ""}`}
                      viewBox="0 0 16 16" fill="none"
                    >
                      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                </button>

                {/* Days */}
                <AnimatePresence>
                  {isUserExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3 }}
                      className="overflow-hidden"
                    >
                      <div className="border-t border-black/[0.06] dark:border-white/[0.06]">
                        {userData.days.map(dayData => {
                          const dayKey = `${userData.userId}-${dayData.dayId}`;
                          const isDayExpanded = expandedDay === dayKey;
                          const scoredSubs = dayData.submissions.filter(s => s.isScored);
                          const unscoredSubs = dayData.submissions.filter(s => !s.isScored);
                          const totalAwarded = scoredSubs.reduce((acc, s) => acc + (s.pointsAwarded || 0), 0);
                          const allReviewed = scoredSubs.every(s => s.status === "Reviewed");

                          return (
                            <div key={dayData.dayId} className="border-b border-black/[0.04] dark:border-white/[0.04] last:border-b-0">
                              {/* Day Header */}
                              <button
                                onClick={() => setExpandedDay(isDayExpanded ? null : dayKey)}
                                className="w-full flex items-center justify-between px-5 py-3 pl-10 hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-[9px] tracking-[0.2em] text-black/30 dark:text-white/30 uppercase">{dayData.weekTitle} {"//"}</span>
                                  <span className="font-mono text-xs font-bold text-black dark:text-white">{dayData.dayTitle}</span>
                                  <span className="font-mono text-[9px] text-black/40 dark:text-white/40">
                                    ({scoredSubs.length} scored, {unscoredSubs.length} practice)
                                  </span>
                                </div>
                                <div className="flex items-center gap-3">
                                  {scoredSubs.length > 0 && (
                                    <span className={`font-mono text-[10px] font-bold ${allReviewed ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400"}`}>
                                      {totalAwarded} pts
                                    </span>
                                  )}
                                  <svg
                                    className={`w-3 h-3 text-black/30 dark:text-white/30 transition-transform ${isDayExpanded ? "rotate-180" : ""}`}
                                    viewBox="0 0 16 16" fill="none"
                                  >
                                    <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                </div>
                              </button>

                              {/* Submissions */}
                              <AnimatePresence>
                                {isDayExpanded && (
                                  <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: "auto", opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.2 }}
                                    className="overflow-hidden"
                                  >
                                    <div className="px-5 pl-14 pb-4 space-y-3">
                                      {/* Scored submissions */}
                                      {scoredSubs.length > 0 && (
                                        <div>
                                          <p className="font-mono text-[8px] tracking-[0.3em] text-emerald-600 dark:text-emerald-400 uppercase mb-2 font-bold">SCORED_TIER ({scoredSubs[0].difficulty.toUpperCase()})</p>
                                          {scoredSubs.sort((a, b) => (a.questionTitle || "").localeCompare(b.questionTitle || "")).map(sub => (
                                            <div key={sub._id} className={`border rounded-lg p-4 mb-2 ${sub.status === "Reviewed" ? "border-green-200 dark:border-green-800/30 bg-green-50/50 dark:bg-green-900/10" : "border-amber-200 dark:border-amber-800/30 bg-amber-50/50 dark:bg-amber-900/10"}`}>
                                              <div className="flex items-start justify-between mb-2">
                                                <div>
                                                  <p className="font-mono text-xs font-bold text-black dark:text-white">{sub.questionTitle}</p>
                                                  <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mt-0.5">
                                                    {sub.language} • {new Date(sub.submittedAt).toLocaleDateString()} {new Date(sub.submittedAt).toLocaleTimeString()}
                                                  </p>
                                                </div>
                                                <span className={`font-mono text-[8px] uppercase tracking-wider px-2 py-0.5 rounded font-bold ${sub.status === "Reviewed" ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400" : "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400"}`}>
                                                  {sub.status || "PENDING_REVIEW"}
                                                </span>
                                              </div>
                                              {/* Code preview */}
                                              <details className="mb-3">
                                                <summary className="font-mono text-[9px] text-black/50 dark:text-white/50 cursor-pointer hover:text-black dark:hover:text-white uppercase tracking-wider">
                                                  VIEW_CODE
                                                </summary>
                                                <pre className="mt-2 p-3 rounded-lg bg-black/[0.04] dark:bg-white/[0.04] overflow-x-auto text-xs font-mono text-black/80 dark:text-white/80 max-h-[300px] overflow-y-auto">
                                                  {sub.code}
                                                </pre>
                                              </details>
                                              {/* Scoring */}
                                              <div className="flex items-center gap-3">
                                                <label className="font-mono text-[9px] text-black/50 dark:text-white/50 uppercase tracking-wider shrink-0">
                                                  POINTS (max {sub.questionMaxPoints}):
                                                </label>
                                                <input
                                                  type="number"
                                                  min={0}
                                                  max={sub.questionMaxPoints}
                                                  value={scores[sub._id] !== undefined ? scores[sub._id] : (sub.pointsAwarded ?? "")}
                                                  onChange={e => setScores({ ...scores, [sub._id]: e.target.value === "" ? "" : Number(e.target.value) })}
                                                  className="w-20 font-mono text-xs border border-black/[0.12] dark:border-white/[0.12] rounded px-2 py-1.5 bg-white dark:bg-[#0a0a0a] text-black dark:text-white outline-none focus:border-black dark:focus:border-white"
                                                />
                                                <button
                                                  onClick={() => handleReview(sub._id, scores[sub._id] !== undefined ? scores[sub._id] : (sub.pointsAwarded || 0))}
                                                  className={`font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded transition-colors ${successId === sub._id ? "bg-green-600 text-white" : "bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80"}`}
                                                >
                                                  {successId === sub._id ? "✓ SAVED" : sub.status === "Reviewed" ? "UPDATE" : "ASSIGN"}
                                                </button>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      )}

                                      {/* Unscored submissions */}
                                      {unscoredSubs.length > 0 && (
                                        <div>
                                          <div className="flex items-center justify-between mb-2">
                                            <p className="font-mono text-[8px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase font-bold">
                                              PRACTICE_SUBMISSIONS (NOT_SCORED)
                                            </p>
                                            <div className="flex items-center gap-1.5">
                                              {Array.from(new Set(unscoredSubs.map(s => s.difficulty))).map(diff => (
                                                <button
                                                  key={diff}
                                                  onClick={async () => {
                                                    if (confirm(`Switch scored tier to ${diff.toUpperCase()} for ${userData.userName}?`)) {
                                                      await setScoredTier({ userId: userData.userId, dayId: dayData.dayId, difficulty: diff });
                                                    }
                                                  }}
                                                  className="font-mono text-[8px] uppercase tracking-wider px-2 py-0.5 rounded border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-black/60 dark:text-white/60 font-semibold"
                                                >
                                                  SET_{diff.toUpperCase()}_AS_SCORED
                                                </button>
                                              ))}
                                            </div>
                                          </div>
                                          {unscoredSubs.map(sub => (
                                            <div key={sub._id} className="border border-black/[0.06] dark:border-white/[0.06] rounded-lg p-3 mb-2 bg-[#F8F9FA] dark:bg-[#111111] opacity-60">
                                              <div className="flex items-center justify-between">
                                                <div>
                                                  <p className="font-mono text-xs text-black/70 dark:text-white/70">{sub.questionTitle}</p>
                                                  <p className="font-mono text-[9px] text-black/40 dark:text-white/40">
                                                    {sub.difficulty.toUpperCase()} • {sub.language}
                                                  </p>
                                                </div>
                                                <span className="font-mono text-[8px] uppercase tracking-wider px-2 py-0.5 rounded bg-black/5 dark:bg-white/5 text-black/40 dark:text-white/40">
                                                  PRACTICE
                                                </span>
                                              </div>
                                              <details className="mt-2">
                                                <summary className="font-mono text-[9px] text-black/40 dark:text-white/40 cursor-pointer uppercase tracking-wider">
                                                  VIEW_CODE
                                                </summary>
                                                <pre className="mt-2 p-3 rounded-lg bg-black/[0.04] dark:bg-white/[0.04] overflow-x-auto text-xs font-mono text-black/60 dark:text-white/60 max-h-[200px] overflow-y-auto">
                                                  {sub.code}
                                                </pre>
                                              </details>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}
