"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import Link from "next/link";
import { Skeleton } from "../../../components/ui/skeleton";
import { motion, AnimatePresence } from "framer-motion";
import LinkifiedText from "@/components/LinkifiedText";
import { useState } from "react";

const CODING_LEVELS = [
  { id: "beginner", label: "Beginner" },
  { id: "intermediate", label: "Intermediate" },
  { id: "advanced", label: "Advanced" },
];

export default function RoadmapPage() {
  const user = useQuery(api.users.current);
  const weeks = useQuery(api.content.getWeeks);
  const updateProfile = useMutation(api.users.updateProfile);
  const lockCodingLevel = useMutation(api.coding.lockMyCodingDifficulty);

  const [selectedDept, setSelectedDept] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  const [selectedLevel, setSelectedLevel] = useState("");
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  // Lazy initializer runs once on mount (outside the render body itself),
  // which satisfies react-hooks/purity while still giving an approximate
  // "now" for unlock-time comparisons, matching prior behavior.
  const [now] = useState(() => Date.now());

  const isStudent = user && (!user.role || user.role === "student");
  const needsDeptYear = isStudent && (!user.department || !user.year);
  // Coding level works like year: it decides which days show up, so it is
  // asked once here, before the roadmap is shown.
  const needsCodingLevel = isStudent && !user.codingDifficulty;
  const needsProfileSetup = needsDeptYear || needsCodingLevel;
  
  const isBrowsing = user && (
    (user.viewingDepartment && user.viewingDepartment !== user.department) || 
    (user.viewingYear && user.viewingYear !== user.year) ||
    (user.viewingCodingLevel && user.viewingCodingLevel !== user.codingDifficulty)
  );

  const setupComplete =
    (!needsDeptYear || (selectedDept && selectedYear)) &&
    (!needsCodingLevel || selectedLevel);

  const handleSaveSetup = async () => {
    if (!setupComplete) return;
    setIsSavingProfile(true);
    try {
      if (needsDeptYear) {
        await updateProfile({ department: selectedDept, year: selectedYear });
      }
      if (needsCodingLevel) {
        await lockCodingLevel({ difficulty: selectedLevel });
      }
    } catch (err) {
      console.error(err);
      alert("Failed to save profile. Please try again.");
    } finally {
      setIsSavingProfile(false);
    }
  };

  if (weeks === undefined || user === undefined) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 pt-10">
        <Skeleton className="h-8 w-1/3 bg-black/5" />
        <Skeleton className="h-48 w-full rounded-xl bg-black/5" />
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-4xl mx-auto pb-24 relative"
    >
      <AnimatePresence>
        {needsProfileSetup && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 z-50 flex items-start justify-center pt-24 bg-white/80 dark:bg-[#0a0a0a]/80 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className="w-full max-w-md bg-white dark:bg-[#111111] border border-black/10 dark:border-white/10 p-8 rounded-2xl shadow-2xl"
            >
              <h2 className="font-display font-black text-2xl uppercase mb-2 text-black dark:text-white">Welcome!</h2>
              <p className="font-mono text-xs text-black/60 dark:text-white/60 mb-8">
                {needsDeptYear
                  ? "Please select your department, year and coding level to personalize your roadmap and get access to your specific tasks and questions."
                  : "Please select your coding level. You'll only see the coding days for this level."}
              </p>
              
              <div className="space-y-6">
                {needsDeptYear && (<>
                <div>
                  <label className="block font-mono text-[10px] tracking-widest uppercase text-black/50 dark:text-white/50 mb-3">Department</label>
                  <div className="grid grid-cols-3 gap-2">
                    {["CSE", "EC", "EEE"].map(dept => (
                      <button
                        key={dept}
                        onClick={() => setSelectedDept(dept)}
                        className={`font-mono text-xs uppercase py-3 rounded-lg border transition-colors ${
                          selectedDept === dept 
                            ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" 
                            : "border-black/10 text-black/60 hover:bg-black/5 dark:border-white/10 dark:text-white/60 dark:hover:bg-white/5"
                        }`}
                      >
                        {dept}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-mono text-[10px] tracking-widest uppercase text-black/50 dark:text-white/50 mb-3">Year</label>
                  <div className="grid grid-cols-2 gap-2">
                    {["1st Year", "2nd Year", "3rd Year", "4th Year"].map(yr => (
                      <button
                        key={yr}
                        onClick={() => setSelectedYear(yr)}
                        className={`font-mono text-xs uppercase py-3 rounded-lg border transition-colors ${
                          selectedYear === yr 
                            ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" 
                            : "border-black/10 text-black/60 hover:bg-black/5 dark:border-white/10 dark:text-white/60 dark:hover:bg-white/5"
                        }`}
                      >
                        {yr}
                      </button>
                    ))}
                  </div>
                </div>
                </>)}

                {needsCodingLevel && (
                  <div>
                    <label className="block font-mono text-[10px] tracking-widest uppercase text-black/50 dark:text-white/50 mb-3">Coding Level</label>
                    <div className="grid grid-cols-3 gap-2">
                      {CODING_LEVELS.map(level => (
                        <button
                          key={level.id}
                          onClick={() => setSelectedLevel(level.id)}
                          className={`font-mono text-xs uppercase py-3 rounded-lg border transition-colors ${
                            selectedLevel === level.id
                              ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black"
                              : "border-black/10 text-black/60 hover:bg-black/5 dark:border-white/10 dark:text-white/60 dark:hover:bg-white/5"
                          }`}
                        >
                          {level.label}
                        </button>
                      ))}
                    </div>
                    <p className="font-mono text-[10px] text-black/40 dark:text-white/40 mt-2">
                      This is permanent. Ask an admin if you need it changed later.
                    </p>
                  </div>
                )}
              </div>

              <button
                onClick={handleSaveSetup}
                disabled={!setupComplete || isSavingProfile}
                className="w-full mt-8 bg-black dark:bg-white text-white dark:text-black font-mono text-xs uppercase tracking-wider py-4 rounded-xl hover:opacity-80 transition-opacity disabled:opacity-50"
              >
                {isSavingProfile ? "SAVING..." : "SAVE_&_CONTINUE"}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className={needsProfileSetup ? "pointer-events-none opacity-20 filter blur-sm transition-all" : "transition-all"}>
        {/* Header */}
        <div className="border-b border-black/[0.06] dark:border-white/[0.06] pb-8 mb-16">
          <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-3 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
            COGNITION_MAP // ACTIVATED
          </p>
          <h1 className="text-4xl font-display font-black tracking-tighter uppercase text-black dark:text-white">
            Bootcamp Roadmap.
          </h1>
          <p className="text-black/40 dark:text-white/40 mt-2 font-mono text-xs tracking-wider uppercase">
            {weeks.length} WEEK_CLUSTERS LOADED // SEQUENTIAL_MODE
            {!needsProfileSetup && (isBrowsing ? ` // TARGET: ${user.viewingDepartment || user.department} ${user.viewingYear || user.year} (BROWSING)` : (user?.department ? ` // TARGET: ${user.department} ${user.year}` : ""))}
            {!needsProfileSetup && user?.codingDifficulty && ` // CODING: ${user.viewingCodingLevel && user.viewingCodingLevel !== user.codingDifficulty ? `${user.viewingCodingLevel} (BROWSING)` : user.codingDifficulty}`}
          </p>
          {isBrowsing && (
            <div className="mt-4 p-3 rounded-lg border border-blue-500/30 bg-blue-500/10 flex items-center gap-3 w-fit">
              <svg className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" viewBox="0 0 24 24" fill="none"><path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /><path d="M2 12c0 0 3-7 10-7s10 7 10 7-3 7-10 7-10-7-10-7z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <div>
                <p className="font-mono text-[9px] font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300">Browsing Mode Active</p>
              </div>
            </div>
          )}
        </div>

        {/* Timeline */}
        <div className="relative pl-8 md:pl-12">
          {/* Main vertical trace line */}
          <div className="absolute top-0 bottom-0 left-4 md:left-6 w-[1px] bg-black/[0.06] dark:bg-white/[0.06] z-0"></div>

          <div className="space-y-16">
            {weeks.map((week, index) => {
              const isWeekLocked = week.unlockAt && now < week.unlockAt;
              return (
              <motion.div
                key={week._id}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.5, delay: index * 0.1, ease: [0.16, 1, 0.3, 1] }}
                className="relative z-10"
              >
                {/* Week Node */}
                <div className="flex items-start gap-6 mb-8">
                  {/* Node dot */}
                  <div className="relative z-10 w-8 h-8 rounded-full bg-white dark:bg-[#0a0a0a] border-2 border-black dark:border-white flex items-center justify-center shrink-0 -ml-8 md:-ml-10">
                    <span className="font-mono text-[9px] font-bold text-black dark:text-white">{index + 1}</span>
                  </div>
                  
                  <div className="flex-1 pt-1">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-2">
                      <div>
                        <p className="font-mono text-[9px] tracking-[0.3em] text-black/40 dark:text-white/40 uppercase mb-1">
                          WEEK_CLUSTER // {String(index + 1).padStart(2, "0")}
                        </p>
                        <h3 className="text-2xl font-display font-black tracking-tighter uppercase text-black dark:text-white">{week.title}</h3>
                      </div>
                      <span className={`font-mono text-[9px] uppercase tracking-widest px-3 py-1.5 border rounded-full self-start ${
                        isWeekLocked 
                          ? "border-orange-500/20 text-orange-500 bg-orange-500/5" 
                          : week.status === "ACTIVE"
                            ? "border-green-500/30 text-green-600 dark:text-green-400 bg-green-500/10"
                            : "border-black/10 dark:border-white/10 text-black/50 dark:text-white/50 bg-black/5 dark:bg-white/5"
                      }`}>
                        {isWeekLocked ? `UNLOCKS ${new Date(week.unlockAt).toLocaleDateString('en-GB')}` : week.status}
                      </span>
                    </div>
                    {week.description && (
                      <p className="text-black/50 dark:text-white/50 text-sm font-mono leading-relaxed max-w-2xl">
                        <LinkifiedText>{week.description}</LinkifiedText>
                      </p>
                    )}
                  </div>
                </div>
                
                {/* Days List */}
                <div className="pl-8 md:pl-14">
                  <WeekDays weekId={week._id} isWeekLocked={isWeekLocked} skipFetch={needsProfileSetup} />
                </div>
              </motion.div>
            )})}

            {weeks.length === 0 && (
              <div className="text-center py-24 relative z-10 bg-white dark:bg-[#0a0a0a] border border-dashed border-black/10 dark:border-white/10 rounded-2xl">
                <p className="font-mono text-[10px] tracking-widest text-black/30 dark:text-white/30 uppercase">
                  NO_CONTENT_NODES // AWAITING_ADMIN_RELEASE
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function WeekDays({ weekId, isWeekLocked, skipFetch }) {
  const days = useQuery(api.content.getDays, skipFetch ? "skip" : { weekId });
  // Lazy initializer runs once on mount, satisfying react-hooks/purity.
  const [now] = useState(() => Date.now());

  if (days === undefined) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl bg-black/5 dark:bg-white/5" />)}
      </div>
    );
  }
  
  return (
    <div className="space-y-3">
      {days.map((day, idx) => {
        const isLocked = isWeekLocked || (day.unlockAt && now < day.unlockAt);
        
        return (
          <Link 
            href={isLocked ? "#" : `/dashboard/days/${day._id}`} 
            key={day._id}
            className={`flex flex-col md:flex-row md:items-center justify-between p-5 rounded-xl border border-black/[0.06] dark:border-white/[0.06] transition-all group bg-white dark:bg-[#0a0a0a] relative overflow-hidden ${
              isLocked 
                ? "opacity-60 cursor-not-allowed" 
                : "hover:border-black/30 dark:hover:border-white/30 hover:shadow-lg hover:-translate-y-0.5"
            }`}
          >
            {/* Hover Accent Line */}
            <div className="absolute left-0 top-0 bottom-0 w-1 bg-black dark:bg-white scale-y-0 group-hover:scale-y-100 transition-transform origin-top"></div>
            
            <div className="flex items-start gap-5">
              <span className="font-mono text-[10px] font-bold text-black/20 dark:text-white/20 group-hover:text-black/40 dark:group-hover:text-white/40 transition-colors w-6 pt-0.5">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <div>
                <div className="flex items-center gap-3 font-mono text-base font-bold text-black/70 dark:text-white/70 group-hover:text-black dark:group-hover:text-white transition-colors uppercase tracking-wider mb-1">
                  {!isLocked && (
                    <span className={`w-2 h-2 rounded-full shrink-0 ${day.isCompleted ? "bg-green-500" : "bg-red-500"}`}></span>
                  )}
                  {day.title}
                  {isLocked && (
                    <svg className="w-3.5 h-3.5 text-black/30 dark:text-white/30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                      <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                    </svg>
                  )}
                </div>
                <div className="font-mono text-[9px] text-black/40 dark:text-white/40 uppercase tracking-widest flex flex-wrap gap-3 items-center">
                  <span>DAY_{String(day.order).padStart(2, "0")}</span>
                  <span className="w-1 h-1 rounded-full bg-black/20 dark:bg-white/20"></span>
                  <span className={isLocked ? "text-orange-500" : "text-green-500"}>
                    {isLocked ? (isWeekLocked ? `LOCKED BY WEEK` : `UNLOCKS ${new Date(day.unlockAt).toLocaleDateString('en-GB')}`) : "ACTIVE_NODE"}
                  </span>
                  {day.codingEnabled && (
                    <>
                      <span className="w-1 h-1 rounded-full bg-black/20 dark:bg-white/20"></span>
                      <span className="text-emerald-600 dark:text-emerald-400">CODING</span>
                    </>
                  )}
                </div>
              </div>
            </div>
            
            <div className="hidden md:flex items-center gap-2 text-black/20 dark:text-white/20 group-hover:text-black dark:group-hover:text-white transition-colors">
              <span className="font-mono text-[9px] uppercase tracking-widest opacity-0 group-hover:opacity-100 transition-opacity -translate-x-2 group-hover:translate-x-0">ENTER</span>
              <svg className="w-5 h-5 group-hover:translate-x-1 transition-transform" viewBox="0 0 16 16" fill="none">
                <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
          </Link>
        );
      })}
      {days.length === 0 && (
        <div className="font-mono text-[10px] text-black/30 dark:text-white/30 uppercase tracking-widest py-6 px-6 border border-dashed border-black/10 dark:border-white/10 rounded-xl bg-black/[0.02] dark:bg-white/[0.02]">
          NO_DAY_NODES // PENDING
        </div>
      )}
    </div>
  );
}

