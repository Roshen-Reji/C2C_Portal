"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../../convex/_generated/api";
import { useParams } from "next/navigation";
import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import dynamic from "next/dynamic";
import LinkifiedText from "@/components/LinkifiedText";
import { getDayDeadlineState } from "../../../../../../convex/deadlines";

// Dynamically load Monaco Editor to prevent SSR issues in Next.js
const MonacoEditor = dynamic(() => import("@monaco-editor/react"), { ssr: false });

const LANGUAGE_OPTIONS = [
  { id: "python", label: "Python 3", monacoLang: "python" },
  { id: "javascript", label: "JavaScript (Node)", monacoLang: "javascript" },
  { id: "typescript", label: "TypeScript", monacoLang: "typescript" },
  { id: "cpp", label: "C++ (GCC)", monacoLang: "cpp" },
  { id: "c", label: "C (Clang)", monacoLang: "c" },
  { id: "java", label: "Java", monacoLang: "java" },
  { id: "go", label: "Go", monacoLang: "go" },
  { id: "rust", label: "Rust", monacoLang: "rust" },
];

const STARTER_TEMPLATES = {
  python: `# Write your solution here\ndef solve():\n    pass\n\nif __name__ == "__main__":\n    solve()\n`,
  javascript: `// Write your solution here\nfunction solve() {\n    \n}\n\nsolve();\n`,
  typescript: `// Write your solution here\nfunction solve(): void {\n    \n}\n\nsolve();\n`,
  cpp: `#include <iostream>\n#include <vector>\n#include <string>\n\nusing namespace std;\n\nint main() {\n    // Write your solution here\n    \n    return 0;\n}\n`,
  c: `#include <stdio.h>\n#include <stdlib.h>\n\nint main() {\n    // Write your solution here\n    \n    return 0;\n}\n`,
  java: `import java.util.*;\n\npublic class Solution {\n    public static void main(String[] args) {\n        // Write your solution here\n    }\n}\n`,
  go: `package main\n\nimport "fmt"\n\nfunc main() {\n    // Write your solution here\n}\n`,
  rust: `fn main() {\n    // Write your solution here\n}\n`,
};

const isStarter = (code) => Object.values(STARTER_TEMPLATES).includes(code);

// How long typing must pause before the draft is autosaved.
const AUTOSAVE_DELAY_MS = 1200;

// Maps backend errors to messages a student can act on.
function submitErrorMessage(err) {
  const msg = err?.message || "";
  if (msg.includes("CODING_ALREADY_REVIEWED")) return "This answer has already been marked and can no longer be changed.";
  if (msg.includes("CODING_TIME_UP")) return "Time is up for this coding round.";
  if (msg.includes("CODING_LOCKED")) return "This coding round is locked because the submission deadline has passed.";
  if (msg.includes("CODING_DIFFICULTY_NOT_SET")) return "Pick your coding level on the roadmap first.";
  if (msg.includes("CODING_DAY_NOT_FOR_YOUR_LEVEL")) return "This day is not for your coding level.";
  return "Failed to submit your code. Please try again.";
}

/**
 * The coding environment for one day: a question list, the question, and an
 * editor. Code autosaves as a private draft; it only reaches reviewers when
 * the student submits it (and can be resubmitted until it is marked).
 *
 * When the admin sets a timer it behaves like the day quizzes: the start time
 * is stored on the server, so refreshing or leaving does not reset it, and
 * when it runs out every unsubmitted answer is submitted and the editor locks.
 */
