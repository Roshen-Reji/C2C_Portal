"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../../convex/_generated/api";
import { useParams, useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";

export default function AdminCodingManagementPage() {
  const params = useParams();
  const router = useRouter();
  const dayId = params.dayId;

  const currentUser = useQuery(api.users.current);
  const day = useQuery(api.content.getDay, { dayId });
  const config = useQuery(api.coding.getCodingConfig, { dayId });
  const allQuestions = useQuery(api.coding.getCodingQuestionsAdmin, { dayId }) || [];

  const saveConfig = useMutation(api.coding.saveCodingConfig);
  const upsertQuestion = useMutation(api.coding.upsertCodingQuestion);
  const deleteQuestion = useMutation(api.coding.deleteCodingQuestion);

  const [activeTab, setActiveTab] = useState("beginner");
  const [timerEnabled, setTimerEnabled] = useState(false);
  const [timerMinutes, setTimerMinutes] = useState(30);
  const [codingPointsTotal, setCodingPointsTotal] = useState(0);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configSaved, setConfigSaved] = useState(false);

  // Form state for creating/editing a question
  const [editingQuestion, setEditingQuestion] = useState(null); // null when not editing
  const [isSavingQuestion, setIsSavingQuestion] = useState(false);

  useEffect(() => {
    if (config) {
      setTimerEnabled(config.timerEnabled || false);
      if (config.timerDuration) {
        setTimerMinutes(Math.round(config.timerDuration / 60));
      }
    }
  }, [config]);

  useEffect(() => {
    if (day) {
      setCodingPointsTotal(day.codingPointsTotal || 0);
    }
  }, [day]);

  if (currentUser === undefined || day === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 bg-white dark:bg-[#070707]">
        <p className="font-mono text-xs uppercase tracking-widest text-black/30 dark:text-white/30">
          LOADING_CODING_CHALLENGES...
        </p>
      </div>
    );
  }

  if (currentUser?.role !== "admin") {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 bg-white dark:bg-[#070707]">
        <p className="font-mono text-xs uppercase tracking-widest text-red-500">
          UNAUTHORIZED_ACCESS // ADMINS ONLY
        </p>
      </div>
    );
  }

  const beginnerQuestions = allQuestions.filter((q) => q.difficulty === "beginner");
  const intermediateQuestions = allQuestions.filter((q) => q.difficulty === "intermediate");
  const advancedQuestions = allQuestions.filter((q) => q.difficulty === "advanced");

  const currentQuestions =
    activeTab === "beginner"
      ? beginnerQuestions
      : activeTab === "intermediate"
      ? intermediateQuestions
      : advancedQuestions;

  const handleSaveConfig = async () => {
    setIsSavingConfig(true);
    try {
      await saveConfig({
        dayId,
        timerEnabled,
        timerDuration: timerEnabled ? (parseInt(timerMinutes) || 30) * 60 : undefined,
        codingPointsTotal: Math.max(0, parseInt(codingPointsTotal) || 0),
      });
      setConfigSaved(true);
      setTimeout(() => setConfigSaved(false), 2000);
    } catch (err) {
      console.error(err);
      alert("Failed to save timer config.");
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleStartAddQuestion = () => {
    setEditingQuestion({
      questionId: undefined,
      dayId,
      difficulty: activeTab,
      title: "",
      description: "",
      sampleInput: "",
      sampleOutput: "",
      maxPoints: 10,
      order: currentQuestions.length + 1,
    });
  };

  const handleStartEditQuestion = (q) => {
    setEditingQuestion({
      questionId: q._id,
      dayId,
      difficulty: q.difficulty,
      title: q.title,
      description: q.description,
      sampleInput: q.sampleInput || "",
      sampleOutput: q.sampleOutput || "",
      maxPoints: q.maxPoints ?? 10,
      order: q.order,
    });
  };

  const handleSaveQuestion = async (e) => {
    e.preventDefault();
    if (!editingQuestion.title.trim() || !editingQuestion.description.trim()) {
      alert("Please fill in question title and description.");
      return;
    }

    const maxPointsValue = parseInt(editingQuestion.maxPoints) || 10;
    
    // Calculate total points for the current difficulty tier excluding the current question being edited
    const otherQuestions = currentQuestions.filter((q) => q._id !== editingQuestion.questionId);
    const currentTierTotalPoints = otherQuestions.reduce((sum, q) => sum + (q.maxPoints || 10), 0);

    if (currentTierTotalPoints + maxPointsValue > codingPointsTotal) {
      alert(`Cannot save question. Total points for this tier (${currentTierTotalPoints + maxPointsValue}) would exceed the day's total maximum points (${codingPointsTotal}).`);
      return;
    }

    setIsSavingQuestion(true);
    try {
      await upsertQuestion({
        questionId: editingQuestion.questionId,
        dayId,
        difficulty: editingQuestion.difficulty,
        title: editingQuestion.title.trim(),
        description: editingQuestion.description.trim(),
        sampleInput: editingQuestion.sampleInput?.trim() || undefined,
        sampleOutput: editingQuestion.sampleOutput?.trim() || undefined,
        maxPoints: maxPointsValue,
        order: parseInt(editingQuestion.order) || 1,
      });
      setEditingQuestion(null);
    } catch (err) {
      console.error(err);
      alert("Failed to save question.");
    } finally {
      setIsSavingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (qId) => {
    if (confirm("Are you sure you want to delete this question?")) {
      try {
        await deleteQuestion({ questionId: qId });
        if (editingQuestion?.questionId === qId) {
          setEditingQuestion(null);
        }
      } catch (err) {
        console.error(err);
        alert("Failed to delete question.");
      }
    }
  };

  const fieldClass =
    "w-full border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-2.5 font-mono text-sm outline-none focus:border-black dark:focus:border-white transition-colors bg-white dark:bg-[#111111] text-black dark:text-white placeholder:text-black/20 dark:placeholder:text-white/20";

  return (
    <div className="min-h-screen bg-white dark:bg-[#070707] text-black dark:text-white p-6 md:p-12">
      <div className="max-w-5xl mx-auto">
        {/* Navigation Breadcrumb */}
        <div className="flex items-center gap-2 mb-6">
          <button
            onClick={() => window.close()}
            className="font-mono text-[10px] uppercase tracking-widest text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white transition-colors flex items-center gap-1.5"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M10 13L5 8l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            CLOSE_TAB
          </button>
          <span className="text-black/20 dark:text-white/20 font-mono text-xs">/</span>
          <span className="font-mono text-[10px] uppercase tracking-widest text-black/60 dark:text-white/60">
            DAY_{day?.order || 0} // {day?.title}
          </span>
        </div>

        {/* Page Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between pb-6 mb-8 border-b border-black/[0.08] dark:border-white/[0.08] gap-4">
          <div>
            <p className="font-mono text-[9px] tracking-[0.3em] text-black/40 dark:text-white/40 uppercase mb-1">
              CURRICULUM_MANAGEMENT // CODING_CHALLENGES
            </p>
            <h1 className="font-display font-black text-2xl md:text-3xl tracking-tight uppercase">
              Coding Practice Rounds
            </h1>
            <p className="font-mono text-xs text-black/50 dark:text-white/50 mt-1">
              Add coding problems for students. First attempted tier is scored. Admin reviews submissions and assigns points.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href={`/dashboard/days/${dayId}/coding`}
              target="_blank"
              className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 transition-colors flex items-center gap-2 text-black/70 dark:text-white/70 hover:text-black dark:hover:text-white"
            >
              <span>PREVIEW_STUDENT_VIEW</span>
              <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                <path d="M6 3h7v7M13 3L7 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </Link>
          </div>
        </div>

        {/* Round Configuration Card (Timer & Points) */}
        <div className="mb-8 p-5 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-[#F8F9FA] dark:bg-[#0f0f0f]">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <p className="font-mono text-[9px] tracking-[0.3em] text-black/40 dark:text-white/40 uppercase mb-0.5">
                ROUND_SETTINGS
              </p>
              <h2 className="font-mono text-sm font-bold text-black dark:text-white uppercase tracking-wider">
                Timer & Total Round Points
              </h2>
              <p className="font-mono text-[10px] text-black/40 dark:text-white/40 mt-0.5">
                Configure countdown timer and maximum points allocated for this coding round.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs uppercase tracking-wider text-black/60 dark:text-white/60">
                  TOTAL_PTS:
                </span>
                <span className="font-mono text-sm font-bold px-2 py-1 bg-black/5 dark:bg-white/10 rounded-lg">
                  {codingPointsTotal}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTimerEnabled(!timerEnabled)}
                  className={`relative w-10 h-5 rounded-full transition-colors duration-200 focus:outline-none shrink-0 ${
                    timerEnabled ? "bg-black dark:bg-white" : "bg-black/10 dark:bg-white/10"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white dark:bg-black transition-transform duration-200 ${
                      timerEnabled ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
                <span className="font-mono text-xs uppercase tracking-wider text-black/60 dark:text-white/60">
                  {timerEnabled ? "TIMER_ENABLED" : "NO_TIMER"}
                </span>
              </div>

              {timerEnabled && (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="5"
                    max="180"
                    value={timerMinutes}
                    onChange={(e) => setTimerMinutes(e.target.value)}
                    className="w-20 border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-2.5 py-1 font-mono text-sm text-center bg-white dark:bg-[#151515] text-black dark:text-white outline-none focus:border-black dark:focus:border-white"
                  />
                  <span className="font-mono text-[10px] uppercase text-black/40 dark:text-white/40">MINS</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={isSavingConfig}
                className="font-mono text-[9px] uppercase tracking-wider px-3.5 py-1.5 rounded bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80 transition-colors disabled:opacity-50"
              >
                {configSaved ? "SAVED!" : isSavingConfig ? "SAVING..." : "SAVE_CONFIG"}
              </button>
            </div>
          </div>
        </div>

        {/* Difficulty Tabs */}
        <div className="flex border-b border-black/[0.08] dark:border-white/[0.08] mb-6 gap-2">
          {[
            { id: "beginner", label: "BEGINNER", count: beginnerQuestions.length, color: "text-green-600 dark:text-green-400" },
            { id: "intermediate", label: "INTERMEDIATE", count: intermediateQuestions.length, color: "text-amber-600 dark:text-amber-400" },
            { id: "advanced", label: "ADVANCED", count: advancedQuestions.length, color: "text-purple-600 dark:text-purple-400" },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (editingQuestion && editingQuestion.difficulty !== tab.id) {
                    setEditingQuestion(null);
                  }
                }}
                className={`font-mono text-xs uppercase tracking-wider py-3 px-5 border-b-2 transition-all flex items-center gap-2.5 ${
                  isActive
                    ? "border-black dark:border-white text-black dark:text-white font-bold"
                    : "border-transparent text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[9px] font-mono px-2 py-0.5 rounded-full ${
                    isActive
                      ? "bg-black/10 dark:bg-white/15 text-black dark:text-white"
                      : "bg-black/5 dark:bg-white/5 text-black/40 dark:text-white/40"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Difficulty Tier Action Bar */}
        <div className="flex items-center justify-between mb-6">
          <p className="font-mono text-xs uppercase tracking-widest text-black/50 dark:text-white/50">
            {activeTab.toUpperCase()}_CHALLENGES ({currentQuestions.length})
          </p>
          <button
            type="button"
            onClick={handleStartAddQuestion}
            className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/85 dark:hover:bg-white/85 transition-colors flex items-center gap-2"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
            ADD_QUESTION
          </button>
        </div>

        {/* Question Form Modal / Inline Editor */}
        <AnimatePresence>
          {editingQuestion && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="mb-8 p-6 rounded-xl border-2 border-black/20 dark:border-white/20 bg-white dark:bg-[#111111] shadow-xl"
            >
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
                <div>
                  <p className="font-mono text-[9px] tracking-[0.3em] text-black/40 dark:text-white/40 uppercase">
                    {editingQuestion.questionId ? "EDIT_QUESTION" : "NEW_QUESTION"} // {activeTab.toUpperCase()}
                  </p>
                  <h3 className="font-display font-bold text-lg uppercase tracking-tight">
                    {editingQuestion.title || "Untitled Problem"}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingQuestion(null)}
                  className="p-1.5 rounded-lg text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white transition-colors"
                >
                  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                    <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  </svg>
                </button>
              </div>

              <form onSubmit={handleSaveQuestion} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div className="md:col-span-3">
                    <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                      PROBLEM_TITLE *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Reverse a String, Two Sum, Binary Search..."
                      value={editingQuestion.title}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, title: e.target.value })
                      }
                      className={fieldClass}
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                      ORDER_NUMBER
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={editingQuestion.order}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, order: e.target.value })
                      }
                      className={fieldClass}
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                    PROBLEM_DESCRIPTION (MARKDOWN SUPPORTED) *
                  </label>
                  <textarea
                    rows={6}
                    required
                    placeholder="Write problem statement, expected constraints, and format..."
                    value={editingQuestion.description}
                    onChange={(e) =>
                      setEditingQuestion({ ...editingQuestion, description: e.target.value })
                    }
                    className={fieldClass}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                      MAX_POINTS
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      placeholder="10"
                      value={editingQuestion.maxPoints}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, maxPoints: e.target.value })
                      }
                      className={fieldClass}
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                      SAMPLE_INPUT (OPTIONAL)
                    </label>
                    <textarea
                      rows={3}
                      placeholder='e.g. nums = [2,7,11,15], target = 9'
                      value={editingQuestion.sampleInput}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, sampleInput: e.target.value })
                      }
                      className={fieldClass}
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                      SAMPLE_OUTPUT (OPTIONAL)
                    </label>
                    <textarea
                      rows={3}
                      placeholder='e.g. [0, 1]'
                      value={editingQuestion.sampleOutput}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, sampleOutput: e.target.value })
                      }
                      className={fieldClass}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingQuestion(null)}
                    className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-black/60 dark:text-white/60"
                  >
                    CANCEL
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingQuestion}
                    className="font-mono text-[10px] uppercase tracking-wider px-5 py-2 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/85 dark:hover:bg-white/85 transition-colors disabled:opacity-50"
                  >
                    {isSavingQuestion ? "SAVING..." : "SAVE_QUESTION"}
                  </button>
                </div>
              </form>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Questions List */}
        {currentQuestions.length === 0 ? (
          <div className="py-16 text-center border-2 border-dashed border-black/10 dark:border-white/10 rounded-xl">
            <p className="font-mono text-xs uppercase tracking-widest text-black/30 dark:text-white/30 mb-2">
              NO_{activeTab.toUpperCase()}_QUESTIONS_YET
            </p>
            <p className="font-mono text-[11px] text-black/40 dark:text-white/40 max-w-sm mx-auto mb-4">
              Click &quot;ADD_QUESTION&quot; above to create coding practice challenges for this difficulty level.
            </p>
            <button
              type="button"
              onClick={handleStartAddQuestion}
              className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg border border-black/20 dark:border-white/20 hover:bg-black dark:hover:bg-white hover:text-white dark:hover:text-black transition-all"
            >
              + CREATE_FIRST_QUESTION
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {currentQuestions.map((q, idx) => (
              <div
                key={q._id}
                className="p-5 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0c0c0c] hover:border-black/20 dark:hover:border-white/20 transition-all"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-black/5 dark:bg-white/10 text-black/60 dark:text-white/60">
                        Q{idx + 1} // ORDER: {q.order}
                      </span>
                      <span
                        className={`font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded ${
                          q.difficulty === "beginner"
                            ? "bg-green-500/10 text-green-600 dark:text-green-400"
                            : q.difficulty === "intermediate"
                            ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                            : "bg-purple-500/10 text-purple-600 dark:text-purple-400"
                        }`}
                      >
                      {q.difficulty}
                      </span>
                      <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                        {q.maxPoints || 10} PTS
                      </span>
                    </div>
                    <h4 className="font-display font-bold text-base uppercase tracking-tight text-black dark:text-white">
                      {q.title}
                    </h4>
                    <p className="font-mono text-xs text-black/60 dark:text-white/60 mt-1 line-clamp-2 leading-relaxed">
                      {q.description}
                    </p>

                    {(q.sampleInput || q.sampleOutput) && (
                      <div className="mt-3 flex flex-wrap gap-4 text-[10px] font-mono text-black/40 dark:text-white/40">
                        {q.sampleInput && (
                          <div>
                            <span className="font-semibold text-black/60 dark:text-white/60">INPUT:</span>{" "}
                            <span className="bg-black/5 dark:bg-white/5 px-1.5 py-0.5 rounded">
                              {q.sampleInput.slice(0, 40)}
                              {q.sampleInput.length > 40 ? "..." : ""}
                            </span>
                          </div>
                        )}
                        {q.sampleOutput && (
                          <div>
                            <span className="font-semibold text-black/60 dark:text-white/60">OUTPUT:</span>{" "}
                            <span className="bg-black/5 dark:bg-white/5 px-1.5 py-0.5 rounded">
                              {q.sampleOutput.slice(0, 40)}
                              {q.sampleOutput.length > 40 ? "..." : ""}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartEditQuestion(q)}
                      className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-black/70 dark:text-white/70"
                    >
                      EDIT
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteQuestion(q._id)}
                      className="font-mono text-[9px] uppercase tracking-wider p-1.5 rounded text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      title="Delete Question"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                        <path d="M3 4h10M6 4V2h4v2M6 7v5M10 7v5M4 4l.5 9h7l.5-9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
