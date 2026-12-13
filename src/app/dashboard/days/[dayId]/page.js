
"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import LinkifiedText from "@/components/LinkifiedText";
import { useServerNow } from "@/lib/time";
import { getDayDeadlineState } from "../../../../../convex/deadlines";

function StarRating({ rating, onRate }) {
  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => onRate(star)}
          className={`focus:outline-none transition-colors ${
            star <= (rating || 0)
              ? "text-yellow-500 dark:text-yellow-400"
              : "text-black/10 dark:text-white/20 hover:text-yellow-500/50 dark:hover:text-yellow-400/50"
          }`}
        >
          <svg className="w-6 h-6 fill-current" viewBox="0 0 20 20">
            <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
          </svg>
        </button>
      ))}
    </div>
  );
}

// Maps backend submission errors to clear, student-facing messages. The backend is always the
// source of truth for whether a submission is allowed — this only controls what the student sees.
function getSubmissionErrorMessage(err) {
  const msg = err?.message || "";
  if (msg.includes("SUBMISSION_DEADLINE_PASSED")) {
    return "The submission window has closed. Late submissions are not allowed for this task.";
  }
  if (msg.includes("SUBMISSIONS_PERMANENTLY_LOCKED")) {
    return "The submission window has closed, including the late submission period.";
  }
  return msg || "Failed to submit. Please try again.";
}