export default function StudentCodingPage() {
  const params = useParams();
  const dayId = params.dayId;

  const user = useQuery(api.users.current);
  const day = useQuery(api.content.getDay, { dayId });
  const questions = useQuery(api.coding.getCodingQuestionsForRound, { dayId });
  const existingSubmissions = useQuery(api.coding.getMyCodingSubmissions, { dayId });
  const existingDrafts = useQuery(api.coding.getMyCodingDrafts, { dayId });

  const startOrResumeRound = useMutation(api.coding.startOrResumeCodingRound);
  const submitAnswerMutation = useMutation(api.coding.submitCodingAnswer);
  const saveDraftMutation = useMutation(api.coding.saveCodingDraft);
  const discardDraftMutation = useMutation(api.coding.discardCodingDraft);

  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);

  // Per-question editor state, keyed by question id.
  const [codes, setCodes] = useState({});
  const [languages, setLanguages] = useState({});
  const [draftState, setDraftState] = useState({}); // { [qId]: "saving" | "saved" | "error" }
  const [isSubmitting, setIsSubmitting] = useState(false);
  const draftTimers = useRef({});
  const pendingDrafts = useRef({}); // edits waiting for the autosave delay
  const loadedQuestions = useRef(new Set());

  // Round timer, anchored on the server like the quiz timer.
  const [round, setRound] = useState(null); // { endsAt, locked, clientSkew }
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [timeLeft, setTimeLeft] = useState(null);
  const [timeUp, setTimeUp] = useState(false);
  const [showTimeUpNotice, setShowTimeUpNotice] = useState(false);

  // Anti-cheat state
  const [tabSwitchWarning, setTabSwitchWarning] = useState(false);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [toast, setToast] = useState("");
  const isSubmittingRef = useRef(false);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? "" : cur));
    }, 3000);
  }, []);

  const questionList = questions || [];
  const questionCount = questionList.length;
  const activeQuestion = questionList[activeQuestionIndex];
  const activeQId = activeQuestion?._id;

  const submissionFor = (qId) => existingSubmissions?.find((s) => s.questionId === qId);
  const langFor = (qId) => languages[qId] || "python";
  const codeFor = (qId) => (codes[qId] !== undefined ? codes[qId] : STARTER_TEMPLATES[langFor(qId)] || "");

  const isStudentUser = !!user && (!user.role || user.role === "student");
  const serverAdjustedNow = clockNow - (round?.clientSkew || 0);
  const deadlineState = getDayDeadlineState(day, serverAdjustedNow);
  const dayLocked = Boolean(isStudentUser && round && (day ? deadlineState.isLockedAfter : round.locked));

  const activeSubmission = activeQId ? submissionFor(activeQId) : undefined;
  const isReviewed = activeSubmission?.status === "Reviewed";
  const currentLang = activeQId ? langFor(activeQId) : "python";
  const currentCode = activeQId ? codeFor(activeQId) : "";
  const roundClosed = timeUp || dayLocked;
  const editorLocked = isReviewed || roundClosed;

  // True when the editor holds something different from what was submitted
  // (or something real that was never submitted).
  const hasUnsubmittedChanges = (qId) => {
    const sub = submissionFor(qId);
    if (sub?.status === "Reviewed") return false;
    const code = codeFor(qId);
    if (sub) return code !== sub.code || langFor(qId) !== sub.language;
    return code.trim() !== "" && !isStarter(code);
  };

  // Open (or resume) the round once, like startOrResumeQuiz.
  useEffect(() => {
    let mounted = true;
    startOrResumeRound({ dayId })
      .then((res) => {
        if (!mounted || !res) return;
        setRound({ endsAt: res.endsAt, locked: res.locked, clientSkew: Date.now() - res.serverNow });
        setClockNow(Date.now());
        if (res.timeUp) setTimeUp(true);
      })
      .catch((err) => {
        console.error(err);
        if (mounted) {
          setRound({ endsAt: null, locked: false, clientSkew: 0 });
        }
      });
    return () => { mounted = false; };
  }, [dayId, startOrResumeRound]);

  // Keep server-aligned clock advancing so reactive day deadlines stay accurate while the editor is open.
  useEffect(() => {
    const interval = setInterval(() => setClockNow(Date.now()), 15000);
    return () => clearInterval(interval);
  }, []);

  // Load each question's saved code once: the newer of its draft and its
  // submission. Later query updates never overwrite what is being typed.
  useEffect(() => {
    if (!existingSubmissions || !existingDrafts || !questions) return;
    const codeMap = {};
    const langMap = {};
    for (const q of questions) {
      if (loadedQuestions.current.has(q._id)) continue;
      loadedQuestions.current.add(q._id);
      const sub = existingSubmissions.find((s) => s.questionId === q._id);
      const draft = existingDrafts.find((d) => d.questionId === q._id);
      const useDraft = draft && sub?.status !== "Reviewed" && (!sub || draft.updatedAt > sub.submittedAt);
      const source = useDraft ? draft : sub;
      if (source) {
        codeMap[q._id] = source.code;
        langMap[q._id] = source.language;
      }
    }
    if (Object.keys(codeMap).length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCodes((prev) => ({ ...codeMap, ...prev }));
      setLanguages((prev) => ({ ...langMap, ...prev }));
    }
  }, [existingSubmissions, existingDrafts, questions]);

  // Submit every answer with unsubmitted changes. Runs when time runs out;
  // the server also submits saved drafts on its own at the deadline, so work
  // is not lost if the page was closed.
  const submitAllPending = async () => {
    isSubmittingRef.current = true;
    Object.values(draftTimers.current).forEach(clearTimeout);
    draftTimers.current = {};
    pendingDrafts.current = {};
    for (const q of questionList) {
      if (!hasUnsubmittedChanges(q._id)) continue;
      try {
        await submitAnswerMutation({ dayId, questionId: q._id, code: codeFor(q._id), language: langFor(q._id) });
      } catch (e) {
        console.error("Auto-submit error:", e);
      }
    }
    isSubmittingRef.current = false;
  };

  // Countdown from the server's end time.
  useEffect(() => {
    if (!round?.endsAt || timeUp) return;
    const tick = () => {
      const now = Date.now() - (round.clientSkew || 0);
      const remaining = Math.max(0, Math.ceil((round.endsAt - now) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
        setTimeUp(true);
        setShowTimeUpNotice(true);
        submitAllPending();
      }
    };
    const interval = setInterval(tick, 1000);
    tick();
    return () => clearInterval(interval);
    // submitAllPending reads the latest state when it runs; restarting the
    // interval on every keystroke is unnecessary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, timeUp]);

  const saveDraftNow = useCallback(async (qId, code, language) => {
    clearTimeout(draftTimers.current[qId]);
    delete draftTimers.current[qId];
    delete pendingDrafts.current[qId];
    setDraftState((prev) => ({ ...prev, [qId]: "saving" }));
    try {
      const res = await saveDraftMutation({ dayId, questionId: qId, code, language });
      if (!res.saved) {
        setDraftState((prev) => ({ ...prev, [qId]: "error" }));
        if (res.reason === "CODING_TIME_UP") setTimeUp(true);
        return;
      }
      setDraftState((prev) => ({ ...prev, [qId]: "saved" }));
    } catch (e) {
      console.error(e);
      setDraftState((prev) => ({ ...prev, [qId]: "error" }));
    }
  }, [dayId, saveDraftMutation]);

  const scheduleDraftSave = (qId, code, language) => {
    clearTimeout(draftTimers.current[qId]);
    pendingDrafts.current[qId] = { code, language };
    setDraftState((prev) => ({ ...prev, [qId]: "pending" }));
    draftTimers.current[qId] = setTimeout(() => saveDraftNow(qId, code, language), AUTOSAVE_DELAY_MS);
  };

  const handleCodeChange = (newCode) => {
    if (!activeQId || editorLocked) return;
    setCodes((prev) => ({ ...prev, [activeQId]: newCode }));
    scheduleDraftSave(activeQId, newCode ?? "", currentLang);
  };

  const handleLanguageChange = (newLang) => {
    if (!activeQId || editorLocked) return;
    setLanguages((prev) => ({ ...prev, [activeQId]: newLang }));
    // Swap the starter template if the student hasn't written anything yet
    let code = currentCode;
    if (codes[activeQId] === undefined || isStarter(codes[activeQId])) {
      code = STARTER_TEMPLATES[newLang];
      setCodes((prev) => ({ ...prev, [activeQId]: code }));
    }
    scheduleDraftSave(activeQId, code, newLang);
  };

  const goToQuestion = useCallback((idx) => {
    if (questionCount === 0) return;
    setActiveQuestionIndex(Math.max(0, Math.min(questionCount - 1, idx)));
  }, [questionCount]);

  const handleSubmitAnswer = async () => {
    if (!activeQuestion || editorLocked || isSubmitting) return;
    if (!currentCode.trim() || isStarter(currentCode)) {
      showToast("Write your solution before submitting.");
      return;
    }
    setIsSubmitting(true);
    clearTimeout(draftTimers.current[activeQId]);
    delete draftTimers.current[activeQId];
    delete pendingDrafts.current[activeQId];
    try {
      await submitAnswerMutation({ dayId, questionId: activeQId, code: currentCode, language: currentLang });
      setDraftState((prev) => ({ ...prev, [activeQId]: undefined }));
      showToast(activeQuestion.counts ? "✓ Submitted for review" : "✓ Practice answer saved");
    } catch (err) {
      console.error(err);
      if (err?.message?.includes("CODING_TIME_UP")) setTimeUp(true);
      alert(submitErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Go back to the last submitted version and drop the draft.
  const handleRevert = async () => {
    if (!activeSubmission || editorLocked) return;
    if (!confirm("Discard your changes and go back to the answer you submitted?")) return;
    clearTimeout(draftTimers.current[activeQId]);
    delete draftTimers.current[activeQId];
    delete pendingDrafts.current[activeQId];
    setCodes((prev) => ({ ...prev, [activeQId]: activeSubmission.code }));
    setLanguages((prev) => ({ ...prev, [activeQId]: activeSubmission.language }));
    setDraftState((prev) => ({ ...prev, [activeQId]: undefined }));
    try {
      await discardDraftMutation({ questionId: activeQId });
    } catch (e) {
      console.error(e);
    }
  };

  const handleReset = () => {
    if (!activeQId || editorLocked) return;
    if (!confirm("Clear the editor and start again from the template?")) return;
    const code = STARTER_TEMPLATES[currentLang] || "";
    setCodes((prev) => ({ ...prev, [activeQId]: code }));
    scheduleDraftSave(activeQId, code, currentLang);
  };

  // Keyboard: Alt+←/→ switch questions, Ctrl/Cmd+S saves the draft,
  // Ctrl/Cmd+Enter submits. Plus the anti-cheat blocks.
  const latest = useRef({});
  useEffect(() => {
    latest.current = { activeQuestionIndex, activeQId, currentCode, currentLang, editorLocked, handleSubmitAnswer };
  });

  useEffect(() => {
    if (questionCount === 0) return;

    const handleVisibilityChange = () => {
      if (document.hidden && !isSubmittingRef.current) {
        setTabSwitchCount((prev) => prev + 1);
        setTabSwitchWarning(true);
      }
    };

    const handleWindowBlur = () => {
      if (isSubmittingRef.current) return;
      setTabSwitchCount((prev) => prev + 1);
      setTabSwitchWarning(true);
    };

    const handleContextMenu = (e) => {
      e.preventDefault();
      showToast("Right-click is disabled in the coding environment.");
    };

    const handleKeyDown = (e) => {
      const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const isModifier = isMac ? e.metaKey : e.ctrlKey;
      const cur = latest.current;

      if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        e.stopPropagation();
        goToQuestion(cur.activeQuestionIndex + (e.key === "ArrowRight" ? 1 : -1));
        return;
      }

      if (isModifier && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        e.stopPropagation();
        if (cur.activeQId && !cur.editorLocked) saveDraftNow(cur.activeQId, cur.currentCode, cur.currentLang);
        return;
      }

      if (isModifier && e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        cur.handleSubmitAnswer();
        return;
      }

      if (isModifier && (e.key === "v" || e.key === "V")) {
        e.preventDefault();
        showToast("Paste is disabled. Write your code manually!");
        return;
      }

      if (
        e.key === "F12" ||
        (isModifier && e.shiftKey && (e.key === "I" || e.key === "i" || e.key === "J" || e.key === "j" || e.key === "C" || e.key === "c"))
      ) {
        e.preventDefault();
        showToast("Developer tools are disabled.");
      }
    };

    const handlePaste = (e) => {
      e.preventDefault();
      showToast("Paste is disabled. Write your code manually!");
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    document.addEventListener("contextmenu", handleContextMenu);
    // Capture phase so shortcuts work while the editor has focus.
    window.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("paste", handlePaste);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      document.removeEventListener("contextmenu", handleContextMenu);
      window.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("paste", handlePaste);
    };
  }, [questionCount, goToQuestion, saveDraftNow, showToast]);

  // Save any edit still waiting for autosave when the student leaves the page.
  useEffect(() => {
    const timers = draftTimers.current;
    const pending = pendingDrafts.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
      for (const [questionId, draft] of Object.entries(pending)) {
        saveDraftMutation({ dayId, questionId, ...draft }).catch(() => {});
      }
    };
  }, [dayId, saveDraftMutation]);

  const formatTimer = (seconds) => {
    if (seconds === null || seconds === undefined) return "--:--";
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const mmss = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return h > 0 ? `${h}:${mmss}` : mmss;
  };

  const statusFor = (q) => {
    const sub = submissionFor(q._id);
    const maxPts = q.maxPoints ?? 10;
    if (sub?.status === "Reviewed") {
      return { label: `MARKED ${sub.pointsAwarded ?? 0} / ${maxPts}`, tone: "reviewed" };
    }
    const changed = hasUnsubmittedChanges(q._id);
    if (sub && !changed) {
      return { label: q.counts ? "SUBMITTED • AWAITING REVIEW" : "SUBMITTED • PRACTICE", tone: "submitted" };
    }
    if (sub && changed) return { label: "EDITED • NOT RESUBMITTED", tone: "draft" };
    if (changed) return { label: "DRAFT • NOT SUBMITTED", tone: "draft" };
    return { label: "NOT STARTED", tone: "empty" };
  };

  const toneDot = {
    reviewed: "bg-emerald-500",
    submitted: "bg-blue-500",
    draft: "bg-amber-500",
    empty: "bg-black/15 dark:bg-white/20",
  };

  if (day === undefined || questions === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 bg-white dark:bg-[#070707]">
        <p className="font-mono text-xs uppercase tracking-widest text-black/30 dark:text-white/30">
          LOADING_CODING_ENVIRONMENT...
        </p>
      </div>
    );
  }

  if (questionCount === 0) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-8 text-center bg-white dark:bg-[#070707] text-black dark:text-white">
        <p className="font-mono text-xs uppercase tracking-widest text-black/30 dark:text-white/30 mb-3">
          NO_CODING_QUESTIONS
        </p>
        <p className="font-mono text-xs text-black/50 dark:text-white/50 max-w-sm mb-4">
          There are no coding questions for you on this day yet.
        </p>
        <Link
          href={`/dashboard/days/${dayId}`}
          className="font-mono text-xs uppercase tracking-wider px-4 py-2 rounded-lg border border-black/20 dark:border-white/20 hover:bg-black dark:hover:bg-white hover:text-white dark:hover:text-black transition-all"
        >
          BACK_TO_DAY
        </Link>
      </div>
    );
  }

  const activeStatus = statusFor(activeQuestion);
  const submittedCount = questionList.filter((q) => {
    const tone = statusFor(q).tone;
    return tone === "submitted" || tone === "reviewed";
  }).length;
  const activeChanged = hasUnsubmittedChanges(activeQId);
  const draftLabel = {
    pending: "EDITING...",
    saving: "SAVING DRAFT...",
    saved: "DRAFT SAVED",
    error: "DRAFT NOT SAVED",
  }[draftState[activeQId]];

  return (
    <div className="h-screen flex flex-col bg-[#F9F9F9] dark:bg-[#070707] text-black dark:text-white select-none">
      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full bg-black dark:bg-white text-white dark:text-black font-mono text-xs uppercase tracking-wider shadow-2xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tab Switch Warning Overlay */}
      <AnimatePresence>
        {tabSwitchWarning && !showTimeUpNotice && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
          >
            <div className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-[#111111] border-2 border-red-500 text-center shadow-2xl">
              <h3 className="font-display font-black text-lg uppercase tracking-tight text-red-600 dark:text-red-400">
                Tab Switch Detected ({tabSwitchCount})
              </h3>
              <p className="font-mono text-xs text-black/60 dark:text-white/60 mt-2 leading-relaxed">
                Leaving the coding environment is monitored. Please stay on this page while you solve the questions.
                {round?.endsAt && " The timer keeps running while you are away."}
              </p>
              <button
                type="button"
                onClick={() => setTabSwitchWarning(false)}
                className="mt-5 w-full font-mono text-xs uppercase tracking-wider py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold transition-colors"
              >
                RETURN_TO_CODING
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Time Up Notice */}
      <AnimatePresence>
        {showTimeUpNotice && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
          >
            <div className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-[#111111] border-2 border-black dark:border-white text-center shadow-2xl">
              <h3 className="font-display font-black text-lg uppercase tracking-tight">Time&apos;s Up</h3>
              <p className="font-mono text-xs text-black/60 dark:text-white/60 mt-2 leading-relaxed">
                Your unsubmitted answers have been submitted automatically. The editor is now read-only.
              </p>
              <button
                type="button"
                onClick={() => setShowTimeUpNotice(false)}
                className="mt-5 w-full font-mono text-xs uppercase tracking-wider py-2.5 rounded-xl bg-black dark:bg-white text-white dark:text-black font-bold"
              >
                OK
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Bar */}
      <header className="h-14 border-b border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0c0c0c] px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={`/dashboard/days/${dayId}`}
            className="p-1.5 rounded-lg text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            title="Back to day"
          >
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
              <path d="M10 13L5 8l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </Link>
          <span className="font-display font-black text-sm uppercase tracking-tight truncate">{day?.title}</span>
          <span className="hidden sm:inline font-mono text-[10px] uppercase tracking-wider text-black/40 dark:text-white/40 shrink-0">
            {submittedCount}/{questionCount} SUBMITTED
          </span>
        </div>

        {round?.endsAt ? (
          <div
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg border font-mono text-xs font-bold tracking-wider shrink-0 ${
              timeUp || dayLocked
                ? "border-black/20 dark:border-white/20 text-black/60 dark:text-white/60"
                : timeLeft !== null && timeLeft < 300
                ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 animate-pulse"
                : "border-black/10 dark:border-white/10 bg-black/5 dark:bg-white/5 text-black/80 dark:text-white/80"
            }`}
            title="Round timer. It started when you first opened this round and keeps running if you leave."
          >
            {dayLocked ? "LOCKED" : timeUp ? "TIME_UP" : `TIME_LEFT ${formatTimer(timeLeft)}`}
          </div>
        ) : dayLocked ? (
          <span className="font-mono text-[10px] uppercase tracking-wider text-red-600 dark:text-red-400 shrink-0">LOCKED</span>
        ) : deadlineState.isLateGrace ? (
          <span className="font-mono text-[10px] uppercase tracking-wider text-orange-600 dark:text-orange-400 shrink-0">LATE_PERIOD</span>
        ) : null}
      </header>

      {/* Question strip on small screens */}
      <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto px-3 py-2 border-b border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0c0c0c] shrink-0">
        {questionList.map((q, idx) => (
          <button
            key={q._id}
            type="button"
            onClick={() => goToQuestion(idx)}
            className={`font-mono text-[11px] uppercase tracking-wider px-3 py-1.5 rounded-md flex items-center gap-1.5 shrink-0 ${
              idx === activeQuestionIndex
                ? "bg-black dark:bg-white text-white dark:text-black font-bold"
                : "bg-black/5 dark:bg-white/5 text-black/60 dark:text-white/60"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${toneDot[statusFor(q).tone]}`} />
            Q{idx + 1}
          </button>
        ))}
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Question list */}
        <nav className="hidden lg:flex w-60 shrink-0 flex-col border-r border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0a0a0a]">
          <p className="px-4 pt-4 pb-2 font-mono text-[9px] tracking-[0.25em] uppercase text-black/40 dark:text-white/40">
            QUESTIONS
          </p>
          <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
            {questionList.map((q, idx) => {
              const status = statusFor(q);
              const isActive = idx === activeQuestionIndex;
              return (
                <button
                  key={q._id}
                  type="button"
                  onClick={() => goToQuestion(idx)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors ${
                    isActive
                      ? "bg-black dark:bg-white text-white dark:text-black"
                      : "hover:bg-black/5 dark:hover:bg-white/5 text-black/70 dark:text-white/70"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${toneDot[status.tone]}`} />
                    <span className="font-mono text-[10px] font-bold shrink-0">Q{idx + 1}</span>
                    <span className="font-mono text-[11px] truncate">{q.title}</span>
                  </div>
                  <p className={`font-mono text-[9px] uppercase tracking-wider mt-1 pl-4 ${isActive ? "opacity-70" : "text-black/40 dark:text-white/40"}`}>
                    {q.counts ? `${q.maxPoints ?? 10} PTS • ` : ""}{status.label}
                  </p>
                </button>
              );
            })}
          </div>
          <p className="px-4 py-3 border-t border-black/[0.06] dark:border-white/[0.06] font-mono text-[9px] leading-relaxed text-black/40 dark:text-white/40">
            Alt + ← / → switch question<br />
            Ctrl + S save draft • Ctrl + Enter submit
          </p>
        </nav>

        <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 overflow-hidden">
          {/* The question */}
          <div className="h-full flex flex-col border-r border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#090909] overflow-hidden">
            <div className="flex-1 overflow-y-auto p-6">
              <div className="flex flex-wrap items-center gap-2 mb-4">
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-black/40 dark:text-white/40">
                  QUESTION {activeQuestionIndex + 1} OF {questionCount}
                </span>
                {activeQuestion.counts ? (
                  <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold">
                    MAX {activeQuestion.maxPoints ?? 10} PTS
                  </span>
                ) : (
                  <span
                    className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-bold"
                    title="You're browsing another department, year or level. Answers here are for practice only."
                  >
                    PRACTICE • NOT SCORED
                  </span>
                )}
                <span
                  className={`font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded font-bold ${
                    activeStatus.tone === "reviewed"
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : activeStatus.tone === "submitted"
                      ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                      : activeStatus.tone === "draft"
                      ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                      : "bg-black/5 dark:bg-white/10 text-black/40 dark:text-white/40"
                  }`}
                >
                  {activeStatus.label}
                </span>
              </div>

              <h1 className="font-display font-black text-xl md:text-2xl uppercase tracking-tight text-black dark:text-white mb-6">
                {activeQuestion.title}
              </h1>

              <div className="font-mono text-xs leading-relaxed text-black/70 dark:text-white/70 whitespace-pre-wrap mb-6">
                <LinkifiedText>{activeQuestion.description}</LinkifiedText>
              </div>

              {activeQuestion.sampleInput && (
                <div className="mb-4">
                  <p className="font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                    SAMPLE_INPUT
                  </p>
                  <pre className="p-3.5 rounded-lg bg-black/[0.03] dark:bg-black text-[11px] font-mono border border-black/[0.06] dark:border-white/[0.06] text-black/90 dark:text-white/90 overflow-x-auto">
                    {activeQuestion.sampleInput}
                  </pre>
                </div>
              )}

              {activeQuestion.sampleOutput && (
                <div className="mb-4">
                  <p className="font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                    SAMPLE_OUTPUT
                  </p>
                  <pre className="p-3.5 rounded-lg bg-black/[0.03] dark:bg-black text-[11px] font-mono border border-black/[0.06] dark:border-white/[0.06] text-black/90 dark:text-white/90 overflow-x-auto">
                    {activeQuestion.sampleOutput}
                  </pre>
                </div>
              )}
            </div>

            {/* Prev / Next */}
            <div className="shrink-0 px-6 py-3 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={activeQuestionIndex === 0}
                onClick={() => goToQuestion(activeQuestionIndex - 1)}
                className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors disabled:opacity-30 flex items-center gap-1.5"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                  <path d="M10 13L5 8l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                PREV
              </button>
              <span className="font-mono text-[10px] text-black/40 dark:text-white/40">
                {activeQuestionIndex + 1} / {questionCount}
              </span>
              <button
                type="button"
                disabled={activeQuestionIndex === questionCount - 1}
                onClick={() => goToQuestion(activeQuestionIndex + 1)}
                className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:opacity-85 transition-opacity disabled:opacity-30 flex items-center gap-1.5"
              >
                NEXT
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                  <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            </div>
          </div>

          {/* The editor */}
          <div className="h-full flex flex-col bg-[#1e1e1e] min-h-[400px]">
            <div className="h-11 bg-[#252526] border-b border-[#333333] px-3 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <select
                  value={currentLang}
                  onChange={(e) => handleLanguageChange(e.target.value)}
                  disabled={editorLocked}
                  className="bg-[#1e1e1e] text-white font-mono text-[11px] px-2.5 py-1 rounded border border-[#3e3e42] outline-none focus:border-[#007acc] transition-colors disabled:opacity-50"
                >
                  {LANGUAGE_OPTIONS.map((lang) => (
                    <option key={lang.id} value={lang.id}>
                      {lang.label}
                    </option>
                  ))}
                </select>
                {!editorLocked && draftLabel && (
                  <span className={`font-mono text-[9px] uppercase tracking-wider truncate ${draftState[activeQId] === "error" ? "text-red-400" : "text-[#858585]"}`}>
                    {draftLabel}
                  </span>
                )}
              </div>

              {editorLocked ? (
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#858585] shrink-0">
                  {isReviewed
                    ? "MARKED • READ ONLY"
                    : dayLocked
                    ? `DEADLINE PASSED${deadlineState.effectiveLockAt ? ` (${new Date(deadlineState.effectiveLockAt).toLocaleDateString("en-GB")})` : ""} • READ ONLY`
                    : "ROUND TIMER EXPIRED • READ ONLY"}
                </span>
              ) : (
                <div className="flex items-center gap-1.5 shrink-0">
                  {activeSubmission && activeChanged && (
                    <button
                      type="button"
                      onClick={handleRevert}
                      className="text-[#cccccc] hover:text-white font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded hover:bg-[#333333] transition-colors"
                      title="Go back to the answer you submitted"
                    >
                      REVERT
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleReset}
                    className="text-[#cccccc] hover:text-white font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded hover:bg-[#333333] transition-colors"
                    title="Start again from the template"
                  >
                    RESET
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmitAnswer}
                    disabled={isSubmitting || (activeSubmission && !activeChanged)}
                    className="bg-[#0e639c] hover:bg-[#1177bb] text-white font-mono text-[10px] uppercase tracking-wider px-3.5 py-1 rounded font-semibold transition-colors disabled:opacity-40 disabled:hover:bg-[#0e639c]"
                    title={activeSubmission && !activeChanged ? "Already submitted. Edit the code to resubmit." : "Ctrl + Enter"}
                  >
                    {isSubmitting
                      ? "SUBMITTING..."
                      : activeSubmission
                      ? (activeChanged ? "RESUBMIT" : "SUBMITTED ✓")
                      : activeQuestion.counts ? "SUBMIT" : "SUBMIT_PRACTICE"}
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 w-full relative">
              <MonacoEditor
                height="100%"
                theme="vs-dark"
                path={activeQId}
                language={LANGUAGE_OPTIONS.find((l) => l.id === currentLang)?.monacoLang || "python"}
                value={currentCode}
                onChange={handleCodeChange}
                options={{
                  readOnly: editorLocked,
                  minimap: { enabled: false },
                  fontSize: 13.5,
                  fontFamily: "'Geist Mono', Menlo, Monaco, 'Courier New', monospace",
                  fontLigatures: true,
                  automaticLayout: true,
                  scrollBeyondLastLine: false,
                  wordWrap: "on",
                  lineNumbers: "on",
                  renderLineHighlight: "all",
                  tabSize: 4,
                  padding: { top: 12, bottom: 12 },
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
