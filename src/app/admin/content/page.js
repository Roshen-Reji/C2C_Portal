"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, Reorder } from "framer-motion";
import DayEditor from "./DayEditor";
import WeekEditor from "./WeekEditor";
import { getDayDeadlineState } from "../../../../convex/deadlines";

/**
 * Purpose:
 *   Admin curriculum management page. Creates/deletes weeks, selects
 *   weeks to view their days, and opens the DayEditor for a selected day.
 *   Volunteers are redirected to /admin/submissions.
 */
function ContentPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dayIdParam = searchParams.get("dayId");
  const currentUser = useQuery(api.users.current);
  const isVolunteer = currentUser && currentUser.role === "volunteer";

  const weeks = useQuery(api.content.getWeeks) || [];
  const createWeek = useMutation(api.content.createWeek);
  const createDay = useMutation(api.content.createDay);
  const deleteWeek = useMutation(api.content.deleteWeek);

  const [newWeekTitle, setNewWeekTitle] = useState("");
  const [selectedWeek, setSelectedWeek] = useState(null);
  const [editingDayId, setEditingDayId] = useState(null);
  const [editingWeekId, setEditingWeekId] = useState(null);
  const [selectedDepartmentFilter, setSelectedDepartmentFilter] = useState("ALL");
  const [selectedYearFilter, setSelectedYearFilter] = useState("ALL");
  const [selectedCodingFilter, setSelectedCodingFilter] = useState("ALL");
  const [now] = useState(() => Date.now());
  
  const targetDay = useQuery(api.content.getDay, dayIdParam ? { dayId: dayIdParam } : "skip");

  useEffect(() => {
    if (isVolunteer) {
      router.push("/admin/submissions");
    }
  }, [isVolunteer, router]);

  // Syncs editor selection from the ?dayId= URL param once the referenced
  // day loads from Convex — an external-system sync, not a render-derived value.
  useEffect(() => {
    if (targetDay && dayIdParam) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedWeek(targetDay.weekId);
      setEditingDayId(targetDay._id);
    }
  }, [targetDay, dayIdParam]);
  
  const rawDays = useQuery(api.content.getDays, { weekId: selectedWeek === null ? undefined : selectedWeek });
  const days = rawDays || [];
  const reorderDays = useMutation(api.content.reorderDays);

  const [localDays, setLocalDays] = useState([]);
  
  // Seeds a locally-mutable copy of the days list (for drag-and-drop
  // reordering) whenever the underlying Convex query result changes.
  useEffect(() => {
    if (rawDays) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLocalDays([...rawDays].sort((a,b) => (a.order || 0) - (b.order || 0)));
    } else {
      setLocalDays([]);
    }
  }, [rawDays]);


  const handleCreateWeek = async (e) => {
    e.preventDefault();
    if (!newWeekTitle.trim()) return;
    try {
      await createWeek({ title: newWeekTitle, status: "active", order: weeks.length + 1 });
      setNewWeekTitle("");
    } catch (err) {
      alert("Failed to create week: " + err.message);
    }
  };

  const handleCreateDay = async () => {
    if (!selectedWeek) return;
    try {
      const isSpecificDept = ["CSE", "EC", "EEE"].includes(selectedDepartmentFilter);
      const isSpecificYear = ["1st Year", "2nd Year", "3rd Year", "4th Year"].includes(selectedYearFilter);
      const isSpecificCoding = ["beginner", "intermediate", "advanced"].includes(selectedCodingFilter);
      
      const filteredCount = localDays.filter(day => {
        if (selectedDepartmentFilter === "GLOBAL" || selectedYearFilter === "GLOBAL" || selectedCodingFilter === "GLOBAL") {
          return (!day.targetDepartments?.length && !day.targetYears?.length && !day.targetCodingLevels?.length);
        }
        let matchDept = true;
        let matchYear = true;
        let matchCoding = true;
        if (isSpecificDept) matchDept = day.targetDepartments?.includes(selectedDepartmentFilter);
        if (isSpecificYear) matchYear = day.targetYears?.includes(selectedYearFilter);
        if (isSpecificCoding) matchCoding = day.targetCodingLevels?.includes(selectedCodingFilter);
        return matchDept && matchYear && matchCoding;
      }).length;
      
      await createDay({ 
        weekId: selectedWeek, 
        title: "New Day", 
        order: filteredCount + 1,
        targetDepartments: isSpecificDept ? [selectedDepartmentFilter] : undefined,
        targetYears: isSpecificYear ? [selectedYearFilter] : undefined,
        targetCodingLevels: isSpecificCoding ? [selectedCodingFilter] : undefined,
      });
    } catch (err) {
      alert("Failed to create day: " + err.message);
    }
  };

  if (currentUser === undefined || isVolunteer) {
    return null;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto"
    >
      {/* Header */}
      <div className="border-b border-black/[0.06] dark:border-white/[0.06] pb-8 mb-10">
        <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-3">ADMIN // CURRICULUM_MANAGER</p>
        <h1 className="text-4xl font-display font-black tracking-tighter uppercase text-black dark:text-white">Curriculum.</h1>
        <p className="text-black/40 dark:text-white/40 mt-2 font-mono text-xs tracking-wider uppercase">
          {weeks.length} WEEK_CLUSTERS · SELECT TO MANAGE DAYS
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        
        {/* ── WEEKS ── */}
        <div>
          <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-4">WEEK_CLUSTERS</p>

          {/* Create week form */}
          <form onSubmit={handleCreateWeek} className="flex gap-2 mb-6">
            <input
              type="text"
              value={newWeekTitle}
              onChange={(e) => setNewWeekTitle(e.target.value)}
              placeholder="Week title e.g. Week 1 — Foundations"
              required
              className="flex-1 border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-2.5 font-mono text-sm outline-none focus:border-black dark:focus:border-white transition-colors bg-white dark:bg-[#0a0a0a] text-black dark:text-white placeholder:text-black/20 dark:placeholder:text-white/20"
            />
            <button
              type="submit"
              className="bg-black dark:bg-white text-white dark:text-black px-4 py-2.5 rounded-lg font-mono text-[10px] uppercase tracking-wider hover:bg-black/80 dark:hover:bg-white/80 transition-colors flex items-center gap-2 shrink-0"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                <path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
              ADD
            </button>
          </form>

          <div className="space-y-2">
            {weeks.map((week, i) => (
              <div
                key={week._id}
                className={`p-4 rounded-xl border transition-all flex justify-between items-center group cursor-pointer ${
                  selectedWeek === week._id
                    ? "bg-black dark:bg-white border-black dark:border-white"
                    : "bg-[#F8F9FA] dark:bg-[#111111] border-black/[0.06] dark:border-white/[0.06] hover:border-black/20 dark:hover:border-white/20"
                }`}
                onClick={() => { 
                  setSelectedWeek(week._id); 
                  setEditingDayId(null); 
                  setEditingWeekId(null); 
                }}
              >
                <div>
                  <p className={`font-mono text-[9px] tracking-[0.2em] uppercase mb-0.5 ${selectedWeek === week._id ? "text-white/50 dark:text-black/50" : "text-black/30 dark:text-white/30"}`}>
                    CLUSTER_{String(i + 1).padStart(2, "0")}
                  </p>
                  <p className={`font-mono text-sm font-bold uppercase tracking-wider ${selectedWeek === week._id ? "text-white dark:text-black" : "text-black dark:text-white"}`}>
                    {week.title}
                  </p>
                  <p className={`font-mono text-[9px] uppercase mt-0.5 ${selectedWeek === week._id ? "text-white/40 dark:text-black/40" : "text-black/30 dark:text-white/30"}`}>
                    STATUS: {week.status?.toUpperCase()}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedWeek(week._id);
                      setEditingWeekId(week._id);
                      setEditingDayId(null);
                    }}
                    className={`font-mono text-[9px] uppercase tracking-wider px-2.5 py-1.5 rounded border transition-all opacity-0 group-hover:opacity-100 ${
                      selectedWeek === week._id 
                        ? "border-white/20 dark:border-black/20 hover:bg-white/10 dark:hover:bg-black/10 text-white/80 dark:text-black/80" 
                        : "border-black/[0.08] dark:border-white/[0.08] hover:bg-black dark:hover:bg-white text-black/60 dark:text-white/60 hover:text-white dark:hover:text-black"
                    }`}
                  >
                    EDIT
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm("Delete this week and all its days?")) {
                        deleteWeek({ weekId: week._id });
                        if (selectedWeek === week._id) setSelectedWeek(null);
                      }
                    }}
                    className={`p-2 rounded-lg transition-colors opacity-0 group-hover:opacity-100 ${
                      selectedWeek === week._id ? "hover:bg-white/10 dark:hover:bg-black/10 text-white/60 dark:text-black/60 hover:text-white dark:hover:text-black" : "hover:bg-red-50 dark:hover:bg-red-900/30 text-black/30 dark:text-white/30 hover:text-red-600 dark:hover:text-red-400"
                    }`}
                  >
                    <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                      <path d="M3 4h10M6 4V2h4v2M6 7v5M10 7v5M4 4l.5 9h7l.5-9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </button>
                </div>
              </div>
            ))}
            {weeks.length === 0 && (
              <div className="py-10 text-center border border-dashed border-black/10 dark:border-white/10 rounded-xl">
                <p className="font-mono text-[10px] tracking-widest text-black/25 dark:text-white/25 uppercase">NO_CLUSTERS // CREATE ABOVE</p>
              </div>
            )}
          </div>
        </div>

        {/* ── DAYS ── */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-4">
              <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">DAY_NODES</p>
              {selectedWeek && !editingDayId && (
                <div className="flex flex-wrap gap-4">
                  <div className="flex gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-lg">
                    {["ALL", "GLOBAL", "CSE", "EC", "EEE"].map(f => (
                      <button
                        key={f}
                        onClick={() => setSelectedDepartmentFilter(f)}
                        className={`font-mono text-[9px] uppercase px-2.5 py-1 rounded transition-colors ${
                          selectedDepartmentFilter === f 
                            ? "bg-black text-white dark:bg-white dark:text-black shadow-sm" 
                            : "text-black/50 dark:text-white/50 hover:bg-black/10 dark:hover:bg-white/10"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-lg">
                    {["ALL", "1st Year", "2nd Year", "3rd Year", "4th Year"].map(f => (
                      <button
                        key={f}
                        onClick={() => setSelectedYearFilter(f)}
                        className={`font-mono text-[9px] uppercase px-2.5 py-1 rounded transition-colors ${
                          selectedYearFilter === f 
                            ? "bg-black text-white dark:bg-white dark:text-black shadow-sm" 
                            : "text-black/50 dark:text-white/50 hover:bg-black/10 dark:hover:bg-white/10"
                        }`}
                      >
                        {f === "ALL" ? "ALL YEARS" : f}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-lg">
                    {["ALL", "beginner", "intermediate", "advanced"].map(f => (
                      <button
                        key={f}
                        onClick={() => setSelectedCodingFilter(f)}
                        className={`font-mono text-[9px] uppercase px-2.5 py-1 rounded transition-colors ${
                          selectedCodingFilter === f 
                            ? "bg-black text-white dark:bg-white dark:text-black shadow-sm" 
                            : "text-black/50 dark:text-white/50 hover:bg-black/10 dark:hover:bg-white/10"
                        }`}
                      >
                        {f === "ALL" ? "ALL LEVELS" : f}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {selectedWeek && !editingDayId && (
              <button
                onClick={handleCreateDay}
                className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider px-3 py-2 rounded-lg border border-black/[0.12] dark:border-white/[0.12] hover:bg-black dark:hover:bg-white hover:text-white dark:hover:text-black hover:border-black dark:hover:border-white transition-all"
              >
                <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none">
                  <path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
                ADD_DAY
              </button>
            )}
          </div>

          {!selectedWeek ? (
            <div className="py-16 text-center border border-dashed border-black/10 dark:border-white/10 rounded-xl">
              <p className="font-mono text-[10px] tracking-widest text-black/25 dark:text-white/25 uppercase">SELECT_CLUSTER // TO VIEW DAYS</p>
            </div>
          ) : editingWeekId ? (
            <WeekEditor weekId={editingWeekId} onClose={() => setEditingWeekId(null)} />
          ) : editingDayId ? (
            <DayEditor dayId={editingDayId} onClose={() => { setEditingDayId(null); router.replace("/admin/content"); }} />
          ) : (
            <div className="space-y-2">
              {localDays.filter(day => {
                if (selectedDepartmentFilter === "GLOBAL" || selectedYearFilter === "GLOBAL" || selectedCodingFilter === "GLOBAL") {
                  return (!day.targetDepartments?.length && !day.targetYears?.length && !day.targetCodingLevels?.length);
                }
                let matchDept = true;
                let matchYear = true;
                let matchCoding = true;
                if (selectedDepartmentFilter !== "ALL") matchDept = day.targetDepartments?.includes(selectedDepartmentFilter);
                if (selectedYearFilter !== "ALL") matchYear = day.targetYears?.includes(selectedYearFilter);
                if (selectedCodingFilter !== "ALL") matchCoding = day.targetCodingLevels?.includes(selectedCodingFilter);
                return matchDept && matchYear && matchCoding;
              }).map((day, idx) => {
                const { isLockedAfter, isLateGrace, effectiveLockAt } = getDayDeadlineState(day, now);
                return (
                <div
                  key={day._id}
                  className="p-4 rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111] flex justify-between items-center group hover:border-black/20 dark:hover:border-white/20 transition-all relative bg-white dark:bg-[#0a0a0a]"
                >
                  <div className="flex items-center gap-4">
                    <div>
                      <p className="font-mono text-[9px] tracking-[0.2em] text-black/30 dark:text-white/30 uppercase mb-0.5">
                        DAY_{String(day.order).padStart(2, "0")}
                      </p>
                      <p className="font-mono text-sm font-bold text-black dark:text-white uppercase tracking-wider">{day.title}</p>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {(!day.targetDepartments?.length && !day.targetYears?.length && !day.targetCodingLevels?.length) && (
                          <span className="px-1.5 py-0.5 bg-green-500/10 text-green-600 dark:text-green-400 border border-green-500/20 text-[8px] font-mono rounded uppercase tracking-widest">GLOBAL</span>
                        )}
                        {day.targetDepartments?.map(d => (
                          <span key={d} className="px-1.5 py-0.5 bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 text-[8px] font-mono rounded uppercase tracking-widest">{d}</span>
                        ))}
                        {day.targetYears?.map(y => (
                          <span key={y} className="px-1.5 py-0.5 bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 text-[8px] font-mono rounded uppercase tracking-widest">{y}</span>
                        ))}
                        {day.targetCodingLevels?.map(l => (
                          <span key={l} className="px-1.5 py-0.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[8px] font-mono rounded uppercase tracking-widest">{l}</span>
                        ))}
                        {effectiveLockAt && (
                          <span className={`px-1.5 py-0.5 border text-[8px] font-mono rounded uppercase tracking-widest ${
                            isLockedAfter
                              ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20"
                              : isLateGrace
                              ? "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20"
                              : "bg-black/5 dark:bg-white/5 text-black/50 dark:text-white/50 border-black/10 dark:border-white/10"
                          }`}>
                            {isLockedAfter ? "CLOSED" : isLateGrace ? "LATE" : "DUE"}: {new Date(effectiveLockAt).toLocaleDateString('en-GB')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => setEditingDayId(day._id)}
                    className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/[0.08] dark:border-white/[0.08] hover:bg-black dark:hover:bg-white hover:text-white dark:hover:text-black hover:border-black dark:hover:border-white transition-all opacity-0 group-hover:opacity-100"
                  >
                    EDIT
                  </button>
                </div>
                );
              })}
              {days.length === 0 && (
                <div className="py-10 text-center border border-dashed border-black/10 dark:border-white/10 rounded-xl">
                  <p className="font-mono text-[10px] tracking-widest text-black/25 dark:text-white/25 uppercase">NO_DAYS // ADD ABOVE</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export default function ContentPage() {
  return (
    <Suspense fallback={null}>
      <ContentPageContent />
    </Suspense>
  );
}