function CountdownTimer({ targetDate, label, isLate, clientSkew = 0 }) {
  const [timeLeft, setTimeLeft] = useState("");

  useEffect(() => {
    if (!targetDate) return;
    const updateTimer = () => {
      const now = Date.now() - clientSkew;
      const diff = targetDate - now;
      if (diff <= 0) {
        setTimeLeft("00:00:00");
        return;
      }
      const h = Math.floor(diff / (1000 * 60 * 60));
      const m = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const s = Math.floor((diff % (1000 * 60)) / 1000);
      setTimeLeft(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [targetDate, clientSkew]);

  if (!targetDate || !timeLeft) return null;

  return (
    <div className={`text-right flex flex-col items-end justify-center px-3 py-1.5 rounded-lg border ${isLate ? "border-orange-500/20 bg-orange-500/5 text-orange-500" : "border-green-500/20 bg-green-500/5 text-green-600 dark:text-green-500"}`}>
      <span className="font-mono text-[8px] uppercase tracking-[0.2em] opacity-70 mb-0.5">{label}</span>
      <span className="font-mono text-sm font-bold tracking-wider leading-none">{timeLeft}</span>
    </div>
  );
}


export default function DayViewerPage() {
  const params = useParams();
  const dayId = params.dayId;
  
  const user = useQuery(api.users.current);
  const day = useQuery(api.content.getDay, { dayId });
  const quiz = useQuery(api.content.getQuiz, { dayId });
  const progress = useQuery(api.content.getDayProgress, { dayId });
  const submission = useQuery(api.submissions.getSubmission, { dayId });
  const descriptiveSubmission = useQuery(api.submissions.getDescriptiveSubmission, { dayId });
  const nextIncompleteDayId = useQuery(api.content.getNextIncompleteDay, { dayId });
  const codingConfig = useQuery(api.coding.getCodingConfig, { dayId });
  
  const submitTask = useMutation(api.submissions.submitTask);
  const submitDayFeedback = useMutation(api.content.submitDayFeedback);
  const submitDescriptiveAnswers = useMutation(api.submissions.submitDescriptiveAnswers);
  
  const [link, setLink] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [showFeedback, setShowFeedback] = useState(false);
  const [feedbackResponse, setFeedbackResponse] = useState("");
  const [studentRating, setStudentRating] = useState(0);
  const [attendanceFeedback, setAttendanceFeedback] = useState("");
  const [attendanceSubmitting, setAttendanceSubmitting] = useState(false);
  const [attendanceError, setAttendanceError] = useState("");
  const [descriptiveAnswers, setDescriptiveAnswers] = useState({});
  const [descSubmitting, setDescSubmitting] = useState(false);
  const { now, clientSkew, isSynced } = useServerNow(1000);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (hasTask && !link.trim()) return;
    
    if (day.feedbackEnabled) {
      setShowFeedback(true);
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    try {
      await submitTask({ dayId, link: hasTask ? link.trim() : undefined });
      setShowFeedback(false);
    } catch (err) {
      setSubmitError(getSubmissionErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const getYouTubeId = (url) => {
    if (!url) return null;
    const match = url.match(
      /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|live|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/
    );
    return match ? match[1] : null;
  };



  if (day === undefined || quiz === undefined || submission === undefined || nextIncompleteDayId === undefined || !isSynced) return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <p className="font-mono text-[10px] tracking-widest text-black/25 dark:text-white/25 uppercase animate-pulse">LOADING_NODE...</p>
    </div>
  );
  if (!day) return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <p className="font-mono text-[10px] tracking-widest text-black/25 dark:text-white/25 uppercase">NODE_NOT_FOUND</p>
    </div>
  );

  const { isLockedBefore, isLockedAfter, isLateGrace } = getDayDeadlineState(day, now);
  const isBrowsing = 
    (user?.viewingDepartment && user.viewingDepartment !== user.department) || 
    (user?.viewingYear && user.viewingYear !== user.year) ||
    (user?.viewingCodingLevel && user.viewingCodingLevel !== user.codingDifficulty);
  
  const videoId = getYouTubeId(day.videoUrl);
  
  // Sections with no questions are excluded from view — an admin can add a
  // section via "+ NORMAL_QUIZ"/"+ COMPREHENSIVE_QUIZ" and save before
  // populating it, which previously still showed a "Knowledge Check" link
  // that led to a blank quiz page. Each entry keeps its ORIGINAL index into
  // quiz.sections (sectionIndex) rather than its position in this filtered
  // list — completedSections, the ?section= URL param, and the quiz page
  // itself all index into the unfiltered quiz.sections array, so using a
  // re-numbered position here would link to the wrong section.
  const sectionsToRender = quiz?.sections?.length > 0
    ? quiz.sections
        .map((s, sectionIndex) => ({ ...s, sectionIndex }))
        .filter((s) => s.questions && s.questions.length > 0)
    : (quiz?.questions?.length > 0
      ? [{ title: quiz.isComprehensive ? "Comprehensive Quiz" : "Quiz", type: quiz.isComprehensive ? "comprehensive" : "normal", questions: quiz.questions, sectionIndex: 0 }]
      : []);
  const hasQuiz = sectionsToRender.length > 0;
  const hasTask = !!day.taskDescription;

  if (isLockedBefore) {
    // REMOVED FULL PAGE LOCK: Allows students to view videos and descriptions early.
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-5xl mx-auto"
    >
      <Link
        href="/dashboard/days"
        className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-black/30 dark:text-white/30 hover:text-black dark:hover:text-white transition-colors mb-8"
      >
        <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        BACK_TO_ROADMAP
      </Link>

      {isBrowsing && (
        <div className="mb-8 p-4 rounded-xl border border-blue-500/30 bg-blue-500/10 flex items-center gap-3">
          <svg className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" viewBox="0 0 24 24" fill="none"><path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /><path d="M2 12c0 0 3-7 10-7s10 7 10 7-3 7-10 7-10-7-10-7z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300">Browsing Mode Active</p>
            <p className="font-mono text-[10px] text-blue-800/80 dark:text-blue-300/80 uppercase mt-1">You are currently viewing content for a different department or year.</p>
          </div>
        </div>
      )}

      <div className="border-b border-black/[0.06] dark:border-white/[0.06] pb-8 mb-10 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-3">
            NODE_{String(day.order || 0).padStart(2, "0")} {"// ACTIVE"}
          </p>
          <div className="flex items-center gap-4">
            <h1 className="text-4xl font-display font-black tracking-tighter uppercase text-black dark:text-white leading-none">
              {day.title}.
            </h1>
            {nextIncompleteDayId && (
              <Link
                href={`/dashboard/days/${nextIncompleteDayId}`}
                title="Next Incomplete Day"
                className="flex items-center justify-center w-10 h-10 rounded-full bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 transition-colors text-black dark:text-white animate-pulse hover:animate-none group"
              >
                <svg className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M12 5l7 7-7 7" />
                </svg>
              </Link>
            )}
          </div>
        </div>
        
        <div className="flex gap-2">
          {isLateGrace && (
            <span className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded-full border border-orange-500/30 text-orange-600 bg-orange-500/10">LATE_SUBMISSION_PERIOD</span>
          )}
          {isLockedAfter && (
            <span className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded-full border border-red-500/30 text-red-600 bg-red-500/10">SUBMISSIONS_CLOSED</span>
          )}
        </div>
      </div>

      <div className="max-w-5xl mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          
          {/* Left Column (Main Content) */}
          <div className="lg:col-span-2 space-y-8">
            
            {/* 1. Media/Meeting Section */}
            {day.isLiveSession ? (
              <div className="border border-blue-500/20 rounded-xl p-8 bg-blue-500/5 flex flex-col items-center justify-center text-center">
                <div className="w-16 h-16 rounded-full bg-blue-500/10 flex items-center justify-center mb-4">
                  <svg className="w-8 h-8 text-blue-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                </div>
                <h3 className="font-display font-black tracking-tight text-xl text-black dark:text-white uppercase mb-2">Live Session</h3>
                {day.googleMeetLink ? (
                  <>
                    <p className="font-mono text-xs text-black/60 dark:text-white/60 mb-6 max-w-md">Join the live interactive session for this module. Make sure to join on time.</p>
                    <a 
                      href={day.googleMeetLink} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-lg font-mono text-[10px] uppercase tracking-widest font-bold transition-all hover:scale-105"
                    >
                      <span>Join Google Meet</span>
                      <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                        <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </a>
                  </>
                ) : (
                  <p className="font-mono text-xs text-black/40 dark:text-white/40 uppercase tracking-widest bg-black/5 dark:bg-white/5 px-4 py-2 rounded border border-black/10 dark:border-white/10">Meeting link will be shared later</p>
                )}
              </div>
            ) : videoId ? (
              <div className="aspect-video rounded-xl overflow-hidden border border-black/[0.06] dark:border-white/[0.06] bg-black">
                <iframe
                  src={`https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1`}
                  title={day.videoTitle || day.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full"
                />
              </div>
            ) : null}

            {/* 3. Lesson Brief */}
            {day.description && (
              <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-6 bg-[#F8F9FA] dark:bg-[#111111]">
                <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-4">LESSON_BRIEF</p>
                <p className="font-mono text-sm text-black/60 dark:text-white/60 leading-relaxed whitespace-pre-wrap">
                  <LinkifiedText>{day.description}</LinkifiedText>
                </p>
              </div>
            )}

            {/* 4. References */}
            {day.references && day.references.length > 0 && (
              <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-6 bg-[#F8F9FA] dark:bg-[#111111]">
                <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-4">REFERENCES</p>
                <ul className="space-y-2">
                  {day.references.map((ref, idx) => (
                    <li key={idx}>
                      <a href={ref} target="_blank" rel="noopener noreferrer" className="font-mono text-sm text-blue-600 hover:underline break-all">
                        {ref}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 5. Quizzes */}
            {hasQuiz && !isLockedBefore && (
              <div className="space-y-4">
                {sectionsToRender.map((section) => {
                  const sIdx = section.sectionIndex;
                  const isCompleted = !!progress?.quizCompleted || !!progress?.completedSections?.includes(sIdx);
                  if (isCompleted) {
                    return (
                      <div key={sIdx} className="flex items-center justify-between p-5 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-[#F8F9FA] dark:bg-[#111111] opacity-70">
                        <div>
                          <p className="font-mono text-[9px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-1">
                            KNOWLEDGE_CHECK // {section.type.toUpperCase()}
                          </p>
                          <p className="font-mono text-sm font-bold uppercase tracking-wider text-black/50 dark:text-white/50">
                            {section.title} - Completed
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-black/40 dark:text-white/40 block mb-0.5">STATUS</span>
                          <span className="font-display font-black text-xl text-black dark:text-white leading-none">DONE</span>
                        </div>
                      </div>
                    );
                  }

                  if (isLockedAfter) {
                    return (
                      <div key={sIdx} className="flex items-center justify-between p-5 border border-red-200 dark:border-red-900/30 rounded-xl bg-red-50/50 dark:bg-red-900/10 opacity-70">
                        <div>
                          <p className="font-mono text-[9px] tracking-[0.3em] text-red-600/50 dark:text-red-400/50 uppercase mb-1">
                            KNOWLEDGE_CHECK // {section.type.toUpperCase()}
                          </p>
                          <p className="font-mono text-sm font-bold uppercase tracking-wider text-red-600/50 dark:text-red-400/50">
                            {section.title} - Locked
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-red-600/40 dark:text-red-400/40 block mb-0.5">STATUS</span>
                          <span className="font-display font-black text-xl text-red-600/50 dark:text-red-400/50 leading-none">MISSED</span>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <Link
                      key={sIdx}
                      href={`/dashboard/days/${dayId}/quiz?section=${sIdx}`}
                      className="flex items-center justify-between p-5 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-white dark:bg-[#0a0a0a] hover:bg-black dark:hover:bg-white hover:text-white dark:hover:text-black hover:border-black dark:hover:border-white transition-all group"
                    >
                      <div>
                        <p className="font-mono text-[9px] tracking-[0.3em] text-black/30 dark:text-white/30 group-hover:text-white/50 dark:group-hover:text-black/50 uppercase mb-1 transition-colors">
                          KNOWLEDGE_CHECK // {section.type.toUpperCase()}
                        </p>
                        <p className="font-mono text-sm font-bold uppercase tracking-wider text-black dark:text-white group-hover:text-white dark:group-hover:text-black transition-colors">
                          {section.title} →
                        </p>
                      </div>
                      <svg className="w-4 h-4 text-black/30 dark:text-white/30 group-hover:text-white dark:group-hover:text-black group-hover:translate-x-1 transition-all" viewBox="0 0 16 16" fill="none">
                        <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </Link>
                  );
                })}
                {progress?.quizCompleted && (
                  <div className="text-right mt-2 text-black/50 dark:text-white/50 font-mono text-[10px] uppercase tracking-wider">
                    Total Score: {progress.quizScore}/{progress.quizTotal}
                  </div>
                )}
              </div>
            )}

            {/* Coding Round */}
            {day.codingEnabled && (
              <Link
                href={`/dashboard/days/${dayId}/coding`}
                className="flex items-center justify-between p-5 border border-emerald-500/20 dark:border-emerald-500/30 rounded-xl bg-emerald-500/[0.04] dark:bg-emerald-500/[0.06] hover:bg-emerald-500/[0.08] dark:hover:bg-emerald-500/[0.12] transition-all group"
              >
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-lg bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-mono font-bold text-sm shrink-0">
                    &lt;/&gt;
                  </div>
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <p className="font-mono text-[9px] tracking-[0.3em] text-emerald-600 dark:text-emerald-400 uppercase">
                        CODING_ROUND {day.codingPointsTotal ? `// ${day.codingPointsTotal} PTS` : ""}
                      </p>
                      <span className="font-mono text-[8px] uppercase tracking-wider px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold">
                        {isBrowsing ? "PRACTICE" : "SCORED"}
                      </span>
                      {isLockedAfter && (
                        <span className="font-mono text-[8px] uppercase tracking-wider px-1.5 py-0.2 rounded bg-red-500/15 text-red-600 dark:text-red-400 font-bold">
                          CLOSED
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-sm font-bold uppercase tracking-wider text-black dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                      {isLockedAfter ? "View Coding Round (Closed) →" : "Attempt Coding Questions →"}
                    </p>
                    <p className="font-mono text-[11px] text-black/50 dark:text-white/50 mt-0.5">
                      {isLockedAfter
                        ? "The submission deadline for this coding round has passed. You can still view your answers."
                        : isBrowsing
                        ? "Browse mode: practice the questions freely. Your answers here are not scored or reviewed."
                        : "Each question has its own max points. A volunteer reviews your code and awards the marks."}
                    </p>
                    {!isLockedAfter && codingConfig?.timerEnabled && codingConfig?.timerDuration && (
                      <p className="font-mono text-[10px] uppercase tracking-wider text-red-600 dark:text-red-400 mt-1">
                        {Math.round(codingConfig.timerDuration / 60)} MIN TIME LIMIT • STARTS WHEN YOU OPEN THE ROUND AND KEEPS RUNNING IF YOU LEAVE
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`font-mono text-[10px] uppercase tracking-wider px-3.5 py-1.5 rounded-lg transition-colors ${
                    isLockedAfter
                      ? "bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20"
                      : "bg-black dark:bg-white text-white dark:text-black group-hover:bg-emerald-600 group-hover:text-white"
                  }`}>
                    {isLockedAfter ? "SUBMISSIONS_CLOSED" : "START_CODING"}
                  </span>
                </div>
              </Link>
            )}

            {/* 6. Task Brief */}
            {day.taskDescription && (
              <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-6 bg-[#F8F9FA] dark:bg-[#111111]">
                <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-4">TASK_BRIEF</p>
                <p className="font-mono text-sm text-black/60 dark:text-white/60 leading-relaxed whitespace-pre-wrap">
                  <LinkifiedText>{day.taskDescription}</LinkifiedText>
                </p>
              </div>
            )}

            {/* 7. Descriptive Questionnaire */}
            {day.descriptiveQuestions && day.descriptiveQuestions.length > 0 && !progress?.attendanceMarked && (
              <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-6 bg-[#F8F9FA] dark:bg-[#111111]">
                <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-4">DESCRIPTIVE_QUESTIONNAIRE</p>
                {descriptiveSubmission ? (
                  <div className="p-4 border border-blue-200 dark:border-blue-800/30 bg-blue-50 dark:bg-blue-900/10 rounded-xl">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-500 mb-2">STATUS: {descriptiveSubmission.status}</p>
                    {descriptiveSubmission.pointsAwarded !== undefined && (
                      <p className="font-mono text-sm text-blue-600/80 dark:text-blue-500/80">Points Awarded: {descriptiveSubmission.pointsAwarded} / 3</p>
                    )}
                  </div>
                ) : (
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    setDescSubmitting(true);
                    try {
                      const answersPayload = day.descriptiveQuestions.map((q, i) => ({
                        question: q,
                        answer: descriptiveAnswers[i] || ""
                      }));
                      await submitDescriptiveAnswers({ dayId, answers: answersPayload });
                    } catch (err) {
                      alert(err.message);
                    } finally {
                      setDescSubmitting(false);
                    }
                  }} className="space-y-4">
                    {day.descriptiveQuestions.map((q, idx) => (
                      <div key={idx}>
                        <p className="font-mono text-sm text-black/80 dark:text-white/80 mb-2">{q}</p>
                        <textarea
                          required
                          rows={3}
                          value={descriptiveAnswers[idx] || ""}
                          onChange={e => setDescriptiveAnswers({...descriptiveAnswers, [idx]: e.target.value})}
                          className="w-full border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-blue-500 transition-colors bg-white dark:bg-[#0a0a0a] text-black dark:text-white resize-y"
                        />
                      </div>
                    ))}
                    <button type="submit" disabled={descSubmitting} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-mono text-[10px] uppercase tracking-wider rounded-lg py-3 transition-colors disabled:opacity-50">
                      {descSubmitting ? "SUBMITTING..." : "SUBMIT ANSWERS"}
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* Attendance Marked Banner - always show if admin marked attendance */}
            {progress?.attendanceMarked && !day.attendanceEnabled && (
              <div className="p-4 border border-green-200 dark:border-green-800/30 bg-green-50 dark:bg-green-900/10 rounded-xl">
                <div className="flex items-center gap-2">
                  <svg className="w-4 h-4 text-green-600 dark:text-green-500" viewBox="0 0 16 16" fill="none">
                    <path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-green-700 dark:text-green-500">ATTENDANCE_MARKED</p>
                </div>
              </div>
            )}

            {/* Day Feedback for Attendance - only when attendanceEnabled */}
            {day.attendanceEnabled && !isLockedBefore && (

              progress?.attendanceMarked && !progress?.feedbackResponse ? (
                <div className="p-4 border border-green-200 dark:border-green-800/30 bg-green-50 dark:bg-green-900/10 rounded-xl">
                  <div className="flex items-center gap-2">
                    <svg className="w-4 h-4 text-green-600 dark:text-green-500" viewBox="0 0 16 16" fill="none">
                      <path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-green-700 dark:text-green-500">ATTENDANCE_MARKED</p>
                  </div>
                </div>
              ) : (
              <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-6 bg-[#F8F9FA] dark:bg-[#111111]">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center">
                    <svg className="w-4 h-4 text-blue-500" viewBox="0 0 16 16" fill="none">
                      <path d="M2 3h12a1 1 0 011 1v7a1 1 0 01-1 1H5l-3 2V4a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                      <path d="M5 7h6M5 9.5h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">DAY_FEEDBACK</p>
                    <p className="font-mono text-[9px] text-black/40 dark:text-white/40">Submit feedback to mark your attendance</p>
                  </div>
                </div>

                {progress?.attendanceMarked ? (
                  <div className="p-4 border border-green-200 dark:border-green-800/30 bg-green-50 dark:bg-green-900/10 rounded-xl">
                    <div className="flex items-center gap-2 mb-2">
                      <svg className="w-4 h-4 text-green-600 dark:text-green-500" viewBox="0 0 16 16" fill="none">
                        <path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-green-700 dark:text-green-500">FEEDBACK_SUBMITTED</p>
                    </div>
                    {progress.feedbackResponse && (
                      <p className="font-mono text-xs text-green-600/80 dark:text-green-500/80 mt-2 italic">&quot;{progress.feedbackResponse}&quot;</p>
                    )}
                  </div>
                ) : (
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    setAttendanceSubmitting(true);
                    setAttendanceError("");
                    try {
                      await submitDayFeedback({ dayId, feedbackResponse: attendanceFeedback.trim() || undefined });
                      setAttendanceFeedback("");
                    } catch (err) {
                      setAttendanceError(err.message || "Failed to submit feedback.");
                    } finally {
                      setAttendanceSubmitting(false);
                    }
                  }} className="space-y-3">
                    <p className="font-mono text-sm text-black/60 dark:text-white/60 leading-relaxed">
                      {day.attendanceFeedbackQuestion || "Share your thoughts on today's session to mark your attendance."}
                    </p>
                    <textarea
                      value={attendanceFeedback}
                      onChange={(e) => setAttendanceFeedback(e.target.value)}
                      rows={4}
                      placeholder="Type your feedback here (optional)..."
                      className="w-full border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-blue-500 dark:focus:border-blue-500 transition-colors bg-white dark:bg-[#0a0a0a] placeholder:text-black/20 dark:placeholder:text-white/20 text-black dark:text-white resize-none"
                    />
                    {attendanceError && (
                      <p className="font-mono text-[10px] text-red-500 uppercase tracking-wider">{attendanceError}</p>
                    )}
                    <button
                      type="submit"
                      disabled={attendanceSubmitting}
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white font-mono text-[10px] uppercase tracking-wider rounded-lg py-3 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                        <path d="M2 3h12a1 1 0 011 1v7a1 1 0 01-1 1H5l-3 2V4a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                      </svg>
                      {attendanceSubmitting ? "SUBMITTING..." : "SUBMIT_FEEDBACK_&_MARK_ATTENDANCE"}
                    </button>
                  </form>
                )}
              </div>
              )
            )}
          </div>

          {/* Right Column (Sidebar) */}
          <div className="lg:col-span-1 lg:sticky lg:top-8 space-y-8">

            {/* Attendance Status Badge */}
            {day.attendanceEnabled && user?.role === "student" && (
              <div className={`border rounded-xl p-4 ${
                progress?.attendanceMarked
                  ? "border-green-200 dark:border-green-800/30 bg-green-50/50 dark:bg-green-900/10"
                  : "border-amber-200 dark:border-amber-800/30 bg-amber-50/50 dark:bg-amber-900/10"
              }`}>
                <div className="flex items-center gap-3">
                  {progress?.attendanceMarked ? (
                    <div className="w-8 h-8 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                      <svg className="w-4 h-4 text-green-600 dark:text-green-500" viewBox="0 0 16 16" fill="none">
                        <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
                        <path d="M5 8.5l2 2 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center">
                      <svg className="w-4 h-4 text-amber-600 dark:text-amber-500" viewBox="0 0 16 16" fill="none">
                        <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
                        <path d="M8 4.5v4l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                  )}
                  <div>
                    <p className={`font-mono text-[10px] font-bold uppercase tracking-wider ${
                      progress?.attendanceMarked
                        ? "text-green-700 dark:text-green-500"
                        : "text-amber-700 dark:text-amber-500"
                    }`}>
                      {progress?.attendanceMarked ? "ATTENDANCE_MARKED" : "ATTENDANCE_PENDING"}
                    </p>
                    <p className={`font-mono text-[9px] mt-0.5 ${
                      progress?.attendanceMarked
                        ? "text-green-600/70 dark:text-green-500/70"
                        : "text-amber-600/70 dark:text-amber-500/70"
                    }`}>
                      {progress?.attendanceMarked ? "Your attendance has been recorded" : "Submit feedback below to mark attendance"}
                    </p>
                  </div>
                </div>
              </div>
            )}
            
            {/* 2. Task Submission */}
            <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-6 bg-[#F8F9FA] dark:bg-[#111111]">
              <div className="flex justify-between items-start mb-6">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-2">
                    {hasTask ? "TASK_SUBMISSION" : "NODE_COMPLETION"}
                  </p>
                  <h2 className="font-display font-black text-xl tracking-tight uppercase text-black dark:text-white">
                    {hasTask ? "Submit Work." : "Complete Node."}
                  </h2>
                </div>
                
                {/* Timer Widget */}
                {(!submission || submission.status === "Needs Revision") && !isLockedBefore && !isLockedAfter && (
                  <>
                    {!isLateGrace && day.deadlineAt ? (
                      <CountdownTimer targetDate={day.deadlineAt} label="TIME_LEFT" isLate={false} clientSkew={clientSkew} />
                    ) : isLateGrace && day.lateDeadlineAt ? (
                      <CountdownTimer targetDate={day.lateDeadlineAt} label="LATE_PERIOD" isLate={true} clientSkew={clientSkew} />
                    ) : null}
                  </>
                )}
              </div>

              {isBrowsing && user?.role === "student" && (
                <div className="p-4 border border-blue-200 bg-blue-50 rounded-xl mb-4">
                  <p className="font-mono text-xs text-blue-600 font-bold uppercase mb-1">BROWSING_MODE</p>
                  <p className="font-mono text-[10px] text-blue-600/80 uppercase">You are browsing. You can complete tasks to mark attendance, but no points will be awarded.</p>
                </div>
              )}
              {user?.role === "volunteer" || user?.role === "admin" ? (
                <div className="p-4 border border-black/10 dark:border-white/10 bg-black/5 dark:bg-white/5 rounded-xl">
                  <p className="font-mono text-xs text-black/60 dark:text-white/60 font-bold uppercase mb-1">STAFF_VIEW</p>
                  <p className="font-mono text-[10px] text-black/40 dark:text-white/40 uppercase">Submissions are disabled for staff accounts.</p>
                </div>
              ) : submission && submission.status !== "Needs Revision" && (!hasTask || submission.link) ? (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className={`p-4 border rounded-xl ${
                      submission.status === "Approved" ? "border-green-200 bg-green-50" : 
                      "border-blue-200 bg-blue-50"
                    }`}
                  >
                    <div className="flex items-center gap-3 mb-2">
                      {submission.status === "Approved" ? (
                        <svg className="w-5 h-5 text-green-600 shrink-0" viewBox="0 0 16 16" fill="none">
                          <path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      ) : (
                        <svg className="w-5 h-5 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10"></circle>
                          <polyline points="12 6 12 12 16 14"></polyline>
                        </svg>
                      )}
                      <p className={`font-mono text-[10px] font-bold uppercase tracking-wider ${
                        submission.status === "Approved" ? "text-green-700" : "text-blue-700"
                      }`}>
                        {submission.status === "Approved" ? "APPROVED" : "SUBMITTED"}
                      </p>
                    </div>
                    <p className={`font-mono text-xs ${
                      submission.status === "Approved" ? "text-green-600" : "text-blue-600"
                    }`}>
                      {submission.status === "Approved" 
                        ? (() => {
                            const points = Math.max(0, submission.awardedScore ?? (submission.isLate ? (day.taskPointsLate || 0) : (day.taskPointsOnTime || 0)));
                            if (hasTask) {
                              return `Your work was approved! You earned ${points} points.`;
                            } else {
                              return points > 0 ? `Node completed! You earned ${points} points.` : `Node completed successfully.`;
                            }
                          })()
                        : "Your work is pending admin review."}
                    </p>
                  </motion.div>
                ) : isLockedBefore ? (
                  <div className="p-4 border border-blue-200 bg-blue-50 rounded-xl">
                    <p className="font-mono text-xs text-blue-600 font-bold uppercase mb-1">UPCOMING</p>
                    <p className="font-mono text-[10px] text-blue-600/80 uppercase">Submissions will unlock at {new Date(day.unlockAt).toLocaleString('en-GB')}.</p>
                  </div>
                ) : isLockedAfter ? (
                  <div className="p-4 border border-red-200 bg-red-50 rounded-xl">
                    <p className="font-mono text-xs text-red-600 font-bold uppercase mb-1">LOCKED</p>
                    <p className="font-mono text-[10px] text-red-600/80 uppercase">Submissions are now closed for this node.</p>
                  </div>
                ) : showFeedback ? (
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    if (!feedbackResponse.trim()) return;
                    if (day.starRatingEnabled && studentRating === 0) {
                      setSubmitError("Please provide a star rating before submitting.");
                      return;
                    }
                    setSubmitting(true);
                    setSubmitError("");
                    try {
                      await submitTask({
                        dayId,
                        link: hasTask ? link.trim() : undefined,
                        feedbackResponse,
                        ...(day.starRatingEnabled && studentRating > 0 ? { studentRating } : {})
                      });
                      setShowFeedback(false);
                    } catch (err) {
                      setSubmitError(getSubmissionErrorMessage(err));
                    } finally {
                      setSubmitting(false);
                    }
                  }} className="space-y-4">
                    <p className="font-mono text-[10px] text-black/50 dark:text-white/50 uppercase">
                      {day.feedbackQuestion || "What did you think of today's session?"}
                    </p>
                    <textarea
                      value={feedbackResponse}
                      onChange={(e) => setFeedbackResponse(e.target.value)}
                      required
                      rows={4}
                      placeholder="Type your response here..."
                      className="w-full border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-black dark:focus:border-white transition-colors bg-white dark:bg-[#0a0a0a] placeholder:text-black/20 dark:placeholder:text-white/20 text-black dark:text-white resize-none"
                    />
                    {day.starRatingEnabled && (
                      <div className="pt-2 flex flex-col items-center gap-2">
                        <span className="font-mono text-[10px] text-black/50 dark:text-white/50 uppercase">RATE_THIS_SESSION</span>
                        <StarRating rating={studentRating} onRate={setStudentRating} />
                      </div>
                    )}
                    {submitError && (
                      <p className="font-mono text-[10px] text-red-500 uppercase tracking-wider">{submitError}</p>
                    )}
                    <button
                      type="submit"
                      disabled={submitting || !feedbackResponse.trim()}
                      className="w-full bg-black dark:bg-white text-white dark:text-black font-mono text-[10px] uppercase tracking-wider rounded-lg py-3 hover:bg-black/80 dark:hover:bg-white/80 transition-colors disabled:opacity-50"
                    >
                      {submitting ? "SUBMITTING..." : "CONFIRM_SUBMISSION"}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-4">
                    {submission?.status === "Needs Revision" && (
                      <div className="p-4 border border-orange-200 bg-orange-50 rounded-xl mb-4">
                        <div className="flex items-center gap-3 mb-2">
                          <svg className="w-5 h-5 text-orange-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10"></circle>
                            <line x1="12" y1="8" x2="12" y2="12"></line>
                            <line x1="12" y1="16" x2="12.01" y2="16"></line>
                          </svg>
                          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-orange-700">NEEDS_REVISION</p>
                        </div>
                        <p className="font-mono text-xs text-orange-600">Your submission requires updates. Please revise and resubmit your work.</p>
                      </div>
                    )}
                    <form onSubmit={handleSubmit} className="space-y-4">
                      {hasTask ? (
                        <>
                          <p className="font-mono text-xs text-black/40 dark:text-white/40 leading-relaxed">
                            Paste your GitHub / Drive / live project link to submit today&apos;s task.
                          </p>
                          <input
                            type="url"
                            value={link}
                            onChange={(e) => setLink(e.target.value)}
                            required
                            placeholder="(drive link or github link)"
                            className="w-full border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-black dark:focus:border-white transition-colors bg-white dark:bg-[#0a0a0a] placeholder:text-black/20 dark:placeholder:text-white/20 text-black dark:text-white"
                          />
                        </>
                      ) : (
                        <p className="font-mono text-xs text-black/40 dark:text-white/40 leading-relaxed">
                          Mark this node as complete to claim your points.
                        </p>
                      )}
                      {submitError && (
                        <p className="font-mono text-[10px] text-red-500 uppercase tracking-wider">{submitError}</p>
                      )}
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full bg-black dark:bg-white text-white dark:text-black font-mono text-[10px] uppercase tracking-wider rounded-lg py-3 hover:bg-black/80 dark:hover:bg-white/80 transition-colors disabled:opacity-50"
                      >
                        {submitting ? "PROCESSING..." : hasTask ? "SUBMIT_TASK" : "MARK_COMPLETE"}
                      </button>
                    </form>
                  </div>
                )}
            </div>
          </div>

        </div>
      </div>
    </motion.div>
  );
}
