"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { motion, AnimatePresence } from "framer-motion";
import { useState, useRef, useCallback } from "react";
import { attendancePointsForDay } from "../../../../convex/points";

// Simple fuzzy name matching - compares normalized names
function fuzzyMatch(name1, name2) {
  const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "").trim();
  const n1 = normalize(name1);
  const n2 = normalize(name2);
  if (n1 === n2) return 1.0;
  if (n1.includes(n2) || n2.includes(n1)) return 0.8;
  // Simple token-based matching
  const tokens1 = name1.toLowerCase().split(/\s+/);
  const tokens2 = name2.toLowerCase().split(/\s+/);
  const matches = tokens1.filter(t => tokens2.some(t2 => t2.includes(t) || t.includes(t2)));
  if (matches.length > 0) return 0.5 + (matches.length / Math.max(tokens1.length, tokens2.length)) * 0.3;
  return 0;
}

function findBestMatch(sheetName, students) {
  let bestScore = 0;
  let bestStudent = null;
  for (const s of students) {
    const nameScore = fuzzyMatch(sheetName, s.name || "");
    const emailScore = s.email ? fuzzyMatch(sheetName, s.email.split("@")[0]) * 0.7 : 0;
    const score = Math.max(nameScore, emailScore);
    if (score > bestScore && score >= 0.4) {
      bestScore = score;
      bestStudent = s;
    }
  }
  return bestStudent;
}

