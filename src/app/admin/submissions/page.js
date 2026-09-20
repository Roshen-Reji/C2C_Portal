"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useState } from "react";
import { motion } from "framer-motion";

export default function SubmissionsPage() {
  const currentUser = useQuery(api.users.current);
  const submissions = useQuery(api.submissions.listSubmissions) || [];
  const descriptiveSubmissions = useQuery(api.submissions.getDescriptiveSubmissions) || [];
  const volunteers = useQuery(api.users.getVolunteersOverview) || [];
  const updateStatus = useMutation(api.submissions.updateStatus).withOptimisticUpdate(
    (localStore, args) => {
      const existing = localStore.getQuery(api.submissions.listSubmissions);
      if (existing) {
        localStore.setQuery(
          api.submissions.listSubmissions, 
          {}, 
          existing.map(sub => sub._id === args.submissionId ? { ...sub, status: args.status } : sub)
        );
      }
    }
  );
  const deleteSubmission = useMutation(api.submissions.deleteSubmission);
  const deleteDescriptiveSubmission = useMutation(api.submissions.deleteDescriptiveSubmission);
  const reviewDescriptiveSubmission = useMutation(api.submissions.reviewDescriptiveSubmission);
  
  const [successId, setSuccessId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [scores, setScores] = useState({});
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("Tasks"); // "Tasks" | "Descriptive"
  const [descScores, setDescScores] = useState({});
  const [statusFilter, setStatusFilter] = useState("All");
  const [volunteerFilter, setVolunteerFilter] = useState("All");
  const [weekFilter, setWeekFilter] = useState("All");
  const [dayFilter, setDayFilter] = useState("All");
  const [departmentFilter, setDepartmentFilter] = useState("All");
  const [yearFilter, setYearFilter] = useState("All");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Reset pagination to page 1 whenever the search/filter criteria change.
  // Adjusting state during render (instead of in an effect) avoids an extra
  // render pass — see https://react.dev/learn/you-might-not-need-an-effect
  const filterKey = `${searchQuery}|${statusFilter}|${volunteerFilter}|${weekFilter}|${dayFilter}|${departmentFilter}|${yearFilter}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    if (currentPage !== 1) setCurrentPage(1);
  }

  const targetSubmissions = activeTab === "Tasks" ? submissions : descriptiveSubmissions;

  const uniqueWeeks = new Map();
  targetSubmissions.forEach(s => {
    const title = s.weekTitle || "Unknown Week";
    if (!uniqueWeeks.has(title)) {
      uniqueWeeks.set(title, s.weekOrder ?? 999);
    }
  });
  const weeks = Array.from(uniqueWeeks.entries())
    .sort((a, b) => a[1] - b[1])
    .map(e => e[0]);

  const daysInWeek = weekFilter === "All" 
    ? targetSubmissions
    : targetSubmissions.filter(s => (s.weekTitle || "Unknown Week") === weekFilter);
  
  const uniqueDays = new Map();
  daysInWeek.forEach(s => {
    const title = s.dayTitle || "Unknown Day";
    if (!uniqueDays.has(title)) {
      uniqueDays.set(title, s.dayOrder ?? 999);
    }
  });
  const days = Array.from(uniqueDays.entries())
    .sort((a, b) => a[1] - b[1])
    .map(e => e[0]);

  const filteredSubmissions = targetSubmissions.filter(sub => {
    const matchesSearch = sub.userName?.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          sub.dayTitle?.toLowerCase().includes(searchQuery.toLowerCase());
    const subStatus = sub.status || "Pending Review";
    const matchesStatus = statusFilter === "All" || subStatus === statusFilter;
    const matchesVolunteer = volunteerFilter === "All" || sub.assignedVolunteerId === volunteerFilter;
    const matchesWeek = weekFilter === "All" || (sub.weekTitle || "Unknown Week") === weekFilter;
    const matchesDay = dayFilter === "All" || (sub.dayTitle || "Unknown Day") === dayFilter;
    const matchesDept = departmentFilter === "All" || sub.studentDepartment === departmentFilter;
    const matchesYear = yearFilter === "All" || sub.studentYear === yearFilter;
    return matchesSearch && matchesStatus && matchesVolunteer && matchesWeek && matchesDay && matchesDept && matchesYear;
  }).sort((a, b) => {
    const statusWeight = { "Pending Review": 0, "Needs Revision": 1, "Approved": 2 };
    const weightA = statusWeight[a.status || "Pending Review"] ?? 0;
    const weightB = statusWeight[b.status || "Pending Review"] ?? 0;
    
    if (weightA !== weightB) return weightA - weightB;
    return (b.submittedAt || 0) - (a.submittedAt || 0);
  });

  const totalPages = Math.ceil(filteredSubmissions.length / itemsPerPage);
  const paginatedSubmissions = filteredSubmissions.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const handleUpdate = async (id, status, awardedScore) => {
    try {
      await updateStatus({ submissionId: id, status, awardedScore });
      setSuccessId(id);
      setTimeout(() => setSuccessId(null), 2000);
      setEditingId(null);
    } catch (e) {
      alert("Failed to update status.");
    }
  };

  const handleDelete = async (id) => {
    try {
      if (activeTab === "Tasks") {
        await deleteSubmission({ submissionId: id });
      } else {
        await deleteDescriptiveSubmission({ submissionId: id });
      }
    } catch (e) {
      alert("Failed to delete submission.");
    }
  };

  const statusColor = (status) => {
    if (status === "Approved") return "text-green-700 dark:text-green-400 border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/30";
    if (status === "Needs Revision") return "text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/30";
    return "text-black/40 dark:text-white/40 border-black/10 dark:border-white/10 bg-black/5 dark:bg-white/5";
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
          Submissions.
        </h1>
        <p className="text-black/40 dark:text-white/40 mt-2 font-mono text-xs tracking-wider uppercase mb-6">
          {filteredSubmissions.length} SUBMISSION_NODES LOADED
        </p>
        
        {/* Tabs */}
        <div className="flex gap-4">
          <button 
            onClick={() => setActiveTab("Tasks")} 
            className={`font-mono text-xs tracking-widest uppercase px-6 py-2 border-b-2 transition-colors ${activeTab === "Tasks" ? "border-black dark:border-white text-black dark:text-white font-bold" : "border-transparent text-black/40 dark:text-white/40 hover:text-black hover:border-black/20 dark:hover:text-white dark:hover:border-white/20"}`}
          >
            Tasks ({submissions.length})
          </button>
          <button 
            onClick={() => setActiveTab("Descriptive")} 
            className={`font-mono text-xs tracking-widest uppercase px-6 py-2 border-b-2 transition-colors ${activeTab === "Descriptive" ? "border-black dark:border-white text-black dark:text-white font-bold" : "border-transparent text-black/40 dark:text-white/40 hover:text-black hover:border-black/20 dark:hover:text-white dark:hover:border-white/20"}`}
          >
            Descriptive ({descriptiveSubmissions.length})
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row flex-wrap gap-4 mb-6">
        <input 
          type="text" 
          placeholder="SEARCH STUDENT OR TASK..." 
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="flex-1 bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg px-4 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white"
        />
        <div className="relative w-full md:w-56 shrink-0">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full h-full bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white appearance-none"
          >
            <option value="All">ALL_STATUSES</option>
            <option value="Pending Review">PENDING_REVIEW</option>
            <option value="Approved">APPROVED</option>
            <option value="Needs Revision">NEEDS_REVISION</option>
          </select>
          <div className="absolute inset-y-0 right-4 flex items-center pointer-events-none text-black/30 dark:text-white/30">
            <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </div>
        </div>
        
        {currentUser?.role === "admin" && (
          <div className="relative w-full md:w-56 shrink-0">
            <select
              value={volunteerFilter}
              onChange={(e) => setVolunteerFilter(e.target.value)}
              className="w-full h-full bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white appearance-none"
            >
              <option value="All">ALL_VOLUNTEERS</option>
              {volunteers.map(v => (
                <option key={v._id} value={v._id}>{v.name || v.email}</option>
              ))}
            </select>
            <div className="absolute inset-y-0 right-4 flex items-center pointer-events-none text-black/30 dark:text-white/30">
              <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </div>
          </div>
        )}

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
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111]">
                {(activeTab === "Tasks" ? ["STUDENT", "TASK_NODE", "SUBMISSION_LINK", "SCORE", "STATUS", "ACTION"] : ["STUDENT", "DAY_NODE", "ANSWERS", "SCORE", "STATUS", "ACTION"]).map(col => (
                  <th key={col} className="px-5 py-4 font-mono text-[9px] tracking-[0.25em] text-black/30 dark:text-white/30 uppercase font-bold">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paginatedSubmissions.map((sub, i) => (
                <motion.tr
                  key={sub._id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: i * 0.04 }}
                  className="border-b border-black/[0.04] dark:border-white/[0.04] last:border-0 hover:bg-[#F8F9FA] dark:hover:bg-[#111111] transition-colors"
                >
                  <td className="px-5 py-4">
                    <span className="font-mono text-sm font-bold text-black dark:text-white uppercase tracking-wider block">{sub.userName}</span>
                    <span className="font-mono text-[9px] text-black/40 dark:text-white/40 uppercase tracking-widest block mt-1">
                      {sub.submittedAt ? new Date(sub.submittedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : "N/A"}
                    </span>
                    <div className="mt-1 flex flex-col">
                      <span className="font-mono text-[9px] text-black/50 dark:text-white/50 uppercase">{sub.studentDepartment}</span>
                      <span className="font-mono text-[8px] text-black/40 dark:text-white/40 uppercase">{sub.studentYear}</span>
                    </div>
                  </td>
                  <td className="px-5 py-4 whitespace-normal max-w-[250px] lg:max-w-[300px]">
                    <span className="font-mono text-[10px] text-black/40 dark:text-white/40 uppercase tracking-widest block mb-0.5">{sub.weekTitle || "Unknown Week"}</span>
                    <span className="font-mono text-xs text-black/80 dark:text-white/80 block leading-relaxed break-words">{sub.dayTitle || "Unknown Day"}</span>
                  </td>
                  <td className="px-5 py-4">
                    {activeTab === "Tasks" ? (
                      sub.link ? (
                        <a href={sub.link} target="_blank" rel="noreferrer" className="font-mono text-xs text-black dark:text-white underline underline-offset-4 hover:text-black/60 dark:hover:text-white/60 transition-colors flex items-center gap-1">
                          VIEW_LINK
                          <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none">
                            <path d="M2 10L10 2M5 2h5v5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        </a>
                      ) : (
                        <span className="font-mono text-xs text-black/20 dark:text-white/20">NULL</span>
                      )
                    ) : (
                      <details className="w-64 text-xs">
                        <summary className="cursor-pointer font-bold text-blue-600 dark:text-blue-400 hover:underline">View Answers ({sub.answers?.length || 0})</summary>
                        <div className="mt-2 max-h-32 overflow-y-auto space-y-3 pr-2 custom-scrollbar">
                          {sub.answers?.map((ans, idx) => (
                            <div key={idx} className="bg-black/5 dark:bg-white/5 p-2 rounded">
                              <p className="font-bold mb-1 break-words">Q: {ans.question}</p>
                              <p className="text-black/70 dark:text-white/70 break-words">A: {ans.answer}</p>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    {activeTab === "Tasks" ? (
                      sub.status === "Approved" && editingId !== sub._id ? (
                        <span className="font-mono text-[10px] text-black dark:text-white font-bold tracking-widest">
                          {sub.awardedScore !== undefined ? sub.awardedScore : sub.maxPoints} / {sub.maxPoints}
                        </span>
                      ) : (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            max={sub.maxPoints}
                            value={scores[sub._id] !== undefined ? scores[sub._id] : (sub.awardedScore !== undefined ? sub.awardedScore : sub.maxPoints)}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "") {
                                setScores({ ...scores, [sub._id]: "" });
                                return;
                              }
                              const num = parseInt(val);
                              if (!isNaN(num)) {
                                setScores({ ...scores, [sub._id]: Math.min(Math.max(num, 0), sub.maxPoints) });
                              }
                            }}
                            className="w-6 px-0 bg-transparent border-b border-black/20 dark:border-white/20 font-mono text-[10px] text-center focus:outline-none focus:border-black dark:focus:border-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <span className="font-mono text-[10px] text-black/50 dark:text-white/50 whitespace-nowrap">/ {sub.maxPoints}</span>
                        </div>
                      )
                    ) : (
                      sub.status === "Reviewed" && editingId !== sub._id ? (
                        <span className="font-mono text-[10px] text-black dark:text-white font-bold tracking-widest">
                          {sub.pointsAwarded !== undefined ? sub.pointsAwarded : 0} / 3
                        </span>
                      ) : (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            max={3}
                            value={descScores[sub._id] !== undefined ? descScores[sub._id] : (sub.pointsAwarded || 0)}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "") {
                                setDescScores({ ...descScores, [sub._id]: "" });
                                return;
                              }
                              const num = parseInt(val);
                              if (!isNaN(num)) {
                                setDescScores({ ...descScores, [sub._id]: Math.min(Math.max(num, 0), 3) });
                              }
                            }}
                            className="w-6 px-0 bg-transparent border-b border-black/20 dark:border-white/20 font-mono text-[10px] text-center focus:outline-none focus:border-black dark:focus:border-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <span className="font-mono text-[10px] text-black/50 dark:text-white/50 whitespace-nowrap">/ 3</span>
                        </div>
                      )
                    )}
                  </td>
                  <td className="px-5 py-4">
                    <span className={`inline-block whitespace-nowrap font-mono text-[9px] uppercase tracking-widest px-2 py-1 border rounded-full ${statusColor(sub.status)}`}>
                      {sub.status || "PENDING"}
                    </span>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-2">
                      {sub.status !== "Approved" && sub.status !== "Reviewed" || editingId === sub._id ? (
                        <>
                          <button
                            onClick={async () => {
                              if (activeTab === "Tasks") {
                                if (window.confirm(`Are you sure you want to ${sub.status === "Approved" ? "save changes" : "approve"} this submission?`)) {
                                  handleUpdate(sub._id, "Approved", scores[sub._id] !== undefined ? scores[sub._id] : (sub.awardedScore !== undefined ? sub.awardedScore : sub.maxPoints));
                                }
                              } else {
                                if (window.confirm(`Are you sure you want to save the score for this questionnaire?`)) {
                                  try {
                                    await reviewDescriptiveSubmission({ submissionId: sub._id, pointsAwarded: descScores[sub._id] !== undefined ? descScores[sub._id] : (sub.pointsAwarded || 0) });
                                    setSuccessId(sub._id);
                                    setTimeout(() => setSuccessId(null), 2000);
                                    setEditingId(null);
                                  } catch (e) {
                                    alert("Failed to review");
                                  }
                                }
                              }
                            }}
                            className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-green-200 dark:border-green-800 text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/30 transition-colors"
                          >
                            {sub.status === "Approved" || sub.status === "Reviewed" ? "SAVE" : "APPROVE"}
                          </button>
                          {sub.status === "Approved" || sub.status === "Reviewed" ? (
                            <button
                              onClick={() => setEditingId(null)}
                              className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/20 dark:border-white/20 text-black/60 dark:text-white/60 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                            >
                              CANCEL
                            </button>
                          ) : (
                            activeTab === "Tasks" && (
                              <button
                                onClick={() => {
                                  if (window.confirm("Are you sure you want to mark this submission for revision?")) {
                                    handleUpdate(sub._id, "Needs Revision");
                                  }
                                }}
                                className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/30 transition-colors"
                              >
                                REVISE
                              </button>
                            )
                          )}
                        </>
                      ) : (
                        <>
                          <span className="font-mono text-[9px] text-black/30 dark:text-white/30 uppercase tracking-widest">
                            REVIEWED
                          </span>
                          <button
                            onClick={() => setEditingId(sub._id)}
                            className="ml-2 font-mono text-[9px] uppercase tracking-wider px-2 py-1 rounded border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                          >
                            EDIT
                          </button>
                        </>
                      )}
                      {successId === sub._id && (
                        <motion.span
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className="font-mono text-[9px] text-green-600 dark:text-green-400 uppercase tracking-wider"
                        >
                          SAVED
                        </motion.span>
                      )}
                      
                      {currentUser?.role === "admin" && (
                        <button
                          onClick={() => {
                            if (window.confirm("Are you sure you want to permanently delete this submission? This action cannot be undone and any awarded points will be deducted.")) {
                              handleDelete(sub._id);
                            }
                          }}
                          className="ml-auto font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-500/80 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                          title="Delete Submission"
                        >
                          DELETE
                        </button>
                      )}
                    </div>
                  </td>
                </motion.tr>
              ))}
              {paginatedSubmissions.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-16 text-center">
                    <p className="font-mono text-[10px] tracking-widest text-black/20 dark:text-white/20 uppercase">
                      QUEUE_EMPTY // NO_SUBMISSIONS_PENDING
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
              key={`mobile-sub-${sub._id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: i * 0.04 }}
              className="p-5 hover:bg-[#F8F9FA] dark:hover:bg-[#111111] transition-colors"
            >
              <div className="flex justify-between items-start mb-3">
                <div>
                  <span className="font-mono text-sm font-bold text-black dark:text-white uppercase tracking-wider block">{sub.userName}</span>
                  <span className="font-mono text-[9px] text-black/40 dark:text-white/40 uppercase tracking-widest block mt-1">
                    {sub.submittedAt ? new Date(sub.submittedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : "N/A"}
                  </span>
                  <div className="mt-1 flex flex-col">
                    <span className="font-mono text-[9px] text-black/50 dark:text-white/50 uppercase">{sub.studentDepartment}</span>
                    <span className="font-mono text-[8px] text-black/40 dark:text-white/40 uppercase">{sub.studentYear}</span>
                  </div>
                </div>
                <span className={`inline-block whitespace-nowrap font-mono text-[8px] uppercase tracking-widest px-2 py-1 border rounded-full ${statusColor(sub.status)}`}>
                  {sub.status || "PENDING"}
                </span>
              </div>

              <div className="mb-4 p-3 bg-black/5 dark:bg-white/5 rounded-lg border border-black/5 dark:border-white/5">
                <span className="font-mono text-[9px] text-black/40 dark:text-white/40 uppercase tracking-widest block mb-1">{sub.weekTitle || "Unknown Week"}</span>
                <span className="font-mono text-xs text-black/80 dark:text-white/80 leading-tight block">{sub.dayTitle || "Unknown Day"}</span>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <span className="font-mono text-[8px] text-black/30 dark:text-white/30 uppercase tracking-widest block mb-1">LINK</span>
                  {activeTab === "Tasks" ? (
                    sub.link ? (
                      <a href={sub.link} target="_blank" rel="noreferrer" className="font-mono text-xs text-black dark:text-white underline underline-offset-4 hover:text-black/60 dark:hover:text-white/60 transition-colors flex items-center gap-1 w-fit">
                        VIEW_LINK
                        <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none">
                          <path d="M2 10L10 2M5 2h5v5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      </a>
                    ) : (
                      <span className="font-mono text-[10px] text-black/20 dark:text-white/20">NULL</span>
                    )
                  ) : (
                    <details className="text-xs">
                      <summary className="cursor-pointer font-bold text-blue-600 dark:text-blue-400 hover:underline">View Answers ({sub.answers?.length || 0})</summary>
                      <div className="mt-2 max-h-32 overflow-y-auto space-y-3 pr-2 custom-scrollbar">
                        {sub.answers?.map((ans, idx) => (
                          <div key={idx} className="bg-black/5 dark:bg-white/5 p-2 rounded">
                            <p className="font-bold mb-1 break-words">Q: {ans.question}</p>
                            <p className="text-black/70 dark:text-white/70 break-words">A: {ans.answer}</p>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
                <div>
                  <span className="font-mono text-[8px] text-black/30 dark:text-white/30 uppercase tracking-widest block mb-1">SCORE</span>
                  {activeTab === "Tasks" ? (
                    sub.status === "Approved" && editingId !== sub._id ? (
                      <span className="font-mono text-xs text-black dark:text-white font-bold tracking-widest">
                        {sub.awardedScore !== undefined ? sub.awardedScore : sub.maxPoints} / {sub.maxPoints}
                      </span>
                    ) : (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          max={sub.maxPoints}
                          value={scores[sub._id] !== undefined ? scores[sub._id] : (sub.awardedScore !== undefined ? sub.awardedScore : sub.maxPoints)}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "") {
                              setScores({ ...scores, [sub._id]: "" });
                              return;
                            }
                            const num = parseInt(val);
                            if (!isNaN(num)) {
                              setScores({ ...scores, [sub._id]: Math.min(Math.max(num, 0), sub.maxPoints) });
                            }
                          }}
                          className="w-6 px-0 bg-transparent border-b border-black/20 dark:border-white/20 font-mono text-[10px] text-center focus:outline-none focus:border-black dark:focus:border-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <span className="font-mono text-[10px] text-black/50 dark:text-white/50 whitespace-nowrap">/ {sub.maxPoints}</span>
                      </div>
                    )
                  ) : (
                    sub.status === "Reviewed" && editingId !== sub._id ? (
                      <span className="font-mono text-xs text-black dark:text-white font-bold tracking-widest">
                        {sub.pointsAwarded !== undefined ? sub.pointsAwarded : 0} / 3
                      </span>
                    ) : (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          max={3}
                          value={descScores[sub._id] !== undefined ? descScores[sub._id] : (sub.pointsAwarded || 0)}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "") {
                              setDescScores({ ...descScores, [sub._id]: "" });
                              return;
                            }
                            const num = parseInt(val);
                            if (!isNaN(num)) {
                              setDescScores({ ...descScores, [sub._id]: Math.min(Math.max(num, 0), 3) });
                            }
                          }}
                          className="w-6 px-0 bg-transparent border-b border-black/20 dark:border-white/20 font-mono text-[10px] text-center focus:outline-none focus:border-black dark:focus:border-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <span className="font-mono text-[10px] text-black/50 dark:text-white/50 whitespace-nowrap">/ 3</span>
                      </div>
                    )
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-black/[0.04] dark:border-white/[0.04]">
                {sub.status !== "Approved" && sub.status !== "Reviewed" || editingId === sub._id ? (
                  <>
                    <button
                      onClick={async () => {
                        if (activeTab === "Tasks") {
                          if (window.confirm(`Are you sure you want to ${sub.status === "Approved" ? "save changes" : "approve"} this submission?`)) {
                            handleUpdate(sub._id, "Approved", scores[sub._id] !== undefined ? scores[sub._id] : (sub.awardedScore !== undefined ? sub.awardedScore : sub.maxPoints));
                          }
                        } else {
                          if (window.confirm(`Are you sure you want to save the score for this questionnaire?`)) {
                            try {
                              await reviewDescriptiveSubmission({ submissionId: sub._id, pointsAwarded: descScores[sub._id] !== undefined ? descScores[sub._id] : (sub.pointsAwarded || 0) });
                              setSuccessId(sub._id);
                              setTimeout(() => setSuccessId(null), 2000);
                              setEditingId(null);
                            } catch (e) {
                              alert("Failed to review");
                            }
                          }
                        }
                      }}
                      className="flex-1 font-mono text-[9px] uppercase tracking-wider px-3 py-2 rounded border border-green-200 dark:border-green-800 text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/30 transition-colors text-center"
                    >
                      {sub.status === "Approved" || sub.status === "Reviewed" ? "SAVE" : "APPROVE"}
                    </button>
                    {sub.status === "Approved" || sub.status === "Reviewed" ? (
                      <button
                        onClick={() => setEditingId(null)}
                        className="font-mono text-[9px] uppercase tracking-wider px-3 py-2 rounded border border-black/20 dark:border-white/20 text-black/60 dark:text-white/60 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                      >
                        CANCEL
                      </button>
                    ) : (
                      activeTab === "Tasks" && (
                        <button
                          onClick={() => {
                            if (window.confirm("Are you sure you want to mark this submission for revision?")) {
                              handleUpdate(sub._id, "Needs Revision");
                            }
                          }}
                          className="flex-1 font-mono text-[9px] uppercase tracking-wider px-3 py-2 rounded border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/30 transition-colors text-center"
                        >
                          REVISE
                        </button>
                      )
                    )}
                  </>
                ) : (
                  <>
                    <span className="font-mono text-[9px] text-black/30 dark:text-white/30 uppercase tracking-widest">
                      REVIEWED
                    </span>
                    <button
                      onClick={() => setEditingId(sub._id)}
                      className="ml-auto font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                    >
                      EDIT
                    </button>
                  </>
                )}
                {successId === sub._id && (
                  <motion.span
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="ml-auto font-mono text-[9px] text-green-600 dark:text-green-400 uppercase tracking-wider"
                  >
                    SAVED
                  </motion.span>
                )}
                
                {currentUser?.role === "admin" && (
                  <button
                    onClick={() => {
                      if (window.confirm("Are you sure you want to permanently delete this submission? This action cannot be undone and any awarded points will be deducted.")) {
                        handleDelete(sub._id);
                      }
                    }}
                    className="ml-auto font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-500/80 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                    title="Delete Submission"
                  >
                    DELETE
                  </button>
                )}
              </div>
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
