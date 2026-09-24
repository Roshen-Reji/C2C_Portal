"use client";

import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "../../../../../../convex/_generated/api";
import { useParams, useRouter } from "next/navigation";
import { useState, useEffect, useRef, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import dynamic from "next/dynamic";
import LinkifiedText from "@/components/LinkifiedText";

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

export default function StudentCodingPage() {
  const params = useParams();
  const router = useRouter();
  const dayId = params.dayId;

  const currentUser = useQuery(api.users.current);
  const day = useQuery(api.content.getDay, { dayId });
  const config = useQuery(api.coding.getCodingConfig, { dayId });
  const existingSubmissions = useQuery(api.coding.getMyCodingSubmissions, { dayId });
  const existingFeedback = useQuery(api.coding.getMyCodingFeedback, { dayId });

  // The tier this student locked the first time they opened any coding round.
  // undefined = still loading, null = never chosen (show the one-time prompt).
  const lockedDifficulty = useQuery(api.coding.getMyCodingDifficulty);

  const submitAnswerMutation = useMutation(api.coding.submitCodingAnswer);
  const lockDifficultyMutation = useMutation(api.coding.lockMyCodingDifficulty);
  const evaluateRoundAction = useAction(api.geminiEval.evaluateRound);

  // Stages: "PICK_DIFFICULTY" | "CODING" | "EVALUATING" | "FEEDBACK"
  const [stage, setStage] = useState("PICK_DIFFICULTY");
  const [selectedDifficulty, setSelectedDifficulty] = useState("beginner");
  // Set when the student opens a tier other than their locked one. Practice
  // work is saved but never reviewed and never scores.
  const [practiceTier, setPracticeTier] = useState(null);
  const [lockError, setLockError] = useState("");

  // The tier currently being worked on: a practice tier if one is open,
  // otherwise the permanently locked tier.
  const activeDifficulty = practiceTier || lockedDifficulty || selectedDifficulty;
  const isPracticeMode = !!practiceTier && practiceTier !== lockedDifficulty;

  // Reference material for the current difficulty tier
  const refMaterial = useQuery(
    api.coding.getReferenceMaterial,
    activeDifficulty ? { difficulty: activeDifficulty } : "skip"
  );

  // Questions for chosen difficulty
  const questions =
    useQuery(api.coding.getCodingQuestionsForRound, {
      dayId,
      difficulty: activeDifficulty,
    }) || [];

  // Active question index
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);

  // Per-question state: { [qId]: { code: string, language: string } }
  const [codes, setCodes] = useState({});
  const [languages, setLanguages] = useState({});
  const [savedStatus, setSavedStatus] = useState({}); // { [qId]: boolean }

  // Timer state
  const [timeLeft, setTimeLeft] = useState(null);
  const timerRef = useRef(null);

  // Anti-cheat state
  const [tabSwitchWarning, setTabSwitchWarning] = useState(false);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [antiCheatToast, setAntiCheatToast] = useState("");
  const isSubmittingRef = useRef(false);

  // Reference material panel
  const [refPanelOpen, setRefPanelOpen] = useState(false);

  // AI Evaluation state
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState(null);

  const showToast = (msg) => {
    setAntiCheatToast(msg);
    setTimeout(() => {
      setAntiCheatToast((cur) => (cur === msg ? "" : cur));
    }, 3500);
  };

  const activeQuestion = questions[activeQuestionIndex];
  const activeQId = activeQuestion?._id;
  const currentLang = (activeQId && languages[activeQId]) || "python";
  const currentCode =
    (activeQId && codes[activeQId] !== undefined)
      ? codes[activeQId]
      : (activeQuestion ? STARTER_TEMPLATES[currentLang] || "" : "");

  const handleFinishRound = async (isTimeUp = false) => {
    // Mark submission in progress so the anti-cheat listeners ignore
    // the blur/visibility events caused by confirm() and the async flow.
    isSubmittingRef.current = true;
    if (
      !isTimeUp &&
      !confirm(
        "Are you ready to submit your solutions and receive AI evaluation? Coding carry NO marks."
      )
    ) {
      isSubmittingRef.current = false;
      return;
    }

    // Auto-save active question code first
    if (activeQuestion && currentCode.trim()) {
      try {
        await submitAnswerMutation({
          dayId,
          questionId: activeQuestion._id,
          difficulty: activeDifficulty,
          code: currentCode,
          language: currentLang,
        });
      } catch (e) {
        console.error("Autosave error:", e);
      }
    }

    setStage("EVALUATING");
    setIsEvaluating(true);

    try {
      const res = await evaluateRoundAction({
        dayId,
        difficulty: activeDifficulty,
      });
      setEvalResult(res.feedback || "Evaluation complete!");
      setStage("FEEDBACK");
    } catch (err) {
      console.error("Evaluation action error:", err);
      setEvalResult(
        `### Evaluation Completed\n\nYour code submissions have been recorded in the database! Note: AI feedback generation encountered an error: ${
          err?.message || "Service unavailable"
        }. You may re-trigger evaluation later.`
      );
      setStage("FEEDBACK");
    } finally {
      setIsEvaluating(false);
    }
  };

  // Check if user already has feedback on load.
  // This synchronizes local state with an async Convex query result, which
  // is the documented use case for useEffect (not the render-time-adjustment
  // anti-pattern) — the guard conditions prevent re-firing once applied.
  useEffect(() => {
    if (existingFeedback && stage === "PICK_DIFFICULTY" && !evalResult) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEvalResult(existingFeedback.feedback);
      setSelectedDifficulty(existingFeedback.difficulty || "beginner");
      setStage("FEEDBACK");
    }
  }, [existingFeedback, stage, evalResult]);

  // Once a tier is locked the picker is skipped entirely: opening any coding
  // round drops the student straight into their tier. The picker only appears
  // for a student who has never chosen one.
  useEffect(() => {
    if (lockedDifficulty && stage === "PICK_DIFFICULTY" && !existingFeedback && !practiceTier) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStage("CODING");
    }
  }, [lockedDifficulty, stage, existingFeedback, practiceTier]);

  // Prepopulate codes and languages from existing submissions (async Convex
  // query result) — legitimate external-sync use of useEffect.
  useEffect(() => {
    if (existingSubmissions && existingSubmissions.length > 0) {
      const codeMap = {};
      const langMap = {};
      const savedMap = {};
      existingSubmissions.forEach((sub) => {
        codeMap[sub.questionId] = sub.code;
        langMap[sub.questionId] = sub.language;
        savedMap[sub.questionId] = true;
      });
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCodes((prev) => ({ ...codeMap, ...prev }));
      setLanguages((prev) => ({ ...langMap, ...prev }));
      setSavedStatus((prev) => ({ ...savedMap, ...prev }));
    }
  }, [existingSubmissions]);

  // Timer initialization when entering CODING stage (depends on async config query)
  useEffect(() => {
    if (stage === "CODING" && config?.timerEnabled && config?.timerDuration && timeLeft === null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTimeLeft(config.timerDuration);
    }
  }, [stage, config, timeLeft]);

  // Timer interval countdown
  useEffect(() => {
    if (stage !== "CODING" || timeLeft === null) return;

    if (timeLeft <= 0) {
      // Time is up! Auto-finish (timer-driven action, not a render sync)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      handleFinishRound(true);
      return;
    }

    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timerRef.current);
  }, [stage, timeLeft]);

  // Anti-Cheat: Visibility change & tab switch detection
  useEffect(() => {
    if (stage !== "CODING") return;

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

    // Block right-click context menu
    const handleContextMenu = (e) => {
      e.preventDefault();
      showToast("Right-click context menu is disabled in the coding environment.");
    };

    // Block clipboard copy/paste shortcuts
    const handleKeyDown = (e) => {
      const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const isModifier = isMac ? e.metaKey : e.ctrlKey;

      // Block Ctrl+V / Cmd+V
      if (isModifier && (e.key === "v" || e.key === "V")) {
        e.preventDefault();
        showToast("⚠️ Paste is disabled in this practice round. Write your code manually!");
        return;
      }

      // Block developer tools (F12, Ctrl+Shift+I, Ctrl+Shift+J)
      if (
        e.key === "F12" ||
        (isModifier && e.shiftKey && (e.key === "I" || e.key === "i" || e.key === "J" || e.key === "j" || e.key === "C" || e.key === "c"))
      ) {
        e.preventDefault();
        showToast("Developer inspection tools are disabled.");
        return;
      }
    };

    // Block paste event
    const handlePaste = (e) => {
      e.preventDefault();
      showToast("⚠️ External pasting is disabled. Type out your logic!");
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    document.addEventListener("contextmenu", handleContextMenu);
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("paste", handlePaste);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      document.removeEventListener("contextmenu", handleContextMenu);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("paste", handlePaste);
    };
  }, [stage]);

  const handleCodeChange = (newCode) => {
    if (!activeQId) return;
    setCodes((prev) => ({ ...prev, [activeQId]: newCode }));
    setSavedStatus((prev) => ({ ...prev, [activeQId]: false }));
  };

  const handleLanguageChange = (newLang) => {
    if (!activeQId) return;
    setLanguages((prev) => ({ ...prev, [activeQId]: newLang }));
    // If the code is just the default template of previous lang, switch template
    const prevLang = currentLang;
    if (!codes[activeQId] || codes[activeQId] === STARTER_TEMPLATES[prevLang]) {
      setCodes((prev) => ({ ...prev, [activeQId]: STARTER_TEMPLATES[newLang] }));
    }
  };

  const handleSaveCurrentQuestion = async () => {
    if (!activeQuestion) return;
    try {
      await submitAnswerMutation({
        dayId,
        questionId: activeQuestion._id,
        difficulty: activeDifficulty,
        code: currentCode,
        language: currentLang,
      });
      setSavedStatus((prev) => ({ ...prev, [activeQuestion._id]: true }));
      showToast("✓ Code saved successfully!");
    } catch (err) {
      console.error(err);
      alert("Failed to save code. Please try again.");
    }
  };

  const handleResetCode = () => {
    if (!activeQId) return;
    if (confirm("Reset editor to starter template for this language?")) {
      setCodes((prev) => ({
        ...prev,
        [activeQId]: STARTER_TEMPLATES[currentLang] || "",
      }));
    }
  };

  const formatTimer = (seconds) => {
    if (seconds === null || seconds === undefined) return "--:--";
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  if (currentUser === undefined || day === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 bg-white dark:bg-[#070707]">
        <p className="font-mono text-xs uppercase tracking-widest text-black/30 dark:text-white/30">
          INITIALIZING_CODING_ENVIRONMENT...
        </p>
      </div>
    );
  }

  // =========================================================================
  // STAGE 1: DIFFICULTY SELECTION SCREEN
  // =========================================================================
  if (stage === "PICK_DIFFICULTY") {
    return (
      <div className="min-h-screen bg-[#FDFDFD] dark:bg-[#080808] text-black dark:text-white p-6 md:p-12 flex flex-col justify-between">
        <div className="max-w-4xl mx-auto w-full">
          {/* Breadcrumb */}
          <div className="flex items-center gap-2 mb-8">
            <Link
              href={`/dashboard/days/${dayId}`}
              className="font-mono text-[10px] uppercase tracking-widest text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white transition-colors flex items-center gap-1.5"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                <path d="M10 13L5 8l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              BACK_TO_DAY
            </Link>
            <span className="text-black/20 dark:text-white/20 font-mono text-xs">/</span>
            <span className="font-mono text-[10px] uppercase tracking-widest text-black/60 dark:text-white/60">
              CODING_PRACTICE
            </span>
          </div>

          {/* Header */}
          <div className="mb-10 text-center md:text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[10px] uppercase tracking-wider mb-3">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              CODING_ROUND {day?.codingPointsTotal ? `// ${day.codingPointsTotal} PTS MAX` : "// SCORED"}
            </div>
            <h1 className="font-display font-black text-3xl md:text-4xl uppercase tracking-tight text-black dark:text-white">
              Choose Your Difficulty Level
            </h1>
            <p className="font-mono text-xs md:text-sm text-black/60 dark:text-white/60 mt-2 max-w-2xl leading-relaxed">
              This is a <strong>one-time, permanent choice</strong> — like your department. It applies to every coding round in the bootcamp, and only this tier is reviewed by staff and worth points. You can still open other tiers afterwards for practice, but they are never scored. Contact an admin if you need it changed later.
            </p>
            {lockError && (
              <p className="font-mono text-[11px] text-red-600 dark:text-red-400 mt-3">{lockError}</p>
            )}
            {existingSubmissions && existingSubmissions.length > 0 && (() => {
              const scoredSubs = existingSubmissions.filter(s => s.isScored);
              if (scoredSubs.length > 0) {
                const scoredDiff = scoredSubs[0].difficulty;
                const totalAwarded = scoredSubs.reduce((acc, s) => acc + (s.pointsAwarded || 0), 0);
                const anyReviewed = scoredSubs.some(s => s.status === "Reviewed");
                return (
                  <div className="mt-3 p-3 rounded-lg border border-emerald-200 dark:border-emerald-800/30 bg-emerald-50 dark:bg-emerald-900/10 inline-flex items-center gap-2">
                    <svg className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" viewBox="0 0 16 16" fill="none">
                      <path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    <p className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                      SCORED_TIER: <strong>{scoredDiff.toUpperCase()}</strong>
                      {anyReviewed && ` • POINTS: ${totalAwarded}`}
                      {!anyReviewed && " • PENDING_REVIEW"}
                    </p>
                  </div>
                );
              }
              return null;
            })()}
          </div>

          {/* Difficulty Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-10">
            {/* Beginner */}
            <motion.div
              whileHover={{ y: -4 }}
              transition={{ duration: 0.2 }}
              onClick={() => setSelectedDifficulty("beginner")}
              className={`p-6 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                selectedDifficulty === "beginner"
                  ? "border-emerald-500 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.06] shadow-lg shadow-emerald-500/10"
                  : "border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0e0e0e] hover:border-black/25 dark:hover:border-white/25"
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-mono font-bold text-sm">
                    B1
                  </div>
                  <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold">
                    FOUNDATION
                  </span>
                </div>
                <h2 className="font-display font-black text-xl uppercase tracking-tight mb-2 text-black dark:text-white">
                  Beginner
                </h2>
                <p className="font-mono text-xs text-black/60 dark:text-white/60 leading-relaxed">
                  Focus on fundamental concepts: syntax, variables, conditionals, basic loops, and straightforward input/output.
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-black/40 dark:text-white/40">
                  TIER 01
                </span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                    selectedDifficulty === "beginner"
                      ? "border-emerald-500 bg-emerald-500 text-white"
                      : "border-black/20 dark:border-white/20"
                  }`}
                >
                  {selectedDifficulty === "beginner" && <span className="w-2 h-2 rounded-full bg-white" />}
                </span>
              </div>
            </motion.div>

            {/* Intermediate */}
            <motion.div
              whileHover={{ y: -4 }}
              transition={{ duration: 0.2 }}
              onClick={() => setSelectedDifficulty("intermediate")}
              className={`p-6 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                selectedDifficulty === "intermediate"
                  ? "border-amber-500 bg-amber-500/[0.04] dark:bg-amber-500/[0.06] shadow-lg shadow-amber-500/10"
                  : "border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0e0e0e] hover:border-black/25 dark:hover:border-white/25"
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-mono font-bold text-sm">
                    M2
                  </div>
                  <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold">
                    STANDARD
                  </span>
                </div>
                <h2 className="font-display font-black text-xl uppercase tracking-tight mb-2 text-black dark:text-white">
                  Intermediate
                </h2>
                <p className="font-mono text-xs text-black/60 dark:text-white/60 leading-relaxed">
                  Algorithmic thinking using data structures: arrays, strings, hash maps, nested logic, and string manipulation.
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-black/40 dark:text-white/40">
                  TIER 02
                </span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                    selectedDifficulty === "intermediate"
                      ? "border-amber-500 bg-amber-500 text-white"
                      : "border-black/20 dark:border-white/20"
                  }`}
                >
                  {selectedDifficulty === "intermediate" && <span className="w-2 h-2 rounded-full bg-white" />}
                </span>
              </div>
            </motion.div>

            {/* Advanced */}
            <motion.div
              whileHover={{ y: -4 }}
              transition={{ duration: 0.2 }}
              onClick={() => setSelectedDifficulty("advanced")}
              className={`p-6 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                selectedDifficulty === "advanced"
                  ? "border-purple-500 bg-purple-500/[0.04] dark:bg-purple-500/[0.06] shadow-lg shadow-purple-500/10"
                  : "border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0e0e0e] hover:border-black/25 dark:hover:border-white/25"
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center font-mono font-bold text-sm">
                    A3
                  </div>
                  <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-semibold">
                    CHALLENGE
                  </span>
                </div>
                <h2 className="font-display font-black text-xl uppercase tracking-tight mb-2 text-black dark:text-white">
                  Advanced
                </h2>
                <p className="font-mono text-xs text-black/60 dark:text-white/60 leading-relaxed">
                  Rigorous algorithmic problems requiring optimized complexity, dynamic programming, edge case handling, and efficiency.
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-black/40 dark:text-white/40">
                  TIER 03
                </span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                    selectedDifficulty === "advanced"
                      ? "border-purple-500 bg-purple-500 text-white"
                      : "border-black/20 dark:border-white/20"
                  }`}
                >
                  {selectedDifficulty === "advanced" && <span className="w-2 h-2 rounded-full bg-white" />}
                </span>
              </div>
            </motion.div>
          </div>

          {/* Action to Enter */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-5 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0d0d0d]">
            <div>
              <p className="font-mono text-xs font-bold uppercase tracking-wider text-black dark:text-white">
                Ready to begin?
              </p>
              <p className="font-mono text-[11px] text-black/50 dark:text-white/50">
                Selected: <span className="uppercase font-bold text-emerald-600 dark:text-emerald-400">{selectedDifficulty}</span> tier
                {config?.timerEnabled && config?.timerDuration && (
                  <span> • {Math.round(config.timerDuration / 60)} minute timer</span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                setLockError("");
                try {
                  await lockDifficultyMutation({ difficulty: selectedDifficulty });
                  setActiveQuestionIndex(0);
                  setStage("CODING");
                } catch (err) {
                  setLockError(
                    err?.message?.includes("CODING_DIFFICULTY_ALREADY_LOCKED")
                      ? "Your difficulty is already locked. Reload the page to continue in your existing tier."
                      : "Could not save your choice. Please try again."
                  );
                }
              }}
              className="w-full sm:w-auto font-mono text-xs uppercase tracking-wider px-8 py-3 rounded-xl bg-black dark:bg-white text-white dark:text-black hover:bg-black/85 dark:hover:bg-white/85 transition-all font-bold flex items-center justify-center gap-2"
            >
              <span>LOCK_IN_AND_START</span>
              <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
          </div>
        </div>

        {/* Footer Disclaimer */}
        <div className="text-center py-6 text-black/30 dark:text-white/30 font-mono text-[9px] uppercase tracking-widest">
          C2C CODING ENGINE // ANTI-CHEAT ACTIVE // PROCTORING ON
        </div>
      </div>
    );
  }

  // =========================================================================
  // STAGE 3: EVALUATING SCREEN
  // =========================================================================
  if (stage === "EVALUATING") {
    return (
      <div className="min-h-screen bg-white dark:bg-[#070707] text-black dark:text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="relative w-20 h-20 mb-6">
          <div className="absolute inset-0 rounded-full border-4 border-emerald-500/20 border-t-emerald-500 animate-spin" />
          <div className="absolute inset-2 rounded-full border-4 border-teal-500/20 border-b-teal-500 animate-spin [animation-direction:reverse]" />
          <div className="absolute inset-0 flex items-center justify-center font-mono text-xl text-emerald-500">
            &lt;/&gt;
          </div>
        </div>
        <h2 className="font-display font-black text-2xl uppercase tracking-tight mb-2">
          Generating AI Code Review
        </h2>
        <p className="font-mono text-xs text-black/60 dark:text-white/60 max-w-md leading-relaxed">
          Gemini AI is analyzing your code submissions for correctness, edge cases, algorithmic efficiency, and syntax best practices...
        </p>
        <p className="font-mono text-[10px] text-black/30 dark:text-white/30 mt-6 uppercase tracking-widest">
          PLEASE_DO_NOT_CLOSE_THIS_WINDOW
        </p>
      </div>
    );
  }

  // =========================================================================
  // STAGE 4: FEEDBACK & RESULTS SCREEN
  // =========================================================================
  if (stage === "FEEDBACK") {
    return (
      <div className="min-h-screen bg-[#FDFDFD] dark:bg-[#080808] text-black dark:text-white p-6 md:p-12">
        <div className="max-w-4xl mx-auto">
          {/* Breadcrumb */}
          <div className="flex items-center gap-2 mb-8">
            <Link
              href={`/dashboard/days/${dayId}`}
              className="font-mono text-[10px] uppercase tracking-widest text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white transition-colors flex items-center gap-1.5"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                <path d="M10 13L5 8l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              BACK_TO_DAY
            </Link>
            <span className="text-black/20 dark:text-white/20 font-mono text-xs">/</span>
            <span className="font-mono text-[10px] uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
              CODING_REVIEW
            </span>
          </div>

          {/* Review Header Banner */}
          <div className="p-6 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.05] mb-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <span className="font-mono text-[9px] uppercase tracking-widest px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold mb-2 inline-block">
                  {String(activeDifficulty || "").toUpperCase()} {isPracticeMode ? "// PRACTICE (NOT SCORED)" : "// SUBMITTED FOR REVIEW"}
                </span>
                <h1 className="font-display font-black text-2xl md:text-3xl uppercase tracking-tight text-black dark:text-white mt-1">
                  AI Feedback & Submission Status
                </h1>
                <p className="font-mono text-xs text-black/60 dark:text-white/60 mt-1">
                  Your solutions have been recorded and sent for admin review. Scored tiers will receive graded points upon review.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {/* Practice at another tier: saved for the student's own
                    benefit, never reviewed, never scored. */}
                {["beginner", "intermediate", "advanced"]
                  .filter((t) => t !== lockedDifficulty)
                  .map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setPracticeTier(t);
                        setActiveQuestionIndex(0);
                        setEvalResult(null);
                        setStage("CODING");
                      }}
                      className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                    >
                      PRACTICE_{t.toUpperCase()}
                    </button>
                  ))}
                <Link
                  href={`/dashboard/days/${dayId}`}
                  className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/85 dark:hover:bg-white/85 transition-colors font-bold"
                >
                  RETURN_TO_DAY
                </Link>
              </div>
            </div>
          </div>

          {/* AI Review Content Card */}
          <div className="p-6 md:p-8 rounded-2xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0d0d0d] shadow-sm mb-8">
            <div className="prose dark:prose-invert max-w-none font-mono text-xs md:text-sm leading-relaxed whitespace-pre-wrap">
              <LinkifiedText>{evalResult || "No feedback generated."}</LinkifiedText>
            </div>
          </div>

          {/* Submitted Code Summary Accordion */}
          {questions.length > 0 && (
            <div className="space-y-4 mb-8">
              <h3 className="font-mono text-xs uppercase tracking-widest text-black/50 dark:text-white/50 mb-2">
                YOUR_SUBMITTED_SOLUTIONS ({questions.length})
              </h3>
              {questions.map((q, idx) => {
                const sub = existingSubmissions?.find((s) => s.questionId === q._id);
                const codeToShow = sub?.code || codes[q._id] || "[No code submitted]";
                const langToShow = sub?.language || languages[q._id] || "plaintext";

                return (
                  <div
                    key={q._id}
                    className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0d0d0d] p-5 overflow-hidden"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <span className="font-mono text-[9px] uppercase tracking-wider text-black/40 dark:text-white/40">
                          QUESTION {idx + 1}
                        </span>
                        <h4 className="font-display font-bold text-base uppercase text-black dark:text-white">
                          {q.title}
                        </h4>
                      </div>
                      <div className="flex items-center gap-2">
                        {sub?.isScored ? (
                          <span className={`font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded font-bold ${
                            sub.status === "Reviewed"
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          }`}>
                            {sub.status === "Reviewed"
                              ? `${sub.pointsAwarded ?? 0} / ${q.maxPoints || 10} PTS`
                              : `PENDING REVIEW (${q.maxPoints || 10} PTS MAX)`}
                          </span>
                        ) : (
                          <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-black/5 dark:bg-white/10 text-black/40 dark:text-white/40 font-semibold">
                            PRACTICE // UNSCORED
                          </span>
                        )}
                        <span className="font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-black/5 dark:bg-white/10 text-black/60 dark:text-white/60">
                          {langToShow}
                        </span>
                      </div>
                    </div>

                    <pre className="p-4 rounded-lg bg-black/[0.04] dark:bg-black text-[12px] font-mono text-black/80 dark:text-white/80 overflow-x-auto border border-black/[0.06] dark:border-white/[0.06]">
                      <code>{codeToShow}</code>
                    </pre>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: CODING WORKSPACE (SPLIT LAYOUT WITH MONACO)
  // =========================================================================
  return (
    <div className="h-screen flex flex-col bg-[#F9F9F9] dark:bg-[#070707] text-black dark:text-white select-none">
      {/* Anti-Cheat Toast Alert */}
      <AnimatePresence>
        {antiCheatToast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full bg-red-600 text-white font-mono text-xs uppercase tracking-wider shadow-2xl flex items-center gap-2 border border-red-400"
          >
            <span>{antiCheatToast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tab Switch Warning Overlay */}
      <AnimatePresence>
        {tabSwitchWarning && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
          >
            <div className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-[#111111] border-2 border-red-500 text-center shadow-2xl">
              <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 mx-auto flex items-center justify-center mb-3">
                <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
              <h3 className="font-display font-black text-lg uppercase tracking-tight text-red-600 dark:text-red-400">
                Tab Switch Detected ({tabSwitchCount})
              </h3>
              <p className="font-mono text-xs text-black/60 dark:text-white/60 mt-2 leading-relaxed">
                Leaving the coding environment or opening other tabs during practice rounds is monitored by the proctoring engine. Please focus on solving your challenges here!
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

      {/* Top Header Bar */}
      <header className="h-14 border-b border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0c0c0c] px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <Link
            href={`/dashboard/days/${dayId}`}
            className="p-1.5 rounded-lg text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            title="Leave Coding Round"
          >
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
              <path d="M10 13L5 8l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </Link>
          <div className="h-4 w-[1px] bg-black/10 dark:bg-white/10" />
          <div className="flex items-center gap-2">
            <span className="font-display font-black text-sm tracking-tight uppercase">
              DAY_{day.order || 1} {"// CODING"}
            </span>
            <span
              className={`font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded font-bold ${
                activeDifficulty === "beginner"
                  ? "bg-green-500/10 text-green-600 dark:text-green-400"
                  : activeDifficulty === "intermediate"
                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "bg-purple-500/10 text-purple-600 dark:text-purple-400"
              }`}
            >
              {activeDifficulty}
            </span>
            {isPracticeMode && (
              <>
                <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded font-bold bg-black/5 dark:bg-white/10 text-black/50 dark:text-white/50">
                  PRACTICE {"// NOT SCORED"}
                </span>
                <button
                  type="button"
                  onClick={() => { setPracticeTier(null); setActiveQuestionIndex(0); }}
                  className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  BACK_TO_MY_TIER
                </button>
              </>
            )}
          </div>
        </div>

        {/* Question Switcher Tabs */}
        {questions.length > 0 && (
          <div className="hidden sm:flex items-center gap-1.5 bg-black/[0.03] dark:bg-white/[0.05] p-1 rounded-lg">
            {questions.map((q, idx) => {
              const isSaved = savedStatus[q._id];
              const isActive = activeQuestionIndex === idx;
              return (
                <button
                  key={q._id}
                  onClick={() => setActiveQuestionIndex(idx)}
                  className={`font-mono text-[10px] uppercase tracking-wider px-3 py-1 rounded transition-all flex items-center gap-1.5 ${
                    isActive
                      ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-sm font-bold"
                      : "text-black/50 dark:text-white/50 hover:text-black dark:hover:text-white"
                  }`}
                >
                  <span>Q{idx + 1}</span>
                  {isSaved && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Submitted" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Timer & Finish Button */}
        <div className="flex items-center gap-3">
          {timeLeft !== null && (
            <div
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg border font-mono text-xs font-bold tracking-wider ${
                timeLeft < 300
                  ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 animate-pulse"
                  : "border-black/10 dark:border-white/10 bg-black/5 dark:bg-white/5 text-black/80 dark:text-white/80"
              }`}
            >
              <svg className="w-3.5 h-3.5 opacity-70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span>{formatTimer(timeLeft)}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => handleFinishRound(false)}
            className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-all shadow-sm flex items-center gap-1.5"
          >
            <span>SUBMIT_&_REVIEW</span>
            <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none">
              <path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
        </div>
      </header>

      {/* Main Split Body */}
      {questions.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-black/30 dark:text-white/30 mb-3">
            NO_QUESTIONS_FOUND_FOR_{String(activeDifficulty || "").toUpperCase()}
          </p>
          <p className="font-mono text-xs text-black/50 dark:text-white/50 max-w-sm mb-4">
            The administrator has not configured questions for this difficulty tier yet.
          </p>
          {isPracticeMode ? (
            <button
              type="button"
              onClick={() => { setPracticeTier(null); setActiveQuestionIndex(0); }}
              className="font-mono text-xs uppercase tracking-wider px-4 py-2 rounded-lg border border-black/20 dark:border-white/20 hover:bg-black dark:hover:bg-white hover:text-white dark:hover:text-black transition-all"
            >
              BACK_TO_MY_TIER
            </button>
          ) : (
            <Link
              href={`/dashboard/days/${dayId}`}
              className="font-mono text-xs uppercase tracking-wider px-4 py-2 rounded-lg border border-black/20 dark:border-white/20 hover:bg-black dark:hover:bg-white hover:text-white dark:hover:text-black transition-all"
            >
              BACK_TO_DAY
            </Link>
          )}
        </div>
      ) : (
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 overflow-hidden">
          {/* Left Panel: Problem Statement & Navigation */}
          <div className="h-full overflow-y-auto border-r border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#090909] p-6 flex flex-col justify-between">
            <div>
              {/* Question Meta */}
              <div className="flex items-center justify-between mb-4">
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-black/40 dark:text-white/40">
                  PROBLEM {activeQuestionIndex + 1} OF {questions.length}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold">
                    {activeQuestion?.maxPoints || 10} PTS
                  </span>
                  <span
                    className={`font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded ${
                      savedStatus[activeQuestion?._id]
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold"
                        : "bg-black/5 dark:bg-white/10 text-black/40 dark:text-white/40"
                    }`}
                  >
                    {savedStatus[activeQuestion?._id] ? "SAVED ✓" : "UNSAVED DRAFT"}
                  </span>
                </div>
              </div>

              {/* Title */}
              <h2 className="font-display font-black text-xl md:text-2xl uppercase tracking-tight text-black dark:text-white mb-6">
                {activeQuestion?.title}
              </h2>

              {/* Problem Description */}
              <div className="font-mono text-xs leading-relaxed text-black/70 dark:text-white/70 whitespace-pre-wrap mb-6 select-none">
                <LinkifiedText>{activeQuestion?.description}</LinkifiedText>
              </div>

              {/* Sample Input / Output */}
              {(activeQuestion?.sampleInput || activeQuestion?.sampleOutput) && (
                <div className="space-y-4 mb-6">
                  {activeQuestion?.sampleInput && (
                    <div>
                      <p className="font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                        SAMPLE_INPUT
                      </p>
                      <pre className="p-3.5 rounded-lg bg-black/[0.03] dark:bg-black text-[11px] font-mono border border-black/[0.06] dark:border-white/[0.06] text-black/90 dark:text-white/90 overflow-x-auto">
                        {activeQuestion.sampleInput}
                      </pre>
                    </div>
                  )}

                  {activeQuestion?.sampleOutput && (
                    <div>
                      <p className="font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                        SAMPLE_OUTPUT
                      </p>
                      <pre className="p-3.5 rounded-lg bg-black/[0.03] dark:bg-black text-[11px] font-mono border border-black/[0.06] dark:border-white/[0.06] text-black/90 dark:text-white/90 overflow-x-auto">
                        {activeQuestion.sampleOutput}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Pagination Controls */}
            <div className="pt-6 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
              <button
                type="button"
                disabled={activeQuestionIndex === 0}
                onClick={() => setActiveQuestionIndex((prev) => Math.max(0, prev - 1))}
                className="font-mono text-[10px] uppercase tracking-wider px-3.5 py-2 rounded-lg border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors disabled:opacity-30 flex items-center gap-1.5"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                  <path d="M10 13L5 8l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                PREVIOUS
              </button>

              <span className="font-mono text-[10px] text-black/40 dark:text-white/40">
                {activeQuestionIndex + 1} / {questions.length}
              </span>

              <button
                type="button"
                disabled={activeQuestionIndex === questions.length - 1}
                onClick={() =>
                  setActiveQuestionIndex((prev) => Math.min(questions.length - 1, prev + 1))
                }
                className="font-mono text-[10px] uppercase tracking-wider px-3.5 py-2 rounded-lg border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors disabled:opacity-30 flex items-center gap-1.5"
              >
                NEXT
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                  <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            </div>

            {/* Reference Material Collapsible Panel */}
            {refMaterial && (
              <div className="mt-4 rounded-xl border border-indigo-200/60 dark:border-indigo-700/30 bg-indigo-50/50 dark:bg-indigo-950/20 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setRefPanelOpen(!refPanelOpen)}
                  className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-indigo-100/50 dark:hover:bg-indigo-900/20 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <svg className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" viewBox="0 0 16 16" fill="none">
                      <path d="M3 2h10a1 1 0 011 1v10a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1zm1 2v2h8V4H4zm0 4v1h5V8H4zm0 3v1h3v-1H4z" fill="currentColor"/>
                    </svg>
                    <span className="font-mono text-[10px] uppercase tracking-wider font-bold text-indigo-700 dark:text-indigo-300">
                      {refMaterial.title}
                    </span>
                    <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-indigo-200/50 dark:bg-indigo-800/30 text-indigo-600 dark:text-indigo-400">
                      REF
                    </span>
                  </div>
                  <svg className={`w-3.5 h-3.5 text-indigo-400 transition-transform ${refPanelOpen ? 'rotate-180' : ''}`} viewBox="0 0 16 16" fill="none">
                    <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </button>

                <AnimatePresence>
                  {refPanelOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.15 }}
                      className="overflow-hidden"
                    >
                      <div className="px-4 pb-4 pt-1 border-t border-indigo-200/40 dark:border-indigo-700/20 space-y-3">
                        {/* Description */}
                        {refMaterial.description && (
                          <div className="font-mono text-[11px] leading-relaxed text-indigo-900/70 dark:text-indigo-200/70 whitespace-pre-wrap select-none">
                            <LinkifiedText>{refMaterial.description}</LinkifiedText>
                          </div>
                        )}

                        {/* Links */}
                        {refMaterial.links && refMaterial.links.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="font-mono text-[9px] tracking-[0.2em] text-indigo-500/60 dark:text-indigo-400/60 uppercase">
                              USEFUL_LINKS
                            </p>
                            {refMaterial.links.map((link, idx) => (
                              <a
                                key={idx}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/60 dark:bg-black/20 border border-indigo-200/40 dark:border-indigo-700/20 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors group"
                              >
                                <svg className="w-3 h-3 text-indigo-500/60 group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors shrink-0" viewBox="0 0 16 16" fill="none">
                                  <path d="M6 3h7v7M13 3L7 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                </svg>
                                <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300 group-hover:text-indigo-900 dark:group-hover:text-indigo-100 transition-colors truncate">
                                  {link.label}
                                </span>
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>

          {/* Right Panel: Monaco Code Editor */}
          <div className="h-full flex flex-col bg-[#1e1e1e]">
            {/* Editor Toolbar */}
            <div className="h-11 bg-[#252526] border-b border-[#333333] px-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <span className="font-mono text-[9px] uppercase tracking-widest text-[#858585]">
                  LANGUAGE:
                </span>
                <select
                  value={currentLang}
                  onChange={(e) => handleLanguageChange(e.target.value)}
                  className="bg-[#1e1e1e] text-white font-mono text-[11px] px-2.5 py-1 rounded border border-[#3e3e42] outline-none focus:border-[#007acc] transition-colors"
                >
                  {LANGUAGE_OPTIONS.map((lang) => (
                    <option key={lang.id} value={lang.id}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetCode}
                  className="text-[#cccccc] hover:text-white font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded hover:bg-[#333333] transition-colors"
                  title="Reset to template"
                >
                  RESET
                </button>

                <button
                  type="button"
                  onClick={handleSaveCurrentQuestion}
                  className="bg-[#0e639c] hover:bg-[#1177bb] text-white font-mono text-[10px] uppercase tracking-wider px-3.5 py-1 rounded font-semibold transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none">
                    <path d="M4 8h8M4 11h8M4 5h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  </svg>
                  SAVE_CODE
                </button>
              </div>
            </div>

            {/* Monaco Editor Instance */}
            <div className="flex-1 w-full relative">
              <MonacoEditor
                height="100%"
                theme="vs-dark"
                language={
                  LANGUAGE_OPTIONS.find((l) => l.id === currentLang)?.monacoLang || "python"
                }
                value={currentCode}
                onChange={handleCodeChange}
                options={{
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
      )}
    </div>
  );
}