export default function AttendancePage() {
  const [activeTab, setActiveTab] = useState("overview");
  const weeks = useQuery(api.content.getWeeks) || [];
  const [selectedWeekId, setSelectedWeekId] = useState(null);
  const days = useQuery(api.content.getDays, { weekId: selectedWeekId || undefined }) || [];
  const [selectedDayId, setSelectedDayId] = useState(null);

  const attendanceData = useQuery(
    api.content.getAttendanceForDay,
    selectedDayId ? { dayId: selectedDayId } : "skip"
  );

  const currentUser = useQuery(api.users.current);
  const allUsers = useQuery(api.users.listUsers) || [];
  // Allow matching against all users (including admins/volunteers testing the feature)
  const students = allUsers;
  const markAttendance = useMutation(api.content.markAttendance);
  const markBulkAttendance = useMutation(api.content.markBulkAttendance);
  const updateDay = useMutation(api.content.updateDay);
  const recalculateAllPoints = useMutation(api.recalculatePoints.allPoints);

  const [enablingAttendance, setEnablingAttendance] = useState(false);
  const [enableError, setEnableError] = useState("");

  // Spreadsheet state
  const [sheetNames, setSheetNames] = useState([]);
  const [matchMap, setMatchMap] = useState({});
  const [uploadStep, setUploadStep] = useState("idle"); // idle | matched | submitting | done
  const [bulkError, setBulkError] = useState("");
  const [fileName, setFileName] = useState("");
  const fileRef = useRef(null);

  // Search states for overview tab
  const [searchTerm, setSearchTerm] = useState("");

  const handleWeekChange = (e) => {
    setSelectedWeekId(e.target.value || null);
    setSelectedDayId(null);
    setEnableError("");
  };

  const handleDayChange = (e) => {
    setSelectedDayId(e.target.value || null);
    setUploadStep("idle");
    setSheetNames([]);
    setMatchMap({});
    setEnableError("");
  };

  const handleFileUpload = useCallback(async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setBulkError("");

    try {
      const XLSX = (await import("xlsx"));
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });

      if (!rows || rows.length === 0) {
        setBulkError("Spreadsheet is empty.");
        return;
      }

      // Try to find name column (first row as headers or first column)
      const headers = rows[0].map(h => String(h || "").toLowerCase().trim());
      let nameColIdx = headers.findIndex(h => h === "name" || h === "student name" || h === "student_name" || h === "full name" || h === "fullname");

      let extractedNames;
      if (nameColIdx >= 0) {
        // Has header row — skip first row
        extractedNames = rows.slice(1).map(r => String(r[nameColIdx] || "").trim()).filter(Boolean);
      } else {
        // No recognizable header — treat first column as names, skip first row if it looks like a header
        const firstCellIsHeader = isNaN(Number(rows[0][0])) && String(rows[0][0]).length < 30;
        const startRow = firstCellIsHeader ? 1 : 0;
        extractedNames = rows.slice(startRow).map(r => String(r[0] || "").trim()).filter(Boolean);
      }

      if (extractedNames.length === 0) {
        setBulkError("No names found in the spreadsheet. Ensure there is a 'Name' column.");
        return;
      }

      setSheetNames(extractedNames);

      // Auto-match names to students
      const newMatchMap = {};
      for (const name of extractedNames) {
        const match = findBestMatch(name, students);
        if (match) {
          newMatchMap[name] = match.userId || match._id;
        }
      }
      setMatchMap(newMatchMap);
      setUploadStep("matched");
    } catch (err) {
      setBulkError("Failed to parse spreadsheet: " + (err.message || "Unknown error"));
    }
  }, [students]);

  const handleBulkSubmit = async () => {
    if (!selectedDayId) return;
    setUploadStep("submitting");
    setBulkError("");
    try {
      const userIds = [...new Set(Object.values(matchMap).filter(Boolean))];
      if (userIds.length === 0) {
        setBulkError("No students matched. Please match at least one student.");
        setUploadStep("matched");
        return;
      }
      await markBulkAttendance({ dayId: selectedDayId, userIds });
      setUploadStep("done");
    } catch (err) {
      setBulkError(err.message || "Failed to mark attendance.");
      setUploadStep("matched");
    }
  };

  const handleToggleAttendance = async (userId, currentStatus) => {
    if (!selectedDayId) return;
    try {
      await markAttendance({ userId, dayId: selectedDayId, marked: !currentStatus });
    } catch (err) {
      console.error(err);
    }
  };

  // Filtered attendance data
  const filteredAttendance = (attendanceData || []).filter(a => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (a.name || "").toLowerCase().includes(term) ||
      (a.email || "").toLowerCase().includes(term) ||
      (a.participantId || "").toLowerCase().includes(term);
  });

  const allDaysForUpload = days.filter(d => !d.deleted);
  const selectedDay = allDaysForUpload.find(d => d._id === selectedDayId) || null;

  const handleEnableAttendance = async () => {
    if (!selectedDay) return;
    setEnablingAttendance(true);
    setEnableError("");
    try {
      await updateDay({
        dayId: selectedDay._id,
        attendanceEnabled: true,
        attendancePoints: 5,
      });
      await recalculateAllPoints({});
    } catch (err) {
      setEnableError(err.message || "Failed to enable attendance points.");
    } finally {
      setEnablingAttendance(false);
    }
  };

  const markedCount = (attendanceData || []).filter(a => a.attendanceMarked).length;
  const totalCount = (attendanceData || []).length;

  const fieldClass = "border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-2.5 font-mono text-sm outline-none focus:border-black dark:focus:border-white transition-colors bg-white dark:bg-[#111111] text-black dark:text-white";

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto"
    >
      {/* Header */}
      <div className="mb-8">
        <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-2">SYSTEM_MODULE</p>
        <h1 className="text-3xl font-display font-black tracking-tighter uppercase text-black dark:text-white">Attendance.</h1>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-8 bg-black/[0.03] dark:bg-white/[0.03] rounded-lg p-1 border border-black/[0.06] dark:border-white/[0.06]">
        {[
          {
            key: "overview", label: "DAY_OVERVIEW", icon: (
              <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                <rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
                <path d="M5 8.5l2 2 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )
          },
          {
            key: "spreadsheet", label: "SPREADSHEET_UPLOAD", icon: (
              <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                <path d="M3 2h7l3 3v9a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                <path d="M5 9h6M5 11.5h4M10 2v3h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            )
          },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-md font-mono text-[10px] uppercase tracking-wider font-bold transition-all ${activeTab === tab.key
                ? "bg-black dark:bg-white text-white dark:text-black shadow-sm"
                : "text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5"
              }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* Day Selector (shared) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        <div>
          <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">SELECT_WEEK</label>
          <select value={selectedWeekId || ""} onChange={handleWeekChange} className={`w-full ${fieldClass}`}>
            <option value="">— Select a week —</option>
            {weeks.map(w => (
              <option key={w._id} value={w._id}>Week {w.order}: {w.title}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">SELECT_DAY</label>
          <select value={selectedDayId || ""} onChange={handleDayChange} className={`w-full ${fieldClass}`}>
            <option value="">— Select a day —</option>
            {allDaysForUpload.map(d => (
              <option key={d._id} value={d._id}>
                Day {d.order}: {d.title} • {d.attendanceEnabled ? `${attendancePointsForDay(d)} pts` : "Attendance OFF (0 pts)"}
              </option>
            ))}
          </select>
        </div>
      </div>

      {selectedDay && !selectedDay.attendanceEnabled && (
        <div className="mb-8 p-4 border border-amber-200 dark:border-amber-800/30 rounded-xl bg-amber-50/70 dark:bg-amber-900/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] font-bold tracking-[0.2em] text-amber-700 dark:text-amber-500 uppercase mb-1">
              ATTENDANCE_POINTS_DISABLED
            </p>
            <p className="font-mono text-xs text-amber-700/80 dark:text-amber-400/80">
              Attendance points are currently disabled for this day (0 pts will be awarded).
            </p>
          </div>
          {currentUser?.role === "admin" && (
            <button
              onClick={handleEnableAttendance}
              disabled={enablingAttendance}
              className="shrink-0 px-4 py-2.5 bg-amber-600 hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-black font-mono text-[10px] font-bold uppercase tracking-wider rounded-lg transition-colors disabled:opacity-50"
            >
              {enablingAttendance ? "ENABLING..." : "ENABLE_5_PTS_&_RECALCULATE"}
            </button>
          )}
        </div>
      )}

      {enableError && (
        <div className="mb-6 p-3 border border-red-200 dark:border-red-800/30 rounded-lg bg-red-50 dark:bg-red-900/10">
          <p className="font-mono text-[10px] text-red-600 dark:text-red-400 uppercase tracking-wider">{enableError}</p>
        </div>
      )}

      <AnimatePresence mode="wait">
        {activeTab === "overview" ? (
          <motion.div
            key="overview"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.3 }}
          >
            {!selectedDayId ? (
              <div className="py-20 text-center border border-dashed border-black/10 dark:border-white/10 rounded-xl">
                <svg className="w-8 h-8 mx-auto mb-4 text-black/15 dark:text-white/15" viewBox="0 0 16 16" fill="none">
                  <rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M5 8.5l2 2 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <p className="font-mono text-[10px] text-black/25 dark:text-white/25 uppercase tracking-widest">SELECT_A_DAY_WITH_ATTENDANCE_ENABLED</p>
              </div>
            ) : (
              <>
                {/* Stats */}
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-6">
                  <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-4 bg-[#F8F9FA] dark:bg-[#111111]">
                    <p className="font-mono text-[9px] tracking-[0.2em] text-black/30 dark:text-white/30 uppercase mb-1">TOTAL_STUDENTS</p>
                    <p className="font-display font-black text-2xl text-black dark:text-white">{totalCount}</p>
                  </div>
                  <div className="border border-green-200 dark:border-green-800/30 rounded-xl p-4 bg-green-50/50 dark:bg-green-900/10">
                    <p className="font-mono text-[9px] tracking-[0.2em] text-green-600/60 dark:text-green-500/60 uppercase mb-1">MARKED</p>
                    <p className="font-display font-black text-2xl text-green-700 dark:text-green-500">{markedCount}</p>
                  </div>
                  <div className="border border-amber-200 dark:border-amber-800/30 rounded-xl p-4 bg-amber-50/50 dark:bg-amber-900/10">
                    <p className="font-mono text-[9px] tracking-[0.2em] text-amber-600/60 dark:text-amber-500/60 uppercase mb-1">PENDING</p>
                    <p className="font-display font-black text-2xl text-amber-700 dark:text-amber-500">{totalCount - markedCount}</p>
                  </div>
                </div>

                {/* Search */}
                <div className="mb-4">
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search by name, email, or ID..."
                    className={`w-full ${fieldClass} placeholder:text-black/20 dark:placeholder:text-white/20`}
                  />
                </div>

                {/* Table */}
                <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-[#F8F9FA] dark:bg-[#111111] border-b border-black/[0.06] dark:border-white/[0.06]">
                          <th className="text-left font-mono text-[9px] tracking-[0.2em] text-black/30 dark:text-white/30 uppercase px-4 py-3">STUDENT</th>
                          <th className="text-left font-mono text-[9px] tracking-[0.2em] text-black/30 dark:text-white/30 uppercase px-4 py-3 hidden md:table-cell">EMAIL</th>
                          <th className="text-left font-mono text-[9px] tracking-[0.2em] text-black/30 dark:text-white/30 uppercase px-4 py-3 hidden lg:table-cell">FEEDBACK</th>
                          <th className="text-center font-mono text-[9px] tracking-[0.2em] text-black/30 dark:text-white/30 uppercase px-4 py-3">STATUS</th>
                          <th className="text-center font-mono text-[9px] tracking-[0.2em] text-black/30 dark:text-white/30 uppercase px-4 py-3">ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredAttendance.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="text-center py-10">
                              <p className="font-mono text-[10px] text-black/25 dark:text-white/25 uppercase tracking-widest">NO_STUDENTS_FOUND</p>
                            </td>
                          </tr>
                        ) : (
                          filteredAttendance.map((a) => (
                            <tr key={a.userId} className="border-b border-black/[0.04] dark:border-white/[0.04] hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors">
                              <td className="px-4 py-3">
                                <div>
                                  <p className="font-mono text-sm font-bold text-black dark:text-white">{a.name}</p>
                                  <p className="font-mono text-[9px] text-black/30 dark:text-white/30">{a.participantId}</p>
                                </div>
                              </td>
                              <td className="px-4 py-3 hidden md:table-cell">
                                <p className="font-mono text-xs text-black/50 dark:text-white/50">{a.email}</p>
                              </td>
                              <td className="px-4 py-3 hidden lg:table-cell">
                                <p className="font-mono text-xs text-black/50 dark:text-white/50 max-w-[200px] truncate">
                                  {a.feedbackResponse || "—"}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-center">
                                {a.attendanceMarked ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-green-200 dark:border-green-800/30 bg-green-50 dark:bg-green-900/10 font-mono text-[9px] font-bold uppercase tracking-wider text-green-700 dark:text-green-500">
                                    <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none">
                                      <path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                    MARKED
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-amber-200 dark:border-amber-800/30 bg-amber-50 dark:bg-amber-900/10 font-mono text-[9px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-500">
                                    <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none">
                                      <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
                                      <path d="M8 4.5v4l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                    PENDING
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-center">
                                <button
                                  onClick={() => handleToggleAttendance(a.userId, a.attendanceMarked)}
                                  className={`font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded-lg border transition-all ${a.attendanceMarked
                                      ? "border-red-200 dark:border-red-800/30 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                                      : "border-green-200 dark:border-green-800/30 text-green-600 dark:text-green-500 hover:bg-green-50 dark:hover:bg-green-900/20"
                                    }`}
                                >
                                  {a.attendanceMarked ? "UNMARK" : "MARK"}
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="spreadsheet"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.3 }}
          >
            {!selectedDayId ? (
              <div className="py-20 text-center border border-dashed border-black/10 dark:border-white/10 rounded-xl">
                <svg className="w-8 h-8 mx-auto mb-4 text-black/15 dark:text-white/15" viewBox="0 0 16 16" fill="none">
                  <path d="M3 2h7l3 3v9a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                  <path d="M5 9h6M5 11.5h4M10 2v3h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <p className="font-mono text-[10px] text-black/25 dark:text-white/25 uppercase tracking-widest">SELECT_A_DAY_TO_UPLOAD_SPREADSHEET</p>
              </div>
            ) : uploadStep === "idle" ? (
              <div className="border border-dashed border-black/[0.15] dark:border-white/[0.15] rounded-xl p-12 text-center hover:border-blue-500/40 transition-colors">
                <input
                  type="file"
                  ref={fileRef}
                  onChange={handleFileUpload}
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                />
                <svg className="w-12 h-12 mx-auto mb-4 text-black/15 dark:text-white/15" viewBox="0 0 24 24" fill="none">
                  <path d="M4 14v4a2 2 0 002 2h12a2 2 0 002-2v-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M12 4v10M8 8l4-4 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <p className="font-mono text-sm text-black/50 dark:text-white/50 mb-2">Drag & drop or click to upload</p>
                <p className="font-mono text-[10px] text-black/30 dark:text-white/30 uppercase tracking-wider mb-6">SUPPORTS .CSV, .XLSX, .XLS</p>
                <button
                  onClick={() => fileRef.current?.click()}
                  className="px-6 py-3 bg-black dark:bg-white text-white dark:text-black font-mono text-[10px] uppercase tracking-wider rounded-lg hover:bg-black/80 dark:hover:bg-white/80 transition-colors"
                >
                  CHOOSE_FILE
                </button>
                {bulkError && (
                  <p className="font-mono text-[10px] text-red-500 uppercase tracking-wider mt-4">{bulkError}</p>
                )}
              </div>
            ) : uploadStep === "done" ? (
              <div className="border border-green-200 dark:border-green-800/30 rounded-xl p-12 text-center bg-green-50/50 dark:bg-green-900/10">
                <svg className="w-12 h-12 mx-auto mb-4 text-green-600 dark:text-green-500" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M5 8.5l2 2 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <p className="font-mono text-sm font-bold text-green-700 dark:text-green-500 uppercase mb-2">ATTENDANCE_MARKED_SUCCESSFULLY</p>
                <p className="font-mono text-xs text-green-600/70 dark:text-green-500/70 mb-6">
                  {Object.values(matchMap).filter(Boolean).length} students have been marked present.
                </p>
                <button
                  onClick={() => { setUploadStep("idle"); setSheetNames([]); setMatchMap({}); setFileName(""); }}
                  className="px-6 py-3 border border-green-200 dark:border-green-800/30 text-green-700 dark:text-green-500 font-mono text-[10px] uppercase tracking-wider rounded-lg hover:bg-green-100 dark:hover:bg-green-900/20 transition-colors"
                >
                  UPLOAD_ANOTHER
                </button>
              </div>
            ) : (
              <>
                {/* File info */}
                <div className="flex items-center justify-between mb-6 p-4 border border-black/[0.06] dark:border-white/[0.06] rounded-xl bg-[#F8F9FA] dark:bg-[#111111]">
                  <div className="flex items-center gap-3">
                    <svg className="w-5 h-5 text-black/30 dark:text-white/30" viewBox="0 0 16 16" fill="none">
                      <path d="M3 2h7l3 3v9a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                      <path d="M10 2v3h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                    <div>
                      <p className="font-mono text-sm font-bold text-black dark:text-white">{fileName}</p>
                      <p className="font-mono text-[9px] text-black/30 dark:text-white/30 uppercase">{sheetNames.length} names extracted</p>
                    </div>
                  </div>
                  <button
                    onClick={() => { setUploadStep("idle"); setSheetNames([]); setMatchMap({}); setFileName(""); }}
                    className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/10 dark:border-white/10 text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-all"
                  >
                    CHANGE_FILE
                  </button>
                </div>

                {bulkError && (
                  <div className="mb-4 p-3 border border-red-200 dark:border-red-800/30 rounded-lg bg-red-50 dark:bg-red-900/10">
                    <p className="font-mono text-[10px] text-red-600 dark:text-red-400 uppercase tracking-wider">{bulkError}</p>
                  </div>
                )}

                {/* Matching Screen */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left: Name matching list */}
                  <div className="lg:col-span-2 border border-black/[0.06] dark:border-white/[0.06] rounded-xl overflow-hidden">
                    <div className="bg-[#F8F9FA] dark:bg-[#111111] px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.06]">
                      <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">NAME_MATCHING</p>
                    </div>
                    <div className="max-h-[500px] overflow-y-auto">
                      {sheetNames.map((name, idx) => {
                        const matched = matchMap[name];
                        const matchedStudent = matched ? students.find(s => (s._id) === matched) : null;
                        return (
                          <div key={idx} className="flex items-center gap-4 px-4 py-3 border-b border-black/[0.04] dark:border-white/[0.04] last:border-0 hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors">
                            <div className="flex-1 min-w-0">
                              <p className="font-mono text-sm font-bold text-black dark:text-white truncate">{name}</p>
                              <p className="font-mono text-[9px] text-black/30 dark:text-white/30 uppercase">FROM_SPREADSHEET</p>
                            </div>
                            <svg className="w-4 h-4 text-black/20 dark:text-white/20 shrink-0" viewBox="0 0 16 16" fill="none">
                              <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            <div className="flex-1 min-w-0">
                              <select
                                value={matched || ""}
                                onChange={(e) => setMatchMap(prev => ({ ...prev, [name]: e.target.value || null }))}
                                className={`w-full font-mono text-xs py-2 px-3 rounded-lg border transition-colors ${matched
                                    ? "border-green-200 dark:border-green-800/30 bg-green-50 dark:bg-green-900/10 text-green-700 dark:text-green-500"
                                    : "border-amber-200 dark:border-amber-800/30 bg-amber-50 dark:bg-amber-900/10 text-amber-700 dark:text-amber-500"
                                  }`}
                              >
                                <option value="">— No match —</option>
                                {students.map(s => (
                                  <option key={s._id} value={s._id}>
                                    {s.name || s.email} {s.participantId ? `(${s.participantId})` : ""}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: Already marked sidebar */}
                  <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl overflow-hidden">
                    <div className="bg-[#F8F9FA] dark:bg-[#111111] px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.06]">
                      <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">ALREADY_MARKED</p>
                    </div>
                    <div className="max-h-[400px] overflow-y-auto p-2">
                      {(attendanceData || []).filter(a => a.attendanceMarked).length === 0 ? (
                        <div className="py-8 text-center">
                          <p className="font-mono text-[10px] text-black/25 dark:text-white/25 uppercase tracking-widest">NO_ATTENDANCE_YET</p>
                        </div>
                      ) : (
                        (attendanceData || []).filter(a => a.attendanceMarked).map(a => (
                          <div key={a.userId} className="flex items-center gap-2 p-2.5 rounded-lg mb-1 bg-green-50/50 dark:bg-green-900/10 border border-green-200/50 dark:border-green-800/20">
                            <svg className="w-3.5 h-3.5 text-green-600 dark:text-green-500 shrink-0" viewBox="0 0 16 16" fill="none">
                              <path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            <div className="min-w-0 flex-1">
                              <p className="font-mono text-[10px] font-bold text-green-700 dark:text-green-500 truncate">{a.name}</p>
                            </div>
                            <button disabled className="font-mono text-[8px] uppercase tracking-wider px-2 py-1 rounded border border-green-200/50 dark:border-green-800/20 text-green-600/50 dark:text-green-500/50 opacity-50 cursor-not-allowed">
                              MARKED
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Submit button */}
                <div className="mt-6 flex justify-end">
                  <button
                    onClick={handleBulkSubmit}
                    disabled={uploadStep === "submitting" || Object.values(matchMap).filter(Boolean).length === 0}
                    className="px-8 py-3 bg-black dark:bg-white text-white dark:text-black font-mono text-[10px] uppercase tracking-wider rounded-lg hover:bg-black/80 dark:hover:bg-white/80 transition-colors disabled:opacity-50 flex items-center gap-2"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                      <path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {uploadStep === "submitting" ? "MARKING..." : `CONFIRM_&_MARK_ATTENDANCE (${Object.values(matchMap).filter(Boolean).length})`}
                  </button>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
