"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useState, useMemo } from "react";
import { motion } from "framer-motion";
import StudentDrawer from "@/components/admin/StudentDrawer";

/**
 * Purpose:
 *   Admin dashboard page to track student bootcamp completion and refund eligibility.
 *   Provides dynamic filtering criteria (tasks, quizzes, total points %) with real-time calculations,
 *   detail expansion via StudentDrawer, and filtered CSV downloads.
 */
export default function CompletionPage() {
  // Queries
  const currentUser = useQuery(api.users.current);
  const reportData = useQuery(api.users.getBootcampCompletionReport);
  const volunteersOverview = useQuery(api.users.getVolunteersOverview);
  console.log("CompletionPage reportData:", reportData);

  // Criteria State
  const [taskCriteria, setTaskCriteria] = useState("approved"); // "approved" | "submitted" | "none"
  const [quizCriteria, setQuizCriteria] = useState("completed"); // "completed" | "none"
  const [scoreCriteriaEnabled, setScoreCriteriaEnabled] = useState(true);
  const [scoreThresholdPercent, setScoreThresholdPercent] = useState(70);

  // Attendance Criteria State
  const [attendanceCriteriaEnabled, setAttendanceCriteriaEnabled] = useState(true);
  const [attendanceThresholdPercent, setAttendanceThresholdPercent] = useState(70);

  // Filters State
  const [search, setSearch] = useState("");
  const [eligibilityFilter, setEligibilityFilter] = useState("All"); // "All" | "Eligible" | "Ineligible"
  const [volunteerFilter, setVolunteerFilter] = useState("All"); // "All" | volunteerName
  const [currentPage, setCurrentPage] = useState(1);
  const [sortFilter, setSortFilter] = useState("id"); // "id" | "name" | "points_desc" | "points_asc"
  const PAGE_SIZE = 15;

  // Selected Student for Drawer
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Calculate distinct volunteer names for filtering. Includes every volunteer
  // (from getVolunteersOverview), not just ones with at least one currently
  // assigned student — otherwise a volunteer with no students assigned right
  // now is invisible in this filter even though they're a real volunteer.
  const volunteersList = useMemo(() => {
    const names = new Set();
    (reportData?.report || []).forEach(r => {
      if (r.assignedVolunteerName) {
        names.add(r.assignedVolunteerName);
      }
    });
    (volunteersOverview || []).forEach(v => {
      names.add(v.name || v.email || "Unnamed");
    });
    return Array.from(names).sort();
  }, [reportData, volunteersOverview]);

  // Process and calculate eligibility for all students dynamically
  const processedReport = useMemo(() => {
    if (!reportData) return [];

    const totalTasks = reportData.totalTasks;
    const totalQuizzes = reportData.totalQuizzes;
    const totalPossiblePoints = reportData.totalPossiblePoints;
    const totalAttendanceDays = reportData.totalAttendanceDays || 0;

    return reportData.report.map((student) => {
      // Prefer per-student, department/year-scoped denominators (FINDING 2) when
      // present, falling back to the global report-wide totals for older payload shapes.
      const studentTotalTasks = student.taskDaysTotal ?? totalTasks;
      const studentTotalQuizzes = student.quizDaysTotal ?? totalQuizzes;
      const studentTotalPossiblePoints = student.possiblePoints ?? totalPossiblePoints;
      const studentTotalAttendanceDays = student.attendanceDaysTotal ?? totalAttendanceDays;

      // 1. Verify Tasks Criteria
      let taskOk = true;
      if (taskCriteria === "approved") {
        taskOk = student.approvedTasksCount === studentTotalTasks;
      } else if (taskCriteria === "submitted") {
        taskOk = student.completedTasksCount === studentTotalTasks;
      }

      // 2. Verify Quizzes Criteria
      let quizOk = true;
      if (quizCriteria === "completed") {
        quizOk = student.completedQuizzesCount === studentTotalQuizzes;
      }

      // 3. Verify Score Criteria
      let scoreOk = true;
      // Score the student on departmentScore, not the raw all-time totalPoints:
      // the denominator (studentTotalPossiblePoints) only counts days that target
      // this student's department/year, so dividing the all-department total by it
      // is what produced percentages above 100%. departmentScore is computed over
      // exactly the same day set as the denominator, so the two now agree.
      // The clamp stays as a floor against genuinely bad data, but it should no
      // longer be load-bearing.
      const scoreNumerator = student.departmentScore ?? student.totalPoints;
      const scorePercentage = studentTotalPossiblePoints > 0
        ? Math.min(100, (scoreNumerator / studentTotalPossiblePoints) * 100)
        : 0;
      if (scoreCriteriaEnabled) {
        scoreOk = scorePercentage >= scoreThresholdPercent;
      }

      // 4. Verify Attendance Criteria
      let attendanceOk = true;
      const attendancePercentage = studentTotalAttendanceDays > 0
        ? Math.min(100, (student.completedAttendanceCount / studentTotalAttendanceDays) * 100)
        : 0;
      if (attendanceCriteriaEnabled) {
        attendanceOk = studentTotalAttendanceDays === 0 || attendancePercentage >= attendanceThresholdPercent;
      }

      // Overall refund/completion eligibility
      const isEligible = taskOk && quizOk && scoreOk && attendanceOk;

      return {
        ...student,
        scorePercentage,
        attendancePercentage,
        isEligible,
        taskOk,
        quizOk,
        scoreOk,
        attendanceOk,
      };
    });
  }, [reportData, taskCriteria, quizCriteria, scoreCriteriaEnabled, scoreThresholdPercent, attendanceCriteriaEnabled, attendanceThresholdPercent]);

  // Apply UI Filters (search, eligibility, volunteer)
  const filteredReport = useMemo(() => {
    return processedReport.filter((r) => {
      const matchesSearch = !search.trim() ||
        r.name.toLowerCase().includes(search.toLowerCase()) ||
        r.email.toLowerCase().includes(search.toLowerCase()) ||
        r.participantId.toLowerCase().includes(search.toLowerCase());

      const matchesVolunteer = volunteerFilter === "All" || r.assignedVolunteerName === volunteerFilter;

      const matchesEligibility = eligibilityFilter === "All" ||
        (eligibilityFilter === "Eligible" && r.isEligible) ||
        (eligibilityFilter === "Ineligible" && !r.isEligible);

      return matchesSearch && matchesVolunteer && matchesEligibility;
    });
  }, [processedReport, search, volunteerFilter, eligibilityFilter]);

  // Stats cards calculations
  const stats = useMemo(() => {
    const total = processedReport.length;
    const eligible = processedReport.filter(r => r.isEligible).length;
    const ineligible = total - eligible;
    
    // Average score percentage of students
    const avgScore = total > 0 
      ? processedReport.reduce((acc, curr) => acc + curr.scorePercentage, 0) / total 
      : 0;

    return { total, eligible, ineligible, avgScore };
  }, [processedReport]);

  // Sorting
  const sortedReport = useMemo(() => {
    return [...filteredReport].sort((a, b) => {
      if (sortFilter === "name") {
        return a.name.localeCompare(b.name);
      }
      if (sortFilter === "points_desc") {
        return b.totalPoints - a.totalPoints;
      }
      if (sortFilter === "points_asc") {
        return a.totalPoints - b.totalPoints;
      }
      // Default: Sort by Participant ID (alphanumeric)
      return (a.participantId || "").localeCompare(b.participantId || "");
    });
  }, [filteredReport, sortFilter]);

  // Pagination
  const totalPages = Math.ceil(sortedReport.length / PAGE_SIZE) || 1;
  const paginatedReport = useMemo(() => {
    return sortedReport.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  }, [sortedReport, currentPage]);

  // CSV Export
  const handleExportCSV = () => {
    const totalPossiblePoints = reportData?.totalPossiblePoints || 0;
    const headers = [
      "Participant ID",
      "Name",
      "Email",
      "Assigned Volunteer",
      "Tasks Submitted",
      "Tasks Approved",
      "Total Tasks Required",
      "Quizzes Completed",
      "Total Quizzes Required",
      "Total Points Earned",
      "Total Possible Points",
      "Score Percentage",
      "Tasks Condition Passed",
      "Quizzes Condition Passed",
      "Score Condition Passed",
      "Attendance Percentage",
      "Attendance Condition Passed",
      "Eligible for Refund"
    ];

    const rows = sortedReport.map((r) => [
      r.participantId,
      r.name,
      r.email,
      r.assignedVolunteerName,
      r.completedTasksCount,
      r.approvedTasksCount,
      reportData?.totalTasks || 0,
      r.completedQuizzesCount,
      reportData?.totalQuizzes || 0,
      r.totalPoints,
      totalPossiblePoints,
      r.scorePercentage.toFixed(1) + "%",
      r.taskOk ? "YES" : "NO",
      r.quizOk ? "YES" : "NO",
      r.scoreOk ? "YES" : "NO",
      r.attendancePercentage.toFixed(1) + "%",
      r.attendanceOk ? "YES" : "NO",
      r.isEligible ? "YES" : "NO",
    ]);

    const csvContent = [headers, ...rows]
      .map(row => row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `bootcamp_refund_eligibility_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // UI styling helpers
  const getEligibleBadgeStyle = (isEligible) => {
    return isEligible
      ? "text-green-700 dark:text-green-400 border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/30"
      : "text-red-700 dark:text-red-400 border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-950/20";
  };

  const getConditionStyle = (passed) => {
    return passed
      ? "text-green-600 dark:text-green-400 font-bold"
      : "text-red-500/80 dark:text-red-400/80";
  };

  if (!currentUser || (currentUser.role !== "admin" && currentUser.role !== "volunteer")) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="font-mono text-xs tracking-widest text-black/40 dark:text-white/40 uppercase">
          Verifying clearance level...
        </p>
      </div>
    );
  }

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-6xl mx-auto space-y-8 pb-16"
      >
      {/* Header */}
      <div className="border-b border-black/[0.06] dark:border-white/[0.06] pb-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-3">
            ADMIN // BOOTCAMP_COMPLETION_REGISTRY
          </p>
          <h1 className="text-4xl font-display font-black tracking-tighter uppercase text-black dark:text-white">
            Completion & Refunds.
          </h1>
          <p className="text-black/40 dark:text-white/40 mt-2 font-mono text-xs tracking-wider uppercase">
            Max possible points across all content: <span className="text-black dark:text-white font-bold">{reportData?.totalPossiblePoints || 0} PTS</span>
            <span className="block normal-case font-normal text-black/30 dark:text-white/30 mt-1">Each student&apos;s grade % below uses their own department&apos;s point total, which may be lower — content only their department targets.</span>
          </p>
        </div>

        {reportData && (
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-2 px-5 py-3 rounded-lg border border-black dark:border-white bg-black dark:bg-white text-white dark:text-black font-mono text-[10px] tracking-widest uppercase hover:opacity-85 transition-opacity self-start md:self-auto shadow-md"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M8 2v8m0 0l-3-3m3 3l3-3M2 13h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            EXPORT_CURRENT_VIEW
          </button>
        )}
      </div>

      {/* Stats Cards */}
      {reportData && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111]">
            <p className="font-mono text-[10px] tracking-widest text-black/40 dark:text-white/40 uppercase mb-2">TOTAL STUDENTS</p>
            <p className="text-3xl font-display font-black text-black dark:text-white">{stats.total}</p>
          </div>
          <div className="p-5 rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111]">
            <p className="font-mono text-[10px] tracking-widest text-black/40 dark:text-white/40 uppercase mb-2">ELIGIBLE FOR REFUND</p>
            <p className="text-3xl font-display font-black text-green-600 dark:text-green-400">{stats.eligible}</p>
          </div>
          <div className="p-5 rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111]">
            <p className="font-mono text-[10px] tracking-widest text-black/40 dark:text-white/40 uppercase mb-2">INELIGIBLE</p>
            <p className="text-3xl font-display font-black text-red-600 dark:text-red-500">{stats.ineligible}</p>
          </div>
          <div className="p-5 rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111]">
            <p className="font-mono text-[10px] tracking-widest text-black/40 dark:text-white/40 uppercase mb-2">AVG GRADE %</p>
            <p className="text-3xl font-display font-black text-black dark:text-white">
              {stats.avgScore.toFixed(1)}%
            </p>
          </div>
        </div>
      )}

      {/* Interactive Criteria Builder Panel */}
      <div className="p-6 rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111] space-y-6">
        <div>
          <h3 className="font-mono text-xs tracking-[0.2em] text-black dark:text-white font-bold uppercase">Refund Eligibility Rules</h3>
          <p className="font-mono text-[10px] tracking-widest text-black/40 dark:text-white/40 uppercase mt-1">Adjust completion rules and score requirements dynamically</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 pt-4 border-t border-black/[0.04] dark:border-white/[0.04]">
          {/* Task Completion Criteria */}
          <div className="space-y-3">
            <label className="block font-mono text-[10px] tracking-widest text-black/50 dark:text-white/50 uppercase">Tasks Criteria</label>
            <div className="relative">
              <select
                value={taskCriteria}
                onChange={(e) => { setTaskCriteria(e.target.value); setCurrentPage(1); }}
                className="w-full appearance-none bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white cursor-pointer"
              >
                <option value="approved">Require All Approved Tasks</option>
                <option value="submitted">Require All Submitted Tasks</option>
                <option value="none">No Tasks Requirement</option>
              </select>
              <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none text-black/40 dark:text-white/40">
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </div>
            <p className="font-mono text-[9px] text-black/30 dark:text-white/30 uppercase">
              {taskCriteria === "approved" && "* Student must have all tasks reviewed & approved by staff"}
              {taskCriteria === "submitted" && "* Student only needs to submit all tasks, regardless of review status"}
              {taskCriteria === "none" && "* Task completion status will be ignored"}
            </p>
          </div>

          {/* Quiz Completion Criteria */}
          <div className="space-y-3">
            <label className="block font-mono text-[10px] tracking-widest text-black/50 dark:text-white/50 uppercase">Quizzes Criteria</label>
            <div className="relative">
              <select
                value={quizCriteria}
                onChange={(e) => { setQuizCriteria(e.target.value); setCurrentPage(1); }}
                className="w-full appearance-none bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white cursor-pointer"
              >
                <option value="completed">Require All Quizzes Completed</option>
                <option value="none">No Quizzes Requirement</option>
              </select>
              <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none text-black/40 dark:text-white/40">
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </div>
            <p className="font-mono text-[9px] text-black/30 dark:text-white/30 uppercase">
              {quizCriteria === "completed" && "* Student must have submitted all quizzes in the bootcamp"}
              {quizCriteria === "none" && "* Quiz completion status will be ignored"}
            </p>
          </div>

          {/* Attendance Criteria */}
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <label className="flex items-center gap-2 font-mono text-[10px] tracking-widest text-black/50 dark:text-white/50 uppercase cursor-pointer">
                <input
                  type="checkbox"
                  checked={attendanceCriteriaEnabled}
                  onChange={(e) => { setAttendanceCriteriaEnabled(e.target.checked); setCurrentPage(1); }}
                  className="rounded border-black/10 dark:border-white/10 accent-black dark:accent-white w-3.5 h-3.5"
                />
                Require Minimum Attendance
              </label>
              {attendanceCriteriaEnabled && (
                <span className="font-mono text-[10px] font-bold bg-black/5 dark:bg-white/5 px-2 py-0.5 rounded text-black dark:text-white">
                  {attendanceThresholdPercent}%
                </span>
              )}
            </div>

            <div className="flex items-center gap-4 py-2">
              <input
                type="range"
                min="0"
                max="100"
                step="5"
                disabled={!attendanceCriteriaEnabled}
                value={attendanceThresholdPercent}
                onChange={(e) => { setAttendanceThresholdPercent(parseInt(e.target.value)); setCurrentPage(1); }}
                className="flex-1 accent-black dark:accent-white disabled:opacity-30 cursor-pointer"
              />
              <input
                type="number"
                min="0"
                max="100"
                disabled={!attendanceCriteriaEnabled}
                value={attendanceThresholdPercent}
                onChange={(e) => {
                  let val = parseInt(e.target.value) || 0;
                  val = Math.max(0, Math.min(100, val));
                  setAttendanceThresholdPercent(val);
                  setCurrentPage(1);
                }}
                className="w-14 bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded px-2 py-1 font-mono text-xs text-center focus:outline-none disabled:opacity-30 text-black dark:text-white"
              />
            </div>
            <p className="font-mono text-[9px] text-black/30 dark:text-white/30 uppercase">
              {attendanceCriteriaEnabled 
                ? `* Student must attend at least ${attendanceThresholdPercent}% of tracked days`
                : "* Attendance threshold is currently inactive"}
            </p>
          </div>

          {/* Score Threshold Criteria */}
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <label className="flex items-center gap-2 font-mono text-[10px] tracking-widest text-black/50 dark:text-white/50 uppercase cursor-pointer">
                <input
                  type="checkbox"
                  checked={scoreCriteriaEnabled}
                  onChange={(e) => { setScoreCriteriaEnabled(e.target.checked); setCurrentPage(1); }}
                  className="rounded border-black/10 dark:border-white/10 accent-black dark:accent-white w-3.5 h-3.5"
                />
                Require Minimum Score
              </label>
              {scoreCriteriaEnabled && (
                <span className="font-mono text-[10px] font-bold bg-black/5 dark:bg-white/5 px-2 py-0.5 rounded text-black dark:text-white">
                  {scoreThresholdPercent}%
                </span>
              )}
            </div>

            <div className="flex items-center gap-4 py-2">
              <input
                type="range"
                min="0"
                max="100"
                step="5"
                disabled={!scoreCriteriaEnabled}
                value={scoreThresholdPercent}
                onChange={(e) => { setScoreThresholdPercent(parseInt(e.target.value)); setCurrentPage(1); }}
                className="flex-1 accent-black dark:accent-white disabled:opacity-30 cursor-pointer"
              />
              <input
                type="number"
                min="0"
                max="100"
                disabled={!scoreCriteriaEnabled}
                value={scoreThresholdPercent}
                onChange={(e) => {
                  let val = parseInt(e.target.value) || 0;
                  val = Math.max(0, Math.min(100, val));
                  setScoreThresholdPercent(val);
                  setCurrentPage(1);
                }}
                className="w-14 bg-white dark:bg-[#0a0a0a] border border-black/[0.1] dark:border-white/[0.1] rounded px-2 py-1 font-mono text-xs text-center focus:outline-none disabled:opacity-30 text-black dark:text-white"
              />
            </div>
            <p className="font-mono text-[9px] text-black/30 dark:text-white/30 uppercase">
              {scoreCriteriaEnabled 
                ? `* Student must score at least ${scoreThresholdPercent}% of total possible bootcamp points`
                : "* Score threshold is currently inactive"}
            </p>
          </div>
        </div>
      </div>

      {/* Filters Area */}
      <div className="flex flex-col md:flex-row gap-4">
        {/* Search */}
        <input
          type="text"
          placeholder="SEARCH STUDENTS BY NAME, EMAIL OR ID..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
          className="flex-1 bg-[#F8F9FA] dark:bg-[#111111] border border-black/[0.06] dark:border-white/[0.06] rounded-lg px-4 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white placeholder:text-black/20 dark:placeholder:text-white/20"
        />

        {/* Eligibility Filter */}
        <div className="relative w-full md:w-52">
          <select
            value={eligibilityFilter}
            onChange={(e) => { setEligibilityFilter(e.target.value); setCurrentPage(1); }}
            className="w-full appearance-none bg-[#F8F9FA] dark:bg-[#111111] border border-black/[0.06] dark:border-white/[0.06] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white cursor-pointer"
          >
            <option value="All">ALL_ELIGIBILITIES</option>
            <option value="Eligible">ELIGIBLE (REFUND)</option>
            <option value="Ineligible">INELIGIBLE</option>
          </select>
          <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none text-black/40 dark:text-white/40">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>

        {/* Volunteer Filter */}
        <div className="relative w-full md:w-56">
          <select
            value={volunteerFilter}
            onChange={(e) => { setVolunteerFilter(e.target.value); setCurrentPage(1); }}
            className="w-full appearance-none bg-[#F8F9FA] dark:bg-[#111111] border border-black/[0.06] dark:border-white/[0.06] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white cursor-pointer"
          >
            <option value="All">ALL_VOLUNTEERS</option>
            {volunteersList.map(name => (
              <option key={name} value={name}>{name.toUpperCase()}</option>
            ))}
          </select>
          <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none text-black/40 dark:text-white/40">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>

        {/* Sort Filter */}
        <div className="relative w-full md:w-52">
          <select
            value={sortFilter}
            onChange={(e) => { setSortFilter(e.target.value); setCurrentPage(1); }}
            className="w-full appearance-none bg-[#F8F9FA] dark:bg-[#111111] border border-black/[0.06] dark:border-white/[0.06] rounded-lg pl-4 pr-10 py-3 font-mono text-[10px] uppercase tracking-widest focus:outline-none focus:border-black dark:focus:border-white text-black dark:text-white cursor-pointer"
          >
            <option value="id">SORT: BY ID (ASC)</option>
            <option value="name">SORT: BY NAME (A-Z)</option>
            <option value="points_desc">SORT: POINTS (HIGH-LOW)</option>
            <option value="points_asc">SORT: POINTS (LOW-HIGH)</option>
          </select>
          <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none text-black/40 dark:text-white/40">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>
      </div>

      {/* Main Table */}
      <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl overflow-hidden bg-white dark:bg-[#0a0a0a]">
        <div className="w-full">
          <table className="w-full text-left border-collapse table-auto">
            <thead>
              <tr className="border-b border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111]">
                {[
                  "STUDENT IDENTITY",
                  "ASSIGNED STAFF",
                  "TASKS PROGRESS",
                  "QUIZZES",
                  "ATTENDANCE",
                  "TOTAL POINTS / GRADE",
                  "REFUND ELIGIBLE",
                  "DETAILS"
                ].map((col) => (
                  <th key={col} className="px-4 py-4 font-mono text-[9px] tracking-[0.2em] text-black/30 dark:text-white/30 uppercase font-bold">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paginatedReport.map((student, i) => (
                <motion.tr
                  key={student.userId}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: i * 0.02 }}
                  className="border-b border-black/[0.04] dark:border-white/[0.04] last:border-0 hover:bg-[#F8F9FA] dark:hover:bg-[#111111] transition-colors align-middle"
                >
                  {/* Identity */}
                  <td className="px-4 py-4 min-w-[180px]">
                    <p className="font-mono text-xs font-bold uppercase text-black dark:text-white break-words">{student.name}</p>
                    <p className="font-mono text-[11px] text-black/40 dark:text-white/40 mt-0.5 break-all">{student.email}</p>
                    <span className="inline-block font-mono text-[9px] text-black/30 dark:text-white/30 uppercase tracking-widest mt-1">ID: {student.participantId}</span>
                    <div className="mt-1 flex flex-col">
                      <span className="font-mono text-[9px] text-black/50 dark:text-white/50 uppercase">{student.department}</span>
                      <span className="font-mono text-[8px] text-black/40 dark:text-white/40 uppercase">{student.year}</span>
                    </div>
                  </td>

                  {/* Assigned Volunteer */}
                  <td className="px-4 py-4 min-w-[120px]">
                    <p className="font-mono text-xs text-black/60 dark:text-white/60 uppercase break-words">{student.assignedVolunteerName}</p>
                  </td>

                  {/* Tasks */}
                  <td className="px-4 py-4 whitespace-nowrap">
                    <div className="font-mono text-xs space-y-1">
                      <div className="flex justify-between gap-4">
                        <span className="text-black/40 dark:text-white/40">SUBMITTED:</span>
                        <span className="font-bold text-black dark:text-white">{student.completedTasksCount}/{student.taskDaysTotal ?? (reportData?.totalTasks || 0)}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-black/40 dark:text-white/40">APPROVED:</span>
                        <span className={getConditionStyle(student.approvedTasksCount === (student.taskDaysTotal ?? reportData?.totalTasks))}>
                          {student.approvedTasksCount}/{student.taskDaysTotal ?? (reportData?.totalTasks || 0)}
                        </span>
                      </div>
                    </div>
                  </td>

                  {/* Quizzes */}
                  <td className="px-4 py-4 whitespace-nowrap">
                    <p className={`font-mono text-xs ${getConditionStyle(student.completedQuizzesCount === (student.quizDaysTotal ?? reportData?.totalQuizzes))}`}>
                      {student.completedQuizzesCount}/{student.quizDaysTotal ?? (reportData?.totalQuizzes || 0)} QUIZZES
                    </p>
                  </td>

                  {/* Attendance */}
                  <td className="px-4 py-4 whitespace-nowrap">
                    <p className={`font-mono text-xs ${getConditionStyle(!attendanceCriteriaEnabled || student.attendanceOk)}`}>
                      {student.completedAttendanceCount}/{student.attendanceDaysTotal ?? (reportData?.totalAttendanceDays || 0)} DAYS
                    </p>
                    <p className="font-mono text-[10px] mt-1 text-black/50 dark:text-white/50">
                      {student.attendancePercentage.toFixed(1)}%
                    </p>
                  </td>

                  {/* Total Points / Grade */}
                  <td className="px-4 py-4 whitespace-nowrap">
                    <p className="font-mono text-xs font-bold text-black dark:text-white" title="Raw all-time total, across all departments">
                      {student.totalPoints} <span className="text-[9px] font-mono text-black/40 dark:text-white/40 uppercase">PTS TOTAL</span>
                    </p>
                    <p className="font-mono text-[10px] mt-0.5 text-black/50 dark:text-white/50" title="Matches the student leaderboard — only counts the student's current department">
                      {student.departmentScore ?? student.totalPoints} <span className="text-[9px] uppercase">PTS DEPT</span>
                    </p>
                    <p className={`font-mono text-[10px] mt-1 ${getConditionStyle(!scoreCriteriaEnabled || student.scoreOk)}`}>
                      GRADE: {student.scorePercentage.toFixed(1)}%
                    </p>
                  </td>

                  {/* Refund Status */}
                  <td className="px-4 py-4 whitespace-nowrap">
                    <span className={`inline-block font-mono text-[8px] uppercase tracking-widest px-2 py-1 border rounded-full font-bold ${getEligibleBadgeStyle(student.isEligible)}`}>
                      {student.isEligible ? "REFUND_YES" : "REFUND_NO"}
                    </span>
                  </td>

                  {/* Details Trigger */}
                  <td className="px-4 py-4 whitespace-nowrap">
                    <button
                      onClick={() => {
                        setSelectedStudentId(student.userId);
                        setIsDrawerOpen(true);
                      }}
                      className="font-mono text-[9px] tracking-widest uppercase text-black/40 hover:text-black dark:text-white/40 dark:hover:text-white border border-black/10 dark:border-white/10 hover:border-black/20 dark:hover:border-white/20 px-2.5 py-1.5 rounded bg-black/[0.02] dark:bg-white/[0.02] transition-all cursor-pointer"
                    >
                      VIEW_GRADEBOOK
                    </button>
                  </td>
                </motion.tr>
              ))}

              {filteredReport.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-20 text-center">
                    <p className="font-mono text-[10px] tracking-widest text-black/20 dark:text-white/20 uppercase">
                      NO_STUDENTS_FOUND // REGISTRY_EMPTY_OR_FILTERS_TOO_STRICT
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-5 py-4 border-t border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111]">
            <p className="font-mono text-[9px] text-black/30 dark:text-white/30 tracking-widest uppercase">
              PAGE {currentPage} OF {totalPages} {"//"} SHOWING {filteredReport.length} NODES
            </p>
            <div className="flex gap-2">
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(p => p - 1)}
                className="font-mono text-[9px] uppercase tracking-wider px-4 py-2 rounded-lg border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-black dark:text-white"
              >
                PREVIOUS
              </button>
              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(p => p + 1)}
                className="font-mono text-[9px] uppercase tracking-wider px-4 py-2 rounded-lg border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-black dark:text-white"
              >
                NEXT
              </button>
            </div>
          </div>
        )}
      </div>

      </motion.div>

      {/* Student Details Drawer */}
      <StudentDrawer
        isOpen={isDrawerOpen}
        onClose={() => {
          setIsDrawerOpen(false);
          setSelectedStudentId(null);
        }}
        userId={selectedStudentId}
      />
    </>
  );
}
