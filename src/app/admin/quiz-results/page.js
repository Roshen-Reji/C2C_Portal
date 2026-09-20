"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

export default function QuizResultsPage() {
  const submissions = useQuery(api.content.listQuizSubmissions) || [];
  const resetSingleQuizAttempt = useMutation(api.content.resetSingleQuizAttempt);
  const updateQuizScore = useMutation(api.users.updateQuizScore);
  
  const [expandedId, setExpandedId] = useState(null);
  const [editingScoreId, setEditingScoreId] = useState(null);
  const [newScore, setNewScore] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [weekFilter, setWeekFilter] = useState("All");
  const [dayFilter, setDayFilter] = useState("All");
  const [departmentFilter, setDepartmentFilter] = useState("All");
  const [yearFilter, setYearFilter] = useState("All");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Reset pagination to page 1 whenever the search/filter criteria change.
  // Adjusting state during render (instead of in an effect) avoids an extra
  // render pass — see https://react.dev/learn/you-might-not-need-an-effect
  const filterKey = `${searchQuery}|${weekFilter}|${dayFilter}|${departmentFilter}|${yearFilter}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    if (currentPage !== 1) setCurrentPage(1);
  }

  const uniqueWeeks = new Map();
  submissions.forEach(s => {
    if (s.weekTitle && !uniqueWeeks.has(s.weekTitle)) {
      uniqueWeeks.set(s.weekTitle, s.weekOrder ?? 999);
    }
  });
  const weeks = Array.from(uniqueWeeks.entries())
    .sort((a, b) => a[1] - b[1])
    .map(e => e[0]);

  const daysInWeek = weekFilter === "All" 
    ? submissions
    : submissions.filter(s => s.weekTitle === weekFilter);
  
  const uniqueDays = new Map();
  daysInWeek.forEach(s => {
    if (s.dayTitle && !uniqueDays.has(s.dayTitle)) {
      uniqueDays.set(s.dayTitle, s.dayOrder ?? 999);
    }
  });
  const days = Array.from(uniqueDays.entries())
    .sort((a, b) => a[1] - b[1])
    .map(e => e[0]);

  const filteredSubmissions = submissions.filter(sub => {
    const matchesSearch = sub.studentName?.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          sub.dayTitle?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesWeek = weekFilter === "All" || sub.weekTitle === weekFilter;
    const matchesDay = dayFilter === "All" || sub.dayTitle === dayFilter;
    const matchesDept = departmentFilter === "All" || sub.studentDepartment === departmentFilter;
    const matchesYear = yearFilter === "All" || sub.studentYear === yearFilter;
    return matchesSearch && matchesWeek && matchesDay && matchesDept && matchesYear;
  }).sort((a, b) => {
    if (a.weekOrder !== b.weekOrder) return b.weekOrder - a.weekOrder;
    return b.dayOrder - a.dayOrder;
  });

  const totalPages = Math.ceil(filteredSubmissions.length / itemsPerPage);
  const paginatedSubmissions = filteredSubmissions.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const toggleExpand = (id) => {
    if (expandedId === id) setExpandedId(null);
    else setExpandedId(id);
  };

  const handleUpdateScore = async (userId, dayId, maxScore) => {
    const score = parseInt(newScore, 10);
    if (!isNaN(score)) {
      if (score < 0 || score > maxScore) {
        alert(`Score must be between 0 and ${maxScore}`);
        return;
      }
      try {
        await updateQuizScore({
          targetUserId: userId,
          dayId: dayId,
          newScore: score,
        });
        setEditingScoreId(null);
        setNewScore("");
      } catch (err) {
        alert("Failed to update quiz score: " + err.message);
      }
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto"
    >
      {/* Header */}
      <div className="border-b border-black/[0.06] dark:border-white/[0.06] pb-8 mb-10">
        <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-3">
          REVIEW_QUEUE // LIVE
        </p>
        <h1 className="text-4xl font-display font-black tracking-tighter uppercase text-black dark:text-white">
          Quiz Results.
        </h1>
        <p className="text-black/40 dark:text-white/40 mt-2 font-mono text-xs tracking-wider uppercase">
          {filteredSubmissions.length} QUIZ_NODES LOADED
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row flex-wrap gap-4 mb-6">
        <input 
          type="text" 
          placeholder="SEARCH STUDENT OR QUIZ..." 
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="flex-1 bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg px-4 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white"
        />
        <div className="relative w-full md:w-48 shrink-0">
          <select
            value={weekFilter}
            onChange={(e) => { setWeekFilter(e.target.value); setDayFilter("All"); }}
            className="w-full h-full bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white appearance-none"
          >
            <option value="All">ALL_WEEKS</option>
            {weeks.map(w => <option key={w} value={w}>{w}</option>)}
          </select>
          <div className="absolute inset-y-0 right-4 flex items-center pointer-events-none text-black/30 dark:text-white/30">
            <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </div>
        </div>
        <div className="relative w-full md:w-48 shrink-0">
          <select
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
            className="w-full h-full bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white appearance-none"
          >
            <option value="All">ALL_DAYS</option>
            {days.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <div className="absolute inset-y-0 right-4 flex items-center pointer-events-none text-black/30 dark:text-white/30">
            <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </div>
        </div>

        <div className="relative w-full md:w-36 shrink-0">
          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="w-full h-full bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white appearance-none"
          >
            <option value="All">ALL_DEPTS</option>
            {["CSE", "EC", "EEE"].map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <div className="absolute inset-y-0 right-4 flex items-center pointer-events-none text-black/30 dark:text-white/30">
            <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </div>
        </div>

        <div className="relative w-full md:w-36 shrink-0">
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="w-full h-full bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white appearance-none"
          >
            <option value="All">ALL_YEARS</option>
            {["1st Year", "2nd Year", "3rd Year", "4th Year"].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <div className="absolute inset-y-0 right-4 flex items-center pointer-events-none text-black/30 dark:text-white/30">
            <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl overflow-hidden bg-white dark:bg-[#0a0a0a]">
        {/* Desktop Table View */}
        <div className="hidden md:block">
          <table className="w-full table-fixed text-left">
            <thead>
              <tr className="border-b border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111]">
                {["STUDENT", "QUIZ_NODE", "SCORE", "ACTION"].map(col => (
                  <th key={col} className={`px-5 py-4 font-mono text-[9px] tracking-[0.25em] text-black/30 dark:text-white/30 uppercase font-bold ${col === 'QUIZ_NODE' ? 'w-1/3' : 'w-1/6'}`}>
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paginatedSubmissions.map((sub, i) => (
                <React.Fragment key={sub._id}>
                  <motion.tr
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: i * 0.04 }}
                    className={`border-b border-black/[0.04] dark:border-white/[0.04] last:border-0 hover:bg-[#F8F9FA] dark:hover:bg-[#111111] transition-colors ${expandedId === sub._id ? 'bg-[#F8F9FA] dark:bg-[#111111]' : ''}`}
                  >
                    <td className="px-5 py-4">
                      <span className="font-mono text-sm font-bold text-black dark:text-white uppercase tracking-wider block">{sub.studentName}</span>
                      <span className="font-mono text-[9px] text-black/40 dark:text-white/40 tracking-widest">{sub.studentEmail}</span>
                      <div className="mt-1 flex flex-col">
                        <span className="font-mono text-[9px] text-black/50 dark:text-white/50 uppercase">{sub.studentDepartment}</span>
                        <span className="font-mono text-[8px] text-black/40 dark:text-white/40 uppercase">{sub.studentYear}</span>
                      </div>
                    </td>
                    <td className="px-5 py-4 max-w-[300px]">
                      <span className="font-mono text-[10px] text-black/40 dark:text-white/40 uppercase tracking-widest block mb-0.5">{sub.weekTitle}</span>
                      <span className="font-mono text-xs text-black/80 dark:text-white/80 whitespace-normal break-words">{sub.dayTitle}</span>
                    </td>
                    <td className="px-5 py-4">
                      {editingScoreId === sub._id ? (
                        <div className="flex items-center gap-2">
                          <input 
                            type="number" 
                            min="0"
                            max={sub.quizTotal}
                            value={newScore} 
                            onChange={(e) => setNewScore(e.target.value)}
                            className="w-12 h-6 text-center border border-black/10 dark:border-white/10 rounded bg-transparent text-black dark:text-white font-mono text-[10px]"
                          />
                          <button 
                            onClick={() => handleUpdateScore(sub.studentId, sub.dayId, sub.quizTotal)}
                            className="px-2 py-1 bg-black text-white dark:bg-white dark:text-black rounded text-[8px] font-mono tracking-widest uppercase"
                          >
                            SAVE
                          </button>
                          <button 
                            onClick={() => setEditingScoreId(null)}
                            className="px-2 py-1 bg-black/10 text-black dark:bg-white/10 dark:text-white rounded text-[8px] font-mono tracking-widest uppercase"
                          >
                            CANCEL
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-black dark:text-white font-bold tracking-widest">
                            {sub.quizScore !== undefined ? sub.quizScore : 0} / {sub.quizTotal !== undefined ? sub.quizTotal : 0}
                          </span>
                          <button 
                            onClick={() => { setEditingScoreId(sub._id); setNewScore(sub.quizScore !== undefined ? sub.quizScore.toString() : "0"); }}
                            className="p-1 hover:bg-black/5 dark:hover:bg-white/5 rounded text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white transition-colors"
                            title="Edit Quiz Score"
                          >
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                            </svg>
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => toggleExpand(sub._id)}
                          className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/20 dark:border-white/20 text-black/60 dark:text-white/60 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                        >
                          {expandedId === sub._id ? "CLOSE_DETAILS" : "VIEW_DETAILS"}
                        </button>
                        <button
                          onClick={async () => {
                            if (confirm(`Delete quiz attempt for ${sub.studentName}? Points will be deducted and they can retake it.`)) {
                              await resetSingleQuizAttempt({ progressId: sub._id });
                            }
                          }}
                          className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                        >
                          DELETE
                        </button>
                      </div>
                    </td>
                  </motion.tr>
                  {/* Expanded Details Row */}
                  <AnimatePresence>
                    {expandedId === sub._id && (
                      <tr key={`expanded-${sub._id}`}>
                        <td colSpan={4} className="p-0 border-b border-black/[0.06] dark:border-white/[0.06] whitespace-normal">
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            className="overflow-hidden"
                          >
                            <div className="bg-[#fcfcfc] dark:bg-[#0c0c0c] p-6 lg:p-8 whitespace-normal break-words">
                              <h3 className="font-display font-bold tracking-tight text-lg uppercase text-black/70 dark:text-white/70 mb-4 border-b border-black/10 dark:border-white/10 pb-2">
                                Submission Details
                              </h3>
                              <QuizAttemptDetailsViewer progressId={sub._id} />
                            </div>
                          </motion.div>
                        </td>
                      </tr>
                    )}
                  </AnimatePresence>
                </React.Fragment>
              ))}
              {paginatedSubmissions.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-5 py-16 text-center">
                    <p className="font-mono text-[10px] tracking-widest text-black/20 dark:text-white/20 uppercase">
                      QUEUE_EMPTY // NO_QUIZZES_FOUND
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Card View */}
        <div className="block md:hidden flex flex-col divide-y divide-black/[0.04] dark:divide-white/[0.04]">
          {paginatedSubmissions.map((sub, i) => (
            <motion.div
              key={`mobile-${sub._id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: i * 0.04 }}
              className="p-5 hover:bg-[#F8F9FA] dark:hover:bg-[#111111] transition-colors"
            >
              <div className="flex justify-between items-start mb-4">
                <div>
                  <span className="font-mono text-sm font-bold text-black dark:text-white uppercase tracking-wider block">{sub.studentName}</span>
                  <span className="font-mono text-[9px] text-black/40 dark:text-white/40 tracking-widest block mt-0.5">{sub.studentEmail}</span>
                  <div className="mt-1 flex flex-col">
                    <span className="font-mono text-[9px] text-black/50 dark:text-white/50 uppercase">{sub.studentDepartment}</span>
                    <span className="font-mono text-[8px] text-black/40 dark:text-white/40 uppercase">{sub.studentYear}</span>
                  </div>
                </div>
                <div className="text-right flex items-center justify-end gap-2">
                  {editingScoreId === sub._id ? (
                    <div className="flex items-center gap-1">
                      <input 
                        type="number" 
                        min="0"
                        max={sub.quizTotal}
                        value={newScore} 
                        onChange={(e) => setNewScore(e.target.value)}
                        className="w-10 h-6 text-center border border-black/10 dark:border-white/10 rounded bg-transparent text-black dark:text-white font-mono text-[10px]"
                      />
                      <button 
                        onClick={() => handleUpdateScore(sub.studentId, sub.dayId, sub.quizTotal)}
                        className="p-1 bg-black text-white dark:bg-white dark:text-black rounded text-[8px]"
                      >
                        OK
                      </button>
                      <button 
                        onClick={() => setEditingScoreId(null)}
                        className="p-1 bg-black/10 text-black dark:bg-white/10 dark:text-white rounded text-[8px]"
                      >
                        X
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <span className="font-mono text-[11px] text-black dark:text-white font-bold tracking-widest block">
                          {sub.quizScore !== undefined ? sub.quizScore : 0} / {sub.quizTotal !== undefined ? sub.quizTotal : 0}
                        </span>
                        <span className="font-mono text-[8px] text-black/30 dark:text-white/30 uppercase tracking-widest">SCORE</span>
                      </div>
                      <button 
                        onClick={() => { setEditingScoreId(sub._id); setNewScore(sub.quizScore !== undefined ? sub.quizScore.toString() : "0"); }}
                        className="p-1.5 hover:bg-black/5 dark:hover:bg-white/5 rounded text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white transition-colors"
                      >
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                        </svg>
                      </button>
                    </>
                  )}
                </div>
              </div>
              
              <div className="mb-4 p-3 bg-black/5 dark:bg-white/5 rounded-lg border border-black/5 dark:border-white/5">
                <span className="font-mono text-[9px] text-black/40 dark:text-white/40 uppercase tracking-widest block mb-1">{sub.weekTitle}</span>
                <span className="font-mono text-xs text-black/80 dark:text-white/80 leading-tight block">{sub.dayTitle}</span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => toggleExpand(sub._id)}
                  className="flex-1 font-mono text-[9px] uppercase tracking-wider px-3 py-2 rounded border border-black/20 dark:border-white/20 text-black/60 dark:text-white/60 hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-center"
                >
                  {expandedId === sub._id ? "CLOSE_DETAILS" : "VIEW_DETAILS"}
                </button>
                <button
                  onClick={async () => {
                    if (confirm(`Delete quiz attempt for ${sub.studentName}? Points will be deducted and they can retake it.`)) {
                      await resetSingleQuizAttempt({ progressId: sub._id });
                    }
                  }}
                  className="font-mono text-[9px] uppercase tracking-wider px-3 py-2 rounded border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                >
                  DELETE
                </button>
              </div>

              {/* Mobile Expanded Details */}
              <AnimatePresence>
                {expandedId === sub._id && (
                  <motion.div
                    key={`mobile-expanded-${sub._id}`}
                    initial={{ opacity: 0, height: 0, marginTop: 0 }}
                    animate={{ opacity: 1, height: "auto", marginTop: 16 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="bg-[#fcfcfc] dark:bg-[#0c0c0c] rounded-lg border border-black/[0.06] dark:border-white/[0.06] p-4">
                      <h3 className="font-display font-bold tracking-tight text-sm uppercase text-black/70 dark:text-white/70 mb-3 border-b border-black/10 dark:border-white/10 pb-2">
                        Submission Details
                      </h3>
                      <QuizAttemptDetailsViewer progressId={sub._id} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          ))}
          {paginatedSubmissions.length === 0 && (
            <div className="p-10 text-center">
              <p className="font-mono text-[10px] tracking-widest text-black/20 dark:text-white/20 uppercase">
                QUEUE_EMPTY
              </p>
            </div>
          )}
        </div>
        
        {totalPages > 1 && (
          <div className="flex items-center justify-between p-4 border-t border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111]">
            <p className="font-mono text-[10px] text-black/40 dark:text-white/40 tracking-widest uppercase">
              PAGE {currentPage} OF {totalPages}
            </p>
            <div className="flex items-center gap-2">
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                className="font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-black dark:text-white"
              >
                PREVIOUS
              </button>
              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                className="font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-black dark:text-white"
              >
                NEXT
              </button>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function QuizAttemptDetailsViewer({ progressId }) {
  const quizAnswers = useQuery(api.content.getQuizAttemptDetails, { progressId });

  if (quizAnswers === undefined) {
    return <p className="font-mono text-xs text-black/40 dark:text-white/40 uppercase">LOADING_DETAILS...</p>;
  }

  if (quizAnswers.length === 0) {
    return <p className="font-mono text-xs text-black/40 dark:text-white/40 uppercase">DETAILS_UNAVAILABLE // OLD_SUBMISSION_FORMAT</p>;
  }

  return (
    <div className="space-y-6">
      {quizAnswers.map((answer, idx) => (
        <div key={idx} className="bg-white dark:bg-[#0a0a0a] rounded-lg border border-black/[0.06] dark:border-white/[0.06] p-5">
          <p className="font-mono text-[10px] tracking-widest text-black/40 dark:text-white/40 uppercase mb-2">
            Question {String(idx + 1).padStart(2, "0")}
          </p>
          <p className="font-display font-bold text-base text-black dark:text-white mb-4 whitespace-pre-wrap">
            {answer.question}
          </p>
          <div className="space-y-2">
            {(answer.options || []).length === 0 && (
              <p className="font-mono text-[10px] text-black/40 dark:text-white/40 uppercase">
                OPTIONS_UNAVAILABLE // LEGACY_SUBMISSION
              </p>
            )}
            {(answer.options || []).map((opt, optIdx) => {
              const isSelected = answer.selectedIndex === optIdx;
              const isCorrect = answer.correctIndex === optIdx;
              let style = "border-black/[0.06] dark:border-white/[0.06] text-black/40 dark:text-white/40";
              
              if (isSelected && isCorrect) {
                style = "border-green-500 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 font-bold";
              } else if (isSelected && !isCorrect) {
                style = "border-red-500 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 font-bold";
              } else if (!isSelected && isCorrect) {
                style = "border-green-500/50 bg-green-50/50 dark:bg-green-900/10 text-green-700/80 dark:text-green-400/80 border-dashed";
              }
              
              return (
                <div key={optIdx} className={`px-4 py-3 rounded-md border ${style} flex flex-col gap-1.5`}>
                  <div className="flex items-start gap-3">
                    <span className={`font-mono text-[9px] font-bold tracking-widest mt-0.5 shrink-0 ${isCorrect || isSelected ? 'opacity-100' : 'opacity-40'}`}>
                      {String.fromCharCode(65 + optIdx)}
                    </span>
                    <span className="font-mono text-xs uppercase tracking-wide flex-1 whitespace-normal break-words">{opt}</span>
                  </div>
                  <div className="pl-6">
                    {isSelected && isCorrect && (
                      <span className="font-mono text-[8px] uppercase tracking-widest text-green-600 font-bold flex items-center gap-1.5">
                        <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none"><path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        STUDENT SELECTED (CORRECT)
                      </span>
                    )}
                    {isSelected && !isCorrect && (
                      <span className="font-mono text-[8px] uppercase tracking-widest text-red-600 font-bold flex items-center gap-1.5">
                        <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none"><path d="M12 4L4 12M4 4l8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        STUDENT SELECTED (INCORRECT)
                      </span>
                    )}
                    {!isSelected && isCorrect && (
                      <span className="font-mono text-[8px] uppercase tracking-widest text-green-600/80 font-bold">
                        CORRECT ANSWER
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
