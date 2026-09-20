"use client";

import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../../convex/_generated/api";

/**
 * Purpose:
 *   Interactive quiz page with Server-Side State tracking to prevent cheating.
 */
export default function QuizPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const dayId = params.dayId;
  const sectionIdxStr = searchParams.get("section");
  const sectionIndex = sectionIdxStr ? parseInt(sectionIdxStr) : undefined;
  
  const user = useQuery(api.users.current);
  const quiz = useQuery(api.content.getQuiz, { dayId });
  const progress = useQuery(api.content.getDayProgress, { dayId });
  
  const startOrResumeQuiz = useMutation(api.content.startOrResumeQuiz);
  const submitQuizAnswer = useMutation(api.content.submitQuizAnswer);

  const isStaff = user?.role === "volunteer" || user?.role === "admin";

  const [quizState, setQuizState] = useState(null);
  const [loadingState, setLoadingState] = useState(true);
  const [startError, setStartError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [saving, setSaving] = useState(false);
  const [timeLeft, setTimeLeft] = useState(null);

  const handleNext = useCallback(async (forcedAnswer = undefined) => {
    if (saving) return;
    setSaving(true);
    
    const answerToSubmit = forcedAnswer !== undefined ? forcedAnswer : selected;
    
    try {
      const result = await submitQuizAnswer({ dayId, selectedIndex: answerToSubmit });
      if (result) {
        if (!result.finished) {
          const skew = Date.now() - (result.state.serverNow || Date.now());
          setQuizState({ ...result.state, clientSkew: skew });
          setSelected(null);
        } else if (!result.isFullyCompleted) {
          router.push(`/dashboard/days/${dayId}`);
        }
      }
    } catch (e) {
      console.error(e);
    }
    setSaving(false);
  }, [saving, selected, dayId, submitQuizAnswer]);

  useEffect(() => {
    if (isStaff || !quiz) return;
    let mounted = true;
    startOrResumeQuiz({ dayId, sectionIndex }).then(state => {
      if (!mounted) return;
      if (state) {
        const skew = Date.now() - (state.serverNow || Date.now());
        setQuizState({ ...state, clientSkew: skew });
      }
      setLoadingState(false);
    }).catch(err => {
      if (!mounted) return;
      console.error(err);
      if (err.message.includes("Section already completed")) {
        router.push(`/dashboard/days/${dayId}`);
      } else {
        // Any other failure (locked, an empty/removed section, etc.) must
        // still resolve the loading state — otherwise the page is stuck on
        // "LOADING_QUIZ..." forever instead of showing what went wrong.
        setStartError(err.message || "Unable to start this quiz.");
        setLoadingState(false);
      }
    });
    return () => { mounted = false; };
  }, [dayId, sectionIndex, isStaff, startOrResumeQuiz, quiz, router]);

  // Sync timer with server start time
  useEffect(() => {
    const isMultiSection = !!quiz?.sections && sectionIndex !== undefined;
    const currentSection = isMultiSection ? quiz.sections[sectionIndex] : quiz;
    const effectiveTimeLimit = currentSection?.timeLimit ?? quiz?.timeLimit;

    if (progress?.quizCompleted || !quiz || !effectiveTimeLimit || !quizState || saving) return;

    const timer = setInterval(() => {
      const adjustedNow = Date.now() - (quizState.clientSkew || 0);
      const elapsedMs = adjustedNow - quizState.currentQuestionStartTime;
      const limitMs = effectiveTimeLimit * 1000;
      const remaining = Math.max(0, Math.ceil((limitMs - elapsedMs) / 1000));
      
      setTimeLeft(remaining);

      if (remaining <= 0) {
        clearInterval(timer);
        // Force submit when time runs out, but submit what they have selected so far
        handleNext(selected);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [quizState, quiz, sectionIndex, progress, saving, selected, handleNext]);

  // ── Loading ──
  if (quiz === undefined || (loadingState && !isStaff)) return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <p className="font-mono text-[10px] tracking-widest text-black/25 dark:text-white/25 uppercase animate-pulse">
        LOADING_QUIZ...
      </p>
    </div>
  );

  // ── Could not start this quiz ──
  if (startError && !quizState) {
    return (
      <div className="max-w-2xl mx-auto py-20 text-center">
        <p className="font-mono text-[10px] tracking-widest text-red-500/70 uppercase mb-4">
          QUIZ_UNAVAILABLE
        </p>
        <p className="font-mono text-sm text-black/50 dark:text-white/50 mb-8 max-w-md mx-auto">
          {startError === "QUIZ_SECTION_EMPTY"
            ? "This quiz section doesn't have any questions yet. Check back later or contact an admin."
            : startError}
        </p>
        <Link
          href={`/dashboard/days/${dayId}`}
          className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider px-6 py-3 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80 transition-colors"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          BACK_TO_LESSON
        </Link>
      </div>
    );
  }

  // Determine sections (new format) vs flat questions (legacy format)
  const hasQuizContent = quiz && (
    (quiz.sections && quiz.sections.length > 0) ||
    (quiz.questions && quiz.questions.length > 0)
  );

  // ── No quiz ──
  if (!hasQuizContent) {
    return (
      <div className="max-w-2xl mx-auto py-20 text-center">
        <p className="font-mono text-[10px] tracking-widest text-black/25 dark:text-white/25 uppercase mb-8">
          NO_QUIZ_AVAILABLE // CHECK BACK LATER
        </p>
        <Link
          href={`/dashboard/days/${dayId}`}
          className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider px-6 py-3 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80 transition-colors"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          BACK_TO_LESSON
        </Link>
      </div>
    );
  }

  if (isStaff) {
    const isMultiSection = !!quiz?.sections && sectionIndex !== undefined;
    const currentSection = isMultiSection ? quiz.sections[sectionIndex] : quiz;
    const questionsToView = currentSection?.questions || [];

    return (
      <div className="max-w-3xl mx-auto py-12">
        <Link
          href={`/dashboard/days/${dayId}`}
          className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-black/30 dark:text-white/30 hover:text-black dark:hover:text-white transition-colors mb-10"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          BACK_TO_LESSON
        </Link>

        <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-10 bg-[#F8F9FA] dark:bg-[#111111]">
          <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-4">STAFF_VIEW // QUIZ_ANSWERS</p>
          <h2 className="font-display font-black text-2xl tracking-tighter uppercase text-black dark:text-white mb-8">
            Quiz Answer Key {currentSection?.title ? `- ${currentSection.title}` : ""}
          </h2>

          <div className="space-y-6">
            {questionsToView.map((q, idx) => (
              <div key={idx} className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-6 bg-white dark:bg-[#0a0a0a]">
                <p className="font-mono text-[10px] tracking-widest text-black/40 dark:text-white/40 uppercase mb-3">
                  Question {String(idx + 1).padStart(2, "0")}
                </p>
                {q.imageUrl && (
                  <div className="mb-4 rounded-xl overflow-hidden border border-black/[0.06] dark:border-white/[0.06] bg-white dark:bg-[#0a0a0a] inline-block">
                    <img src={q.imageUrl} alt={`Question ${idx + 1}`} className="max-h-56 object-contain" loading="lazy" />
                  </div>
                )}
                <p className="font-display font-bold text-lg tracking-tight text-black dark:text-white mb-5 leading-snug whitespace-pre-wrap">
                  {q.question}
                </p>
                <div className="space-y-2">
                  {q.options.map((opt, optIdx) => {
                    const isCorrect = q.answerIndex === optIdx;
                    let style = "border-black/[0.08] dark:border-white/[0.08] text-black/50 dark:text-white/50";
                    if (isCorrect) {
                      style = "border-green-500 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 font-bold";
                    }
                    return (
                      <div key={optIdx} className={`px-4 py-3 rounded-lg border ${style} flex items-center justify-between transition-colors`}>
                        <div className="flex items-center gap-4">
                          <span className={`font-mono text-[9px] font-bold tracking-widest ${isCorrect ? 'opacity-100' : 'opacity-50'}`}>
                            {String.fromCharCode(65 + optIdx)}
                          </span>
                          <span className="font-mono text-sm tracking-wider">{opt}</span>
                        </div>
                        {isCorrect && (
                          <svg className="w-4 h-4 text-green-500 shrink-0" viewBox="0 0 16 16" fill="none"><path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ── Finished screen ──
  if (progress?.quizCompleted) {
    const finalScore = progress.quizScore || 0;
    const total = progress.quizTotal || (quiz.sections ? quiz.sections.reduce((sum, s) => sum + s.questions.length, 0) : quiz.questions ? quiz.questions.length : 0);
    const pct = Math.round((finalScore / total) * 100);
    const selections = progress.quizAnswers || [];

    return (
      <div className="max-w-2xl mx-auto py-12">
        <Link
          href={`/dashboard/days/${dayId}`}
          className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-black/30 dark:text-white/30 hover:text-black dark:hover:text-white transition-colors mb-10"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          BACK_TO_LESSON
        </Link>

        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-10 bg-[#F8F9FA] dark:bg-[#111111] text-center"
        >
          <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-4">QUIZ_COMPLETE</p>
          
          <div className="relative w-32 h-32 mx-auto mb-8">
            <svg className="w-32 h-32 -rotate-90" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r="52" fill="none" className="stroke-gray-100 dark:stroke-white/10" strokeWidth="8"/>
              <motion.circle
                cx="60" cy="60" r="52" fill="none"
                stroke={pct >= 70 ? "#16a34a" : pct >= 40 ? "#ca8a04" : "#dc2626"}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={`${2 * Math.PI * 52}`}
                initial={{ strokeDashoffset: 2 * Math.PI * 52 }}
                animate={{ strokeDashoffset: 2 * Math.PI * 52 * (1 - pct / 100) }}
                transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display font-black text-3xl tracking-tighter text-black dark:text-white leading-none">{pct}%</span>
              <span className="font-mono text-[9px] text-black/30 dark:text-white/30 uppercase tracking-wider">{finalScore}/{total}</span>
            </div>
          </div>

          <h2 className="font-display font-black text-2xl tracking-tighter uppercase text-black dark:text-white mb-2">
            {pct >= 70 ? "Excellent Work." : pct >= 40 ? "Good Effort." : "Keep Studying."}
          </h2>
          <p className="font-mono text-sm text-black/40 dark:text-white/40 mb-8">
            You answered {finalScore} out of {total} questions correctly.
          </p>

          <div className="flex gap-3 justify-center mb-12">
            <Link
              href={`/dashboard/days/${dayId}`}
              className="font-mono text-[10px] uppercase tracking-wider px-6 py-3 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80 transition-colors"
            >
              BACK_TO_LESSON
            </Link>
          </div>

          <div className="text-left space-y-6 max-w-xl mx-auto">
            <h3 className="font-display font-black text-xl tracking-tight uppercase text-black dark:text-white mb-6 border-b border-black/10 dark:border-white/10 pb-4">
              Review Your Answers
            </h3>
            {selections.map((sel, idx) => (
              <div key={idx} className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-6 bg-white dark:bg-[#0a0a0a]">
                <div className="flex items-center justify-between mb-3">
                  <p className="font-mono text-[10px] tracking-widest text-black/40 dark:text-white/40 uppercase">
                    Question {String(idx + 1).padStart(2, "0")}
                  </p>
                  {sel.selectedIndex === null && (
                    <span className="font-mono text-[9px] tracking-widest text-red-500 uppercase font-bold">Not Answered (Timed Out)</span>
                  )}
                  {sel.selectedIndex !== null && sel.selectedIndex === sel.correctIndex && !sel.isCorrect && (
                    <span className="font-mono text-[9px] tracking-widest text-red-500 uppercase font-bold">Time Expired</span>
                  )}
                </div>
                <p className="font-display font-bold text-lg tracking-tight text-black dark:text-white mb-5 leading-snug whitespace-pre-wrap">
                  {sel.question}
                </p>
                {/* Show image in review if question had one — lookup from quiz data */}
                {(() => {
                  // Find the image URL from the original quiz data
                  let imgUrl = null;
                  if (quiz?.sections) {
                    for (const sec of quiz.sections) {
                      const found = sec.questions?.find(q => q.question === sel.question);
                      if (found?.imageUrl) { imgUrl = found.imageUrl; break; }
                    }
                  } else if (quiz?.questions) {
                    const found = quiz.questions.find(q => q.question === sel.question);
                    if (found?.imageUrl) imgUrl = found.imageUrl;
                  }
                  return imgUrl ? (
                    <div className="mb-4 rounded-xl overflow-hidden border border-black/[0.06] dark:border-white/[0.06] bg-white dark:bg-[#0a0a0a] inline-block">
                      <img src={imgUrl} alt="" className="max-h-48 object-contain" loading="lazy" />
                    </div>
                  ) : null;
                })()}
                <div className="space-y-2">
                  {sel.options.map((opt, optIdx) => {
                    const isSelected = sel.selectedIndex === optIdx;
                    const isCorrectAnswer = sel.correctIndex === optIdx;
                    const gotPoints = sel.isCorrect;

                    let style = "border-black/[0.08] dark:border-white/[0.08] text-black/50 dark:text-white/50";
                    
                    if (isCorrectAnswer && gotPoints) {
                      style = "border-green-500 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 font-bold";
                    } else if (isSelected && !gotPoints) {
                      style = "border-red-500 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 font-bold";
                    } else if (isCorrectAnswer && !isSelected) {
                      style = "border-green-500/50 bg-green-50/50 dark:bg-green-900/10 text-green-700/70 dark:text-green-400/70 border-dashed";
                    }

                    return (
                      <div key={optIdx} className={`px-4 py-3 rounded-lg border ${style} flex items-center justify-between transition-colors`}>
                        <div className="flex items-center gap-4">
                          <span className={`font-mono text-[9px] font-bold tracking-widest ${isCorrectAnswer || isSelected ? 'opacity-100' : 'opacity-50'}`}>
                            {String.fromCharCode(65 + optIdx)}
                          </span>
                          <span className="font-mono text-sm tracking-wider">{opt}</span>
                        </div>
                        {isCorrectAnswer && gotPoints && (
                          <svg className="w-4 h-4 text-green-500 shrink-0" viewBox="0 0 16 16" fill="none"><path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        )}
                        {isSelected && !gotPoints && (
                          <svg className="w-4 h-4 text-red-500 shrink-0" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8m0-8l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        )}
                        {!isSelected && isCorrectAnswer && (
                          <span className="font-mono text-[9px] uppercase tracking-widest text-green-600/70 dark:text-green-400/70 font-bold">Correct Answer</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      </div>
    );
  }

  // ── Quiz in progress ──
  // quizState is set asynchronously by startOrResumeQuiz (see the effect
  // above); until it resolves, show a loading state instead of a blank
  // screen — a silent `return null` here was indistinguishable from a
  // genuinely broken quiz to a student watching the page load.
  if (!quizState) return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <p className="font-mono text-[10px] tracking-widest text-black/25 dark:text-white/25 uppercase animate-pulse">
        LOADING_QUIZ...
      </p>
    </div>
  );

  const isMultiSection = !!quiz?.sections && sectionIndex !== undefined;
  const currentSection = isMultiSection ? quiz.sections[sectionIndex] : quiz;
  const questions = currentSection?.questions || [];
  const total = questions.length;
  const currentIndex = quizState.currentIndex;
  const current = questions[currentIndex];

  // The section/question this student's in-progress state points at no
  // longer exists — e.g. an admin edited or shortened the quiz after the
  // student started it, or the section index in the URL doesn't match the
  // quiz's current sections. Previously this silently rendered a blank
  // page; show a clear message and a way back/reset instead.
  if (!current) {
    return (
      <div className="max-w-2xl mx-auto py-20 text-center">
        <p className="font-mono text-[10px] tracking-widest text-red-500/70 uppercase mb-4">
          QUIZ_CONTENT_CHANGED
        </p>
        <p className="font-mono text-sm text-black/50 dark:text-white/50 mb-8 max-w-md mx-auto">
          This quiz was updated after you started it, so your in-progress attempt no longer matches its questions.
          {isStaff ? " Ask an admin to reset this student's quiz attempt, or reset it yourself from the Quiz Results page." : " Please contact an admin or volunteer to reset your attempt so you can retake it."}
        </p>
        <Link
          href={`/dashboard/days/${dayId}`}
          className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider px-6 py-3 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80 transition-colors"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          BACK_TO_LESSON
        </Link>
      </div>
    );
  }

  const isLast = currentIndex === total - 1;
  const progressPct = ((currentIndex) / total) * 100;

  // handleNext moved up

  const isComprehensiveSection = currentSection?.type === "comprehensive" || currentSection?.isComprehensive;
  const wrapperClass = isComprehensiveSection
    ? "max-w-6xl mx-auto py-10 px-4 grid grid-cols-1 lg:grid-cols-2 gap-8 items-start"
    : "max-w-2xl mx-auto py-10 px-4";

  return (
    <div className={wrapperClass}>
      
      {/* Passage Side (Only for comprehensive) */}
      {isComprehensiveSection && (
        <div className="lg:sticky lg:top-8 flex flex-col max-h-[50vh] lg:max-h-[calc(100vh-4rem)]">
          <Link
            href={`/dashboard/days/${dayId}`}
            className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-black/30 dark:text-white/30 hover:text-black dark:hover:text-white transition-colors mb-6 shrink-0"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            BACK_TO_LESSON
          </Link>

          <div className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-6 bg-[#F8F9FA] dark:bg-[#111111] overflow-y-auto flex-1">
            <p className="font-mono text-[9px] tracking-[0.3em] text-black/40 dark:text-white/40 uppercase mb-4 sticky top-0 bg-[#F8F9FA] dark:bg-[#111111] pb-2 font-bold border-b border-black/5 dark:border-white/5">READING_PASSAGE</p>
            <div className="font-mono text-sm text-black/80 dark:text-white/80 leading-relaxed whitespace-pre-wrap">
              {currentSection.passage}
            </div>
          </div>
        </div>
      )}

      {/* Question Side */}
      <div className={isComprehensiveSection ? "flex flex-col mt-4 lg:mt-0" : ""}>
        
        {!isComprehensiveSection && (
          <Link
            href={`/dashboard/days/${dayId}`}
            className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-black/30 dark:text-white/30 hover:text-black dark:hover:text-white transition-colors mb-8"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            BACK_TO_LESSON
          </Link>
        )}

      {/* Progress bar */}
      <div className="mb-8">
        <div className="flex justify-between items-baseline mb-2">
          <span className="font-mono text-[9px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">
            QUESTION_{String(currentIndex + 1).padStart(2, "0")}_OF_{String(total).padStart(2, "0")}
          </span>
          {timeLeft !== null && (
            <span className={`font-mono text-[10px] tracking-widest font-bold ${timeLeft <= 5 ? "text-red-500 animate-pulse" : "text-black/50 dark:text-white/50"}`}>
              TIME_LEFT: {timeLeft}s
            </span>
          )}
        </div>
        <div className="h-[2px] w-full bg-black/5 dark:bg-white/5 rounded-full overflow-hidden">
          <motion.div
            animate={{ width: `${progressPct}%` }}
            transition={{ duration: 0.4, ease: "easeOut" }}
            className="h-full bg-black dark:bg-white rounded-full"
          />
        </div>
      </div>

      {/* Question card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentIndex}
          initial={{ opacity: 0, x: 30 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -30 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-8 bg-white dark:bg-[#0a0a0a]"
        >
          <p className="font-mono text-[9px] tracking-[0.3em] text-black/25 dark:text-white/25 uppercase mb-4">QUESTION</p>

          {/* Question Image */}
          {current.imageUrl && (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="mb-5 rounded-xl overflow-hidden border border-black/[0.06] dark:border-white/[0.06] bg-[#F8F9FA] dark:bg-[#111111] inline-block"
            >
              <img
                src={current.imageUrl}
                alt={`Question ${currentIndex + 1}`}
                className="max-h-64 w-auto object-contain"
                loading="eager"
              />
            </motion.div>
          )}

          <h2 className="font-display font-black text-2xl tracking-tight text-black dark:text-white mb-8 leading-snug whitespace-pre-wrap">
            {current.question}
          </h2>

          <div className="space-y-3">
            {current.options.map((opt, idx) => {
              const isSelected = selected === idx;

              let cls = "border-black/[0.08] dark:border-white/[0.08] bg-[#F8F9FA] dark:bg-[#111111] hover:border-black/20 dark:hover:border-white/20 hover:bg-white dark:hover:bg-[#151515] text-black/70 dark:text-white/70";
              if (isSelected) cls = "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black";

              return (
                <button
                  key={idx}
                  onClick={() => setSelected(idx)}
                  disabled={saving}
                  className={`w-full text-left px-5 py-4 rounded-xl border transition-all flex items-center justify-between group ${cls} ${!saving ? "cursor-pointer" : "cursor-default opacity-80"}`}
                >
                  <div className="flex items-center gap-4">
                    <span className={`font-mono text-[9px] font-bold tracking-widest w-5 shrink-0 ${
                      isSelected ? "text-white/70 dark:text-black/70" : "text-black/25 dark:text-white/25"
                    }`}>
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="font-mono text-sm font-bold tracking-wider">{opt}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Next button */}
          <AnimatePresence>
            {selected !== null && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="mt-8 pt-6 border-t border-black/[0.06] dark:border-white/[0.06] flex justify-end"
              >
                <button
                  onClick={() => handleNext()}
                  disabled={saving}
                  className="font-mono text-[10px] uppercase tracking-wider px-8 py-3 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80 transition-colors disabled:opacity-50 flex items-center gap-3"
                >
                  {saving ? "SAVING..." : isLast ? "FINISH_QUIZ" : "NEXT_QUESTION"}
                  {!saving && (
                    <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                      <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  )}
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </AnimatePresence>
      </div>
    </div>
  );
}
