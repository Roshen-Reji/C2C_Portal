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
  const upsertRefMaterial = useMutation(api.coding.upsertReferenceMaterial);
  const deleteRefMaterial = useMutation(api.coding.deleteReferenceMaterial);

  const [activeTab, setActiveTab] = useState("beginner");
  const [timerEnabled, setTimerEnabled] = useState(false);
  const [timerMinutes, setTimerMinutes] = useState(30);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configSaved, setConfigSaved] = useState(false);

  const codingPointsTotal = day?.codingPointsTotal || 0;

  // Form state for creating/editing a question
  const [editingQuestion, setEditingQuestion] = useState(null);
  const [isSavingQuestion, setIsSavingQuestion] = useState(false);

  // Reference material state
  const refMaterial = useQuery(api.coding.getReferenceMaterial, { difficulty: activeTab });
  const [refExpanded, setRefExpanded] = useState(false);
  const [refTitle, setRefTitle] = useState("");
  const [refDescription, setRefDescription] = useState("");
  const [refLinks, setRefLinks] = useState([]);
  const [isSavingRef, setIsSavingRef] = useState(false);
  const [refSaved, setRefSaved] = useState(false);

  // Syncs local timer form fields from the async Convex config query.
  useEffect(() => {
    if (config) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTimerEnabled(config.timerEnabled || false);
      if (config.timerDuration) {
        setTimerMinutes(Math.round(config.timerDuration / 60));
      }
    }
  }, [config]);

  // Sync reference material form when query result changes or tab switches
  useEffect(() => {
    if (refMaterial) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRefTitle(refMaterial.title || "");
      setRefDescription(refMaterial.description || "");
      setRefLinks(refMaterial.links || []);
    } else {
      setRefTitle("");
      setRefDescription("");
      setRefLinks([]);
    }
  }, [refMaterial, activeTab]);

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
          UNAUTHORIZED_ACCESS {"// ADMINS ONLY"}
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

  const currentTierAllocatedPoints = currentQuestions.reduce(
    (sum, q) => sum + (q.maxPoints || 10),
    0
  );
  const remainingTierPoints = Math.max(0, codingPointsTotal - currentTierAllocatedPoints);
  const isTierBudgetFull = codingPointsTotal > 0 && currentTierAllocatedPoints >= codingPointsTotal;

  const otherQuestions = currentQuestions.filter((q) => q._id !== editingQuestion?.questionId);
  const otherQuestionsPoints = otherQuestions.reduce((sum, q) => sum + (q.maxPoints || 10), 0);
  const maxAllowedForEditingQuestion = Math.max(1, codingPointsTotal - otherQuestionsPoints);

  const handleSaveTimerConfig = async () => {
    setIsSavingConfig(true);
    try {
      await saveConfig({
        dayId,
        timerEnabled,
        timerDuration: timerEnabled ? (parseInt(timerMinutes) || 30) * 60 : undefined,
      });
      setConfigSaved(true);
      setTimeout(() => setConfigSaved(false), 2000);
    } catch (err) {
      console.error(err);
      alert("Failed to save timer settings: " + (err.message || "Unknown error"));
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleStartAddQuestion = () => {
    if (codingPointsTotal <= 0) {
      alert("Total coding points for this round is 0. Please return to the Day Editor to assign total points before adding questions.");
      return;
    }
    const available = codingPointsTotal - currentTierAllocatedPoints;
    if (available <= 0) {
      alert(`Cannot add more questions. All ${codingPointsTotal} points for ${activeTab.toUpperCase()} challenges have already been allocated.`);
      return;
    }
    setEditingQuestion({
      questionId: undefined,
      dayId,
      difficulty: activeTab,
      title: "",
      description: "",
      sampleInput: "",
      sampleOutput: "",
      maxPoints: Math.min(10, available),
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

    if (codingPointsTotal <= 0) {
      alert("Total coding points for this day is 0. Please return to the Day Editor to set total points.");
      return;
    }

    const maxPointsValue = parseInt(editingQuestion.maxPoints);
    if (isNaN(maxPointsValue) || maxPointsValue <= 0) {
      alert("Question points must be at least 1.");
      return;
    }
    
    // Calculate points allocated to other questions in this tier
    const others = currentQuestions.filter((q) => q._id !== editingQuestion.questionId);
    const othersPoints = others.reduce((sum, q) => sum + (q.maxPoints || 10), 0);
    const maxAllowed = codingPointsTotal - othersPoints;

    if (maxPointsValue > maxAllowed) {
      alert(`Cannot save question. Setting ${maxPointsValue} PTS would make the total for ${activeTab.toUpperCase()} (${othersPoints + maxPointsValue} PTS) exceed the day's total maximum (${codingPointsTotal} PTS).\n\nMaximum points available for this question: ${maxAllowed} PTS.`);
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
      alert("Failed to save question: " + (err.message || "Unknown error"));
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
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => router.push(`/admin/content?dayId=${dayId}`)}
              className="font-mono text-xs uppercase tracking-wider text-black/70 dark:text-white/70 hover:text-black dark:hover:text-white transition-colors flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 font-semibold"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                <path d="M10 13L5 8l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              <span>BACK_TO_DAY_EDITOR</span>
            </button>
            <span className="text-black/20 dark:text-white/20 font-mono text-xs">/</span>
            <span className="font-mono text-[10px] uppercase tracking-widest text-black/60 dark:text-white/60">
              DAY_{day?.order || 0} {"//"} {day?.title}
            </span>
          </div>

          <button
            type="button"
            onClick={() => router.push(`/admin/content?dayId=${dayId}`)}
            className="font-mono text-[10px] uppercase tracking-wider px-3.5 py-1.5 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/85 dark:hover:bg-white/85 transition-colors flex items-center gap-1.5 font-bold"
          >
            <span>DONE_EDITING</span>
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M13.5 4.5l-7 7-3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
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

        {/* Round Configuration Card (Timer & Points Info) */}
        <div className="mb-6 p-5 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-[#F8F9FA] dark:bg-[#0f0f0f]">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <p className="font-mono text-[9px] tracking-[0.3em] text-black/40 dark:text-white/40 uppercase mb-0.5">
                ROUND_SETTINGS
              </p>
              <h2 className="font-mono text-sm font-bold text-black dark:text-white uppercase tracking-wider">
                Timer & Total Points Overview
              </h2>
              <p className="font-mono text-[10px] text-black/40 dark:text-white/40 mt-0.5">
                Total points are set in Day Editor. Configure countdown timer below.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/5 dark:bg-white/10 border border-black/5 dark:border-white/5">
                <span className="font-mono text-xs uppercase tracking-wider text-black/60 dark:text-white/60">
                  DAY_MAX_POINTS:
                </span>
                <span className="font-mono text-sm font-bold text-black dark:text-white">
                  {codingPointsTotal} PTS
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
                onClick={handleSaveTimerConfig}
                disabled={isSavingConfig}
                className="font-mono text-[9px] uppercase tracking-wider px-3.5 py-1.5 rounded bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80 transition-colors disabled:opacity-50"
              >
                {configSaved ? "SAVED!" : isSavingConfig ? "SAVING..." : "SAVE_TIMER"}
              </button>
            </div>
          </div>
        </div>

        {/* Reference Material Editor (per-difficulty) */}
        <div className="mb-6 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0c0c0c] overflow-hidden">
          <button
            type="button"
            onClick={() => setRefExpanded(!refExpanded)}
            className="w-full flex items-center justify-between p-4 hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                  <path d="M3 2h10a1 1 0 011 1v10a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1zm1 2v2h8V4H4zm0 4v1h5V8H4zm0 3v1h3v-1H4z" fill="currentColor"/>
                </svg>
              </div>
              <div className="text-left">
                <p className="font-mono text-xs font-bold uppercase tracking-wider text-black dark:text-white">
                  Reference Material — {activeTab.toUpperCase()}
                </p>
                <p className="font-mono text-[10px] text-black/40 dark:text-white/40 mt-0.5">
                  {refMaterial ? `"${refMaterial.title}" • ${(refMaterial.links || []).length} link(s)` : "No material set — click to add"}
                </p>
              </div>
            </div>
            <svg className={`w-4 h-4 text-black/40 dark:text-white/40 transition-transform ${refExpanded ? 'rotate-180' : ''}`} viewBox="0 0 16 16" fill="none">
              <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>

          <AnimatePresence>
            {refExpanded && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className="px-4 pb-5 pt-2 space-y-4 border-t border-black/[0.06] dark:border-white/[0.06]">
                  <p className="font-mono text-[10px] text-black/50 dark:text-white/50">
                    This reference material is shared across ALL coding days for the <strong>{activeTab.toUpperCase()}</strong> tier. Students see it as a collapsible panel during the coding round.
                  </p>

                  {/* Title */}
                  <div>
                    <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                      BOARD_TITLE *
                    </label>
                    <input
                      type="text"
                      placeholder={`e.g. ${activeTab.charAt(0).toUpperCase() + activeTab.slice(1)} Reference Guide`}
                      value={refTitle}
                      onChange={(e) => setRefTitle(e.target.value)}
                      className={fieldClass}
                    />
                  </div>

                  {/* Description */}
                  <div>
                    <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                      DESCRIPTION / NOTES (MARKDOWN)
                    </label>
                    <textarea
                      rows={4}
                      placeholder="Key concepts, tips, syntax cheatsheets, or any content students should reference while coding..."
                      value={refDescription}
                      onChange={(e) => setRefDescription(e.target.value)}
                      className={fieldClass}
                    />
                  </div>

                  {/* Links */}
                  <div>
                    <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">
                      REFERENCE_LINKS
                    </label>
                    <div className="space-y-2">
                      {refLinks.map((link, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Label (e.g. Python Docs)"
                            value={link.label}
                            onChange={(e) => {
                              const updated = [...refLinks];
                              updated[idx] = { ...updated[idx], label: e.target.value };
                              setRefLinks(updated);
                            }}
                            className={`flex-1 ${fieldClass}`}
                          />
                          <input
                            type="url"
                            placeholder="https://..."
                            value={link.url}
                            onChange={(e) => {
                              const updated = [...refLinks];
                              updated[idx] = { ...updated[idx], url: e.target.value };
                              setRefLinks(updated);
                            }}
                            className={`flex-[2] ${fieldClass}`}
                          />
                          <button
                            type="button"
                            onClick={() => setRefLinks(refLinks.filter((_, i) => i !== idx))}
                            className="p-1.5 rounded text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors shrink-0"
                          >
                            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                              <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                            </svg>
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setRefLinks([...refLinks, { label: "", url: "" }])}
                        className="font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 rounded border border-dashed border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-black/60 dark:text-white/60 flex items-center gap-1.5"
                      >
                        <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none">
                          <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                        </svg>
                        ADD_LINK
                      </button>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between pt-2">
                    {refMaterial && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (confirm(`Delete ALL reference material for ${activeTab.toUpperCase()}? Students will no longer see it.`)) {
                            try {
                              await deleteRefMaterial({ difficulty: activeTab });
                              setRefTitle(""); setRefDescription(""); setRefLinks([]);
                            } catch (err) {
                              alert("Failed to delete: " + (err.message || "Unknown error"));
                            }
                          }
                        }}
                        className="font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 rounded text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/40 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      >
                        DELETE_MATERIAL
                      </button>
                    )}
                    <div className="flex items-center gap-2 ml-auto">
                      {refSaved && (
                        <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">SAVED!</span>
                      )}
                      <button
                        type="button"
                        disabled={isSavingRef || !refTitle.trim()}
                        onClick={async () => {
                          setIsSavingRef(true);
                          try {
                            const validLinks = refLinks.filter(l => l.label.trim() && l.url.trim());
                            await upsertRefMaterial({
                              difficulty: activeTab,
                              title: refTitle.trim(),
                              description: refDescription.trim() || undefined,
                              links: validLinks.length > 0 ? validLinks : undefined,
                            });
                            setRefSaved(true);
                            setTimeout(() => setRefSaved(false), 2000);
                          } catch (err) {
                            alert("Failed to save reference material: " + (err.message || "Unknown error"));
                          } finally {
                            setIsSavingRef(false);
                          }
                        }}
                        className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50 font-bold flex items-center gap-1.5"
                      >
                        {isSavingRef ? "SAVING..." : "SAVE_REFERENCE_MATERIAL"}
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Warning if Day Coding Points is 0 */}
        {codingPointsTotal === 0 && (
          <div className="mb-6 p-4 rounded-xl border border-amber-300 dark:border-amber-700/50 bg-amber-50 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <svg className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
              <p className="font-mono text-xs">
                Total coding points for this day is currently <strong>0</strong>. Return to Day Editor to set points before adding questions.
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.push(`/admin/content?dayId=${dayId}`)}
              className="font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 rounded bg-amber-600 text-white hover:bg-amber-700 transition-colors shrink-0"
            >
              SET_POINTS_IN_DAY_EDITOR
            </button>
          </div>
        )}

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
        {/* Difficulty Tier Points Budget & Action Bar */}
        <div className="mb-6 p-4 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0c0c0c] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-xs uppercase tracking-wider font-bold text-black dark:text-white">
              {activeTab.toUpperCase()}_CHALLENGES ({currentQuestions.length})
            </span>
            <span className="text-black/20 dark:text-white/20 font-mono text-xs">|</span>
            <span className="font-mono text-xs uppercase text-black/60 dark:text-white/60">
              BUDGET:
            </span>
            <span className="font-mono text-xs px-2.5 py-0.5 rounded bg-black/5 dark:bg-white/10 font-bold">
              {currentTierAllocatedPoints} / {codingPointsTotal} PTS
            </span>
            {isTierBudgetFull ? (
              <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-green-500/10 text-green-600 dark:text-green-400 font-bold">
                TIER BUDGET FULL
              </span>
            ) : (
              <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                {remainingTierPoints} PTS AVAILABLE
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleStartAddQuestion}
            disabled={codingPointsTotal === 0 || isTierBudgetFull}
            className="font-mono text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/85 dark:hover:bg-white/85 transition-colors flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
            title={isTierBudgetFull ? "All points for this tier have been allocated" : codingPointsTotal === 0 ? "Set total points in Day Editor first" : "Add question"}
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
                    {editingQuestion.questionId ? "EDIT_QUESTION" : "NEW_QUESTION"} {"//"} {activeTab.toUpperCase()}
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
                      POINTS (MAX: {maxAllowedForEditingQuestion} PTS) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      max={maxAllowedForEditingQuestion}
                      placeholder="10"
                      value={editingQuestion.maxPoints}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, maxPoints: e.target.value })
                      }
                      className={fieldClass}
                    />
                    <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mt-1">
                      Available for this question: {maxAllowedForEditingQuestion} PTS (Round total: {codingPointsTotal} PTS)
                    </p>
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
                        Q{idx + 1} {"//"} ORDER: {q.order}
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

        {/* Footer Return Action */}
        <div className="mt-12 pt-6 border-t border-black/[0.08] dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="font-mono text-xs text-black/50 dark:text-white/50">
            Finished configuring questions? Return to Day Editor to continue or save other day content.
          </p>
          <button
            type="button"
            onClick={() => router.push(`/admin/content?dayId=${dayId}`)}
            className="font-mono text-[10px] uppercase tracking-wider px-5 py-2.5 rounded-lg bg-black dark:bg-white text-white dark:text-black hover:bg-black/85 dark:hover:bg-white/85 transition-colors flex items-center gap-2 font-bold shrink-0"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M10 13L5 8l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            RETURN_TO_DAY_EDITOR
          </button>
        </div>
      </div>
    </div>
  );
}
