"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { uploadQuizImage, deleteQuizImage } from "../../../lib/supabase";
import { toDatetimeLocal, toTimestamp } from "../../../lib/time";
import { getDayDeadlineState, validateDayDeadlines } from "../../../../convex/deadlines";

/**
 * Purpose:
 *   Editor panel for a single bootcamp day. Allows updating title,
 *   description, videoUrl, taskDescription and managing quiz questions.
 *   Saves via updateDay and upsertQuiz mutations.
 *
 * Args:
 *   dayId   string   The Convex ID of the day to edit.
 *   onClose function Callback to dismiss the editor panel.
 */
export default function DayEditor({ dayId, onClose }) {
  const day = useQuery(api.content.getDay, { dayId });
  const quiz = useQuery(api.content.getQuiz, { dayId });

  const updateDay = useMutation(api.content.updateDay);
  const deleteDay = useMutation(api.content.deleteDay);
  const upsertQuiz = useMutation(api.content.upsertQuiz);
  const resetAllQuizAttempts = useMutation(api.content.resetAllQuizAttempts);

  const [formData, setFormData] = useState({
    title: "", description: "", videoUrl: "", googleMeetLink: "", taskDescription: "",
    isLiveSession: false,
    unlockAtStr: "", deadlineAtStr: "", lateDeadlineAtStr: "",
    quizPointsOnTime: "", taskPointsOnTime: 0, taskPointsLate: 0, order: 0,
    targetDepartments: [], targetYears: [], targetCodingLevels: []
  });
  const [sections, setSections] = useState([]);
  const [references, setReferences] = useState([]);
  const [descriptiveQuestions, setDescriptiveQuestions] = useState([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(null); // "sIdx-qIdx" key while uploading

  const [timeLimit, setTimeLimit] = useState(15);
  const [feedbackEnabled, setFeedbackEnabled] = useState(false);
  const [starRatingEnabled, setStarRatingEnabled] = useState(false);
  const [feedbackQuestion, setFeedbackQuestion] = useState("What did you think of today's session?");
  const [attendanceEnabled, setAttendanceEnabled] = useState(false);
  const [attendancePoints, setAttendancePoints] = useState(5);
  const [attendanceFeedbackQuestion, setAttendanceFeedbackQuestion] = useState("Share your thoughts on today's session to mark your attendance.");
  const [codingEnabled, setCodingEnabled] = useState(false);
  const [isOpeningCoding, setIsOpeningCoding] = useState(false);
  const [now] = useState(() => Date.now());
  const router = useRouter();

  // Syncs local form fields from the day fetched via Convex query.
  useEffect(() => {
    if (day) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFormData({
        title: day.title || "",
        description: day.description || "",
        videoUrl: day.videoUrl || "",
        googleMeetLink: day.googleMeetLink || "",
        isLiveSession: day.isLiveSession || false,
        taskDescription: day.taskDescription || "",
        unlockAtStr: toDatetimeLocal(day.unlockAt),
        deadlineAtStr: toDatetimeLocal(day.deadlineAt),
        lateDeadlineAtStr: toDatetimeLocal(day.lateDeadlineAt),
        // Preserve "unset" as an empty field rather than collapsing it to 0 —
        // unset means "1 point per question", 0 means "worth no points".
        quizPointsOnTime: day.quizPointsOnTime !== undefined ? day.quizPointsOnTime : "",
        taskPointsOnTime: day.taskPointsOnTime || 0,
        taskPointsLate: day.taskPointsLate || 0,
        order: day.order || 0,
        targetDepartments: day.targetDepartments || [],
        targetYears: day.targetYears || [],
        targetCodingLevels: day.targetCodingLevels || []
      });
      setReferences(day.references || []);
      setDescriptiveQuestions(day.descriptiveQuestions || []);
      setFeedbackEnabled(day.feedbackEnabled || false);
      setStarRatingEnabled(day.starRatingEnabled || false);
      setFeedbackQuestion(day.feedbackQuestion || "What did you think of today's session?");
      setAttendanceEnabled(day.attendanceEnabled || false);
      setAttendancePoints(day.attendancePoints !== undefined ? day.attendancePoints : 5);
      setAttendanceFeedbackQuestion(day.attendanceFeedbackQuestion || "Share your thoughts on today's session to mark your attendance.");
      setCodingEnabled(day.codingEnabled || false);
    }
  }, [day]);

  // Syncs local quiz-builder state from the quiz fetched via Convex query.
  useEffect(() => {
    if (quiz) {
      if (quiz.sections && quiz.sections.length > 0) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSections(quiz.sections);
      } else if (quiz.questions && quiz.questions.length > 0) {
        setSections([{
          id: crypto.randomUUID(),
          title: quiz.isComprehensive ? "Comprehensive Quiz" : "Quiz",
          type: quiz.isComprehensive ? "comprehensive" : "normal",
          passage: quiz.passage || "",
          questions: quiz.questions.map(q => ({ ...q, id: crypto.randomUUID() }))
        }]);
      } else {
        setSections([]);
      }
      setTimeLimit(quiz.timeLimit !== undefined ? quiz.timeLimit : 15);
    } else if (quiz === null) {
      setSections([]);
      setTimeLimit(15);
    }
  }, [quiz]);

  const resolveNullableField = (nextValue, existingValue) => {
    if (nextValue !== null && nextValue !== undefined) return nextValue;
    return existingValue !== undefined ? null : undefined;
  };

  const handleSave = async () => {
    const nextUnlockAt = toTimestamp(formData.unlockAtStr);
    const nextDeadlineAt = toTimestamp(formData.deadlineAtStr);
    const nextLateDeadlineAt = toTimestamp(formData.lateDeadlineAtStr);
    const deadlineError = validateDayDeadlines(nextDeadlineAt, nextLateDeadlineAt);
    if (deadlineError) {
      alert(deadlineError);
      return false;
    }

    setIsSaving(true);
    try {
      const parsedQuizPoints = parseInt(formData.quizPointsOnTime, 10);
      const rawQuizPoints =
        String(formData.quizPointsOnTime).trim() === ""
          ? null
          : Math.max(0, Number.isFinite(parsedQuizPoints) ? parsedQuizPoints : 0);
      const rawFeedbackQuestion = feedbackEnabled ? feedbackQuestion : null;
      const parsedAttendancePoints = parseInt(attendancePoints, 10);
      const rawAttendancePoints = attendanceEnabled
        ? Math.max(0, Number.isFinite(parsedAttendancePoints) ? parsedAttendancePoints : 0)
        : null;
      const rawAttendanceFeedbackQuestion = attendanceEnabled
        ? attendanceFeedbackQuestion
        : null;

      const payload = {
        title: formData.title,
        description: formData.description,
        videoUrl: formData.videoUrl,
        googleMeetLink: formData.googleMeetLink,
        isLiveSession: formData.isLiveSession,
        taskDescription: formData.taskDescription,
        unlockAt: resolveNullableField(nextUnlockAt, day.unlockAt),
        deadlineAt: resolveNullableField(nextDeadlineAt, day.deadlineAt),
        lateDeadlineAt: resolveNullableField(nextLateDeadlineAt, day.lateDeadlineAt),
        // Empty field => unset (1 pt/question). Explicit 0 => preserved as 0.
        quizPointsOnTime: resolveNullableField(rawQuizPoints, day.quizPointsOnTime),
        taskPointsOnTime: Math.max(0, parseInt(formData.taskPointsOnTime, 10) || 0),
        taskPointsLate: Math.max(0, parseInt(formData.taskPointsLate, 10) || 0),
        order: parseInt(formData.order, 10) || 0,
        targetDepartments: formData.targetDepartments,
        targetYears: formData.targetYears,
        targetCodingLevels: formData.targetCodingLevels,
        references: references.filter(r => r.trim() !== ""),
        descriptiveQuestions: descriptiveQuestions.filter(q => q.trim() !== ""),
        feedbackEnabled,
        starRatingEnabled,
        feedbackQuestion: resolveNullableField(rawFeedbackQuestion, day.feedbackQuestion),
        attendanceEnabled,
        attendancePoints: resolveNullableField(rawAttendancePoints, day.attendancePoints),
        attendanceFeedbackQuestion: resolveNullableField(
          rawAttendanceFeedbackQuestion,
          day.attendanceFeedbackQuestion
        ),
        codingEnabled,
      };
      await updateDay({ dayId, ...payload });
      const parsedTimeLimit = parseInt(timeLimit, 10);
      await upsertQuiz({
        dayId,
        sections,
        timeLimit:
          String(timeLimit).trim() !== "" && Number.isFinite(parsedTimeLimit)
            ? parsedTimeLimit
            : undefined,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      return true;
    } catch (e) {
      console.error(e);
      alert("Failed to save: " + (e?.message || "Unknown error"));
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleManageCodingQuestions = async () => {
    if (!codingEnabled) {
      alert("Please enable the coding round toggle first.");
      return;
    }

    setIsOpeningCoding(true);
    const success = await handleSave();
    if (success) {
      router.push(`/admin/content/coding/${dayId}`);
    } else {
      setIsOpeningCoding(false);
    }
  };

  const handleDelete = async () => {
    if (confirm("Delete this day permanently?")) {
      await deleteDay({ dayId });
      onClose();
    }
  };

  const toggleTarget = (field, value) => {
    setFormData(prev => {
      const current = prev[field] || [];
      if (current.includes(value)) {
        return { ...prev, [field]: current.filter(v => v !== value) };
      } else {
        return { ...prev, [field]: [...current, value] };
      }
    });
  };

  if (!day) return (
    <div className="py-10 text-center">
      <p className="font-mono text-[10px] tracking-widest text-black/25 dark:text-white/25 uppercase">LOADING_DAY_EDITOR...</p>
    </div>
  );

  const fieldClass = "w-full border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-2.5 font-mono text-sm outline-none focus:border-black dark:focus:border-white transition-colors bg-white dark:bg-[#111111] text-black dark:text-white placeholder:text-black/20 dark:placeholder:text-white/20";

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-6 bg-white dark:bg-[#0a0a0a] relative"
    >
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <p className="font-mono text-[9px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase mb-1">EDITING_DAY</p>
          <h3 className="font-display font-black text-xl tracking-tight uppercase text-black dark:text-white">{day.title}</h3>
        </div>
        <button onClick={onClose} className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white">
          <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {/* Target Audiences */}
      <div className="mb-8 p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-[#F8F9FA] dark:bg-[#111111]">
        <div className="mb-4">
          <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">TARGET_AUDIENCE</p>
          <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mt-0.5">Leave blank to make this day visible to everyone.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-2">TARGET_DEPARTMENTS</label>
            <div className="flex flex-wrap gap-2">
              {["CSE", "EC", "EEE"].map(dept => (
                <button
                  key={dept}
                  onClick={() => toggleTarget("targetDepartments", dept)}
                  className={`font-mono text-xs uppercase px-3 py-1.5 rounded-lg border transition-colors ${(formData.targetDepartments || []).includes(dept)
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
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-2">TARGET_YEARS</label>
            <div className="flex flex-wrap gap-2">
              {["1st Year", "2nd Year", "3rd Year", "4th Year"].map(yr => (
                <button
                  key={yr}
                  onClick={() => toggleTarget("targetYears", yr)}
                  className={`font-mono text-xs uppercase px-3 py-1.5 rounded-lg border transition-colors ${(formData.targetYears || []).includes(yr)
                      ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black"
                      : "border-black/10 text-black/60 hover:bg-black/5 dark:border-white/10 dark:text-white/60 dark:hover:bg-white/5"
                    }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-2">TARGET_CODING_LEVELS</label>
            <div className="flex flex-wrap gap-2">
              {["beginner", "intermediate", "advanced"].map(level => (
                <button
                  key={level}
                  onClick={() => toggleTarget("targetCodingLevels", level)}
                  className={`font-mono text-xs uppercase px-3 py-1.5 rounded-lg border transition-colors ${(formData.targetCodingLevels || []).includes(level)
                      ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black"
                      : "border-black/10 text-black/60 hover:bg-black/5 dark:border-white/10 dark:text-white/60 dark:hover:bg-white/5"
                    }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Form fields */}
      <div className="space-y-4 mb-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">TITLE</label>
            <input type="text" value={formData.title} onChange={e => setFormData({ ...formData, title: e.target.value })} className={fieldClass} />
          </div>
          <div>
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">DAY_ORDER</label>
            <input type="number" value={formData.order} onChange={e => setFormData({ ...formData, order: e.target.value })} className={fieldClass} />
          </div>
        </div>
        <div>
          <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">DESCRIPTION</label>
          <textarea value={formData.description} onChange={e => setFormData({ ...formData, description: e.target.value })} placeholder="Describe the day's topic..." rows={3} className={fieldClass} />
        </div>
        <div className="flex items-center gap-2 mb-2">
          <input
            type="checkbox"
            checked={formData.isLiveSession}
            onChange={e => {
              const checked = e.target.checked;
              setFormData({ ...formData, isLiveSession: checked });
              if (checked) {
                setAttendanceEnabled(true);
                const parsed = Number(attendancePoints);
                if (String(attendancePoints ?? "").trim() === "" || !Number.isFinite(parsed) || parsed <= 0) {
                  setAttendancePoints(5);
                }
              }
            }}
            className="w-4 h-4 rounded border-black/20 dark:border-white/20 accent-black dark:accent-white"
          />
          <label className="font-mono text-xs uppercase tracking-widest text-black/60 dark:text-white/60">Is this a Live Session (Google Meet) instead of YouTube?</label>
        </div>

        {formData.isLiveSession ? (
          <div>
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">GOOGLE_MEET_LINK (LEAVE BLANK IF TBD)</label>
            <input type="text" value={formData.googleMeetLink} onChange={e => setFormData({ ...formData, googleMeetLink: e.target.value })} placeholder="https://meet.google.com/..." className={fieldClass} />
          </div>
        ) : (
          <div>
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">VIDEO_URL (YOUTUBE)</label>
            <input type="text" value={formData.videoUrl} onChange={e => setFormData({ ...formData, videoUrl: e.target.value })} placeholder="https://youtube.com/watch?v=..." className={fieldClass} />
          </div>
        )}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase">REFERENCES / LINKS</label>
            <button onClick={() => setReferences([...references, ""])} className="font-mono text-[8px] uppercase px-2 py-0.5 border border-black/10 dark:border-white/10 rounded hover:bg-black/5 dark:hover:bg-white/5 transition-colors">+ ADD</button>
          </div>
          <div className="space-y-2">
            {references.length === 0 ? (
              <p className="font-mono text-[10px] text-black/30 dark:text-white/30 italic">No references added.</p>
            ) : (
              references.map((ref, idx) => (
                <div key={idx} className="flex gap-2">
                  <input type="text" value={ref} onChange={e => { const n = [...references]; n[idx] = e.target.value; setReferences(n); }} placeholder="https://..." className={fieldClass} />
                  <button onClick={() => setReferences(references.filter((_, i) => i !== idx))} className="text-black/30 dark:text-white/30 hover:text-red-500 transition-colors px-2">×</button>
                </div>
              ))
            )}
          </div>
        </div>
        <div>
          <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">TASK_DESCRIPTION (MARKDOWN)</label>
          <textarea value={formData.taskDescription} onChange={e => setFormData({ ...formData, taskDescription: e.target.value })} placeholder="Describe the task using Markdown format..." rows={4} className={fieldClass} />
        </div>
      </div>

      {/* Access Control & Timing */}
      {(() => {
        const previewUnlock = toTimestamp(formData.unlockAtStr);
        const previewDeadline = toTimestamp(formData.deadlineAtStr);
        const previewLate = toTimestamp(formData.lateDeadlineAtStr);
        const orderingError = validateDayDeadlines(previewDeadline, previewLate);
        const previewState = getDayDeadlineState(
          { unlockAt: previewUnlock, deadlineAt: previewDeadline, lateDeadlineAt: previewLate },
          now
        );
        const statusText = orderingError
          ? "INVALID_DEADLINES"
          : previewState.isLockedBefore
            ? "UPCOMING"
            : previewState.isLockedAfter
              ? "SUBMISSIONS_CLOSED"
              : previewState.isLateGrace
                ? "LATE_GRACE_OPEN"
                : "OPEN";
        const statusStyle = orderingError || previewState.isLockedAfter
          ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
          : previewState.isLateGrace || previewState.isLockedBefore
            ? "border-orange-500/30 bg-orange-500/10 text-orange-600 dark:text-orange-400"
            : "border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400";

        return (
          <div className="mb-8">
            <div className="flex items-center justify-between mb-2">
              <p className="font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase">
                ACCESS_CONTROL_&_DEADLINES
              </p>
              <span className={`font-mono text-[9px] uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${statusStyle}`}>
                {statusText}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase">UNLOCK_AT</label>
                  {formData.unlockAtStr && (
                    <button type="button" onClick={() => setFormData({ ...formData, unlockAtStr: "" })} className="font-mono text-[8px] uppercase text-black/40 dark:text-white/40 hover:text-red-500">CLEAR</button>
                  )}
                </div>
                <input type="datetime-local" value={formData.unlockAtStr} onChange={e => setFormData({ ...formData, unlockAtStr: e.target.value })} className={fieldClass} />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase">PROPER_DEADLINE</label>
                  {formData.deadlineAtStr && (
                    <button type="button" onClick={() => setFormData({ ...formData, deadlineAtStr: "" })} className="font-mono text-[8px] uppercase text-black/40 dark:text-white/40 hover:text-red-500">CLEAR</button>
                  )}
                </div>
                <input type="datetime-local" value={formData.deadlineAtStr} onChange={e => setFormData({ ...formData, deadlineAtStr: e.target.value })} className={fieldClass} />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase">LATE_LOCK_DEADLINE</label>
                  {formData.lateDeadlineAtStr && (
                    <button type="button" onClick={() => setFormData({ ...formData, lateDeadlineAtStr: "" })} className="font-mono text-[8px] uppercase text-black/40 dark:text-white/40 hover:text-red-500">CLEAR</button>
                  )}
                </div>
                <input type="datetime-local" value={formData.lateDeadlineAtStr} onChange={e => setFormData({ ...formData, lateDeadlineAtStr: e.target.value })} className={fieldClass} />
              </div>
            </div>
            {orderingError && (
              <p className="font-mono text-[10px] text-red-600 dark:text-red-400 mt-2">
                ⚠ {orderingError} Clear or set a later date before saving.
              </p>
            )}
            {!orderingError && previewState.isLockedAfter && (
              <p className="font-mono text-[10px] text-amber-600 dark:text-amber-400 mt-2">
                ⚠ This day&apos;s deadline is in the past — students will see submissions as closed for tasks, quizzes, and coding.
              </p>
            )}
          </div>
        );
      })()}

      {/* Scoring & Timing */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <div>
          <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">QUIZ_ON_TIME</label>
          <input type="number" min="0" placeholder="1 pt / question" value={formData.quizPointsOnTime} onChange={e => setFormData({ ...formData, quizPointsOnTime: e.target.value })} className={fieldClass} />
          <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mt-1">
            {String(formData.quizPointsOnTime).trim() === ""
              ? "Blank: 1 point per correct answer."
              : (parseInt(formData.quizPointsOnTime) === 0
                ? "⚠ 0 = this quiz awards NO points. Leave blank for 1 pt/question."
                : `Total ${parseInt(formData.quizPointsOnTime) || 0} pts, split across all questions.`)}
          </p>
        </div>
        <div>
          <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">TASK_ON_TIME</label>
          <input type="number" value={formData.taskPointsOnTime} onChange={e => setFormData({ ...formData, taskPointsOnTime: e.target.value })} className={fieldClass} />
        </div>
        <div>
          <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">TASK_LATE</label>
          <input type="number" value={formData.taskPointsLate} onChange={e => setFormData({ ...formData, taskPointsLate: e.target.value })} className={fieldClass} />
        </div>
        <div>
          <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">TIME_LIMIT_PER_Q</label>
          <input
            type="number"
            placeholder="e.g. 15 (Blank = No limit)"
            value={timeLimit}
            onChange={e => setTimeLimit(e.target.value)}
            className={fieldClass}
          />
        </div>
      </div>

      {/* Quiz Sections */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">QUIZ_SECTIONS</p>
          <div className="flex gap-2 items-center">
            <button onClick={async () => {
              if (confirm("WARNING: This will wipe all existing quiz scores for this day and deduct points from the leaderboard. Students will be able to retake the quiz. Are you absolutely sure?")) {
                await resetAllQuizAttempts({ dayId });
                alert("All student attempts for this quiz have been reset.");
              }
            }} className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 transition-all flex items-center gap-1.5">
              RESET_ALL_ATTEMPTS
            </button>
            <button onClick={() => {
              setSections([...sections, {
                id: crypto.randomUUID(),
                title: "New Quiz",
                type: "normal",
                questions: []
              }]);
            }} className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/[0.1] dark:border-white/[0.1] hover:bg-black dark:hover:bg-white hover:text-white dark:hover:text-black hover:border-black dark:hover:border-white transition-all flex items-center gap-1.5">
              + NORMAL_QUIZ
            </button>
            <button onClick={() => {
              setSections([...sections, {
                id: crypto.randomUUID(),
                title: "New Comprehensive Quiz",
                type: "comprehensive",
                passage: "",
                questions: []
              }]);
            }} className="font-mono text-[9px] uppercase tracking-wider px-3 py-1.5 rounded border border-black/[0.1] dark:border-white/[0.1] hover:bg-black dark:hover:bg-white hover:text-white dark:hover:text-black hover:border-black dark:hover:border-white transition-all flex items-center gap-1.5">
              + COMPREHENSIVE_QUIZ
            </button>
          </div>
        </div>

        {sections.length === 0 ? (
          <div className="py-6 text-center border border-dashed border-black/10 dark:border-white/10 rounded-lg">
            <p className="font-mono text-[10px] text-black/25 dark:text-white/25 uppercase tracking-widest">NO_SECTIONS // ADD ABOVE</p>
          </div>
        ) : (
          <div className="space-y-8">
            {sections.map((section, sIdx) => (
              <div key={section.id || sIdx} className="p-4 border border-black/[0.1] dark:border-white/[0.1] rounded-xl bg-white dark:bg-[#0a0a0a]">
                <div className="flex items-center justify-between mb-4 pb-4 border-b border-black/[0.05] dark:border-white/[0.05]">
                  <div className="flex-1 mr-4">
                    <div className="mb-3">
                      <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">SECTION TITLE</label>
                      <input
                        type="text"
                        value={section.title}
                        onChange={e => {
                          const n = [...sections];
                          n[sIdx].title = e.target.value;
                          setSections(n);
                        }}
                        className="w-full bg-transparent font-mono text-sm border-none outline-none focus:ring-0 p-0 text-black dark:text-white"
                        placeholder="Enter quiz title..."
                      />
                    </div>
                    <div>
                      <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">TIME LIMIT PER Q (SECONDS)</label>
                      <input
                        type="number"
                        value={section.timeLimit === undefined ? "" : section.timeLimit}
                        onChange={e => {
                          const n = [...sections];
                          n[sIdx].timeLimit = e.target.value ? parseInt(e.target.value) : undefined;
                          setSections(n);
                        }}
                        className="w-full bg-transparent font-mono text-sm border-none outline-none focus:ring-0 p-0 text-black dark:text-white"
                        placeholder="e.g. 15 (Blank = Fallback to global)"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[9px] uppercase tracking-wider px-2 py-1 bg-black/5 dark:bg-white/5 rounded text-black/50 dark:text-white/50">{section.type}</span>
                    <button onClick={() => {
                      if (confirm("Delete this section?")) {
                        setSections(sections.filter((_, i) => i !== sIdx));
                      }
                    }} className="p-1 text-black/30 dark:text-white/30 hover:text-red-500 transition-colors">
                      <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                        <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                    </button>
                  </div>
                </div>

                {section.type === "comprehensive" && (
                  <div className="mb-6">
                    <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">PASSAGE / ESSAY (MARKDOWN)</label>
                    <textarea
                      value={section.passage || ""}
                      onChange={e => {
                        const n = [...sections];
                        n[sIdx].passage = e.target.value;
                        setSections(n);
                      }}
                      placeholder="Paste the passage here..."
                      rows={4}
                      className={fieldClass}
                    />
                  </div>
                )}

                <div className="mb-4 flex items-center justify-between">
                  <p className="font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase">QUESTIONS</p>
                  <button onClick={() => {
                    const n = [...sections];
                    n[sIdx].questions.push({
                      id: crypto.randomUUID(),
                      question: "New Question",
                      options: ["Option A", "Option B"],
                      answerIndex: 0
                    });
                    setSections(n);
                  }} className="font-mono text-[9px] uppercase tracking-wider text-black/50 dark:text-white/50 hover:text-black dark:hover:text-white transition-colors">
                    + ADD_QUESTION
                  </button>
                </div>

                <div className="space-y-4">
                  {section.questions.map((q, qIdx) => (
                    <div key={q.id || qIdx} className="p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-lg bg-[#F8F9FA] dark:bg-[#111111]">
                      <div className="flex gap-3 items-start mb-3">
                        <span className="font-mono text-[9px] text-black/30 dark:text-white/30 mt-1 shrink-0">Q{qIdx + 1}</span>
                        <textarea
                          rows={3}
                          value={q.question}
                          onChange={e => {
                            const n = [...sections];
                            n[sIdx].questions[qIdx].question = e.target.value;
                            setSections(n);
                          }}
                          className="flex-1 border border-black/[0.12] dark:border-white/[0.12] rounded-md bg-transparent outline-none font-mono text-sm text-black dark:text-white focus:border-black dark:focus:border-white p-2 transition-colors resize-y"
                        />
                        <button onClick={() => {
                          if (window.confirm("Delete question?")) {
                            const n = [...sections];
                            n[sIdx].questions = n[sIdx].questions.filter((_, i) => i !== qIdx);
                            setSections(n);
                          }
                        }} className="p-1 text-black/30 dark:text-white/30 hover:text-red-500 transition-colors shrink-0">
                          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                          </svg>
                        </button>
                      </div>

                      {/* Question Image Upload */}
                      <div className="pl-6 mb-3">
                        {q.imageUrl ? (
                          <div className="flex items-start gap-4">
                            <div className="relative inline-block group">
                              <img
                                src={q.imageUrl}
                                alt={`Question ${qIdx + 1} image`}
                                className="max-h-40 rounded-lg border border-black/[0.08] dark:border-white/[0.08] object-contain bg-white dark:bg-[#0a0a0a]"
                              />
                              <button
                                onClick={async () => {
                                  if (window.confirm("Remove this image?")) {
                                    try {
                                      await deleteQuizImage(q.imageUrl);
                                    } catch (e) {
                                      console.warn("Could not delete from storage:", e);
                                    }
                                    const n = [...sections];
                                    n[sIdx].questions[qIdx].imageUrl = undefined;
                                    setSections(n);
                                  }
                                }}
                                className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg text-xs font-bold"
                                title="Remove image"
                              >
                                ×
                              </button>
                            </div>
                            <label className={`inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-wider px-3 py-2 rounded-lg border border-dashed border-black/[0.15] dark:border-white/[0.15] hover:border-black/30 dark:hover:border-white/30 transition-all cursor-pointer ${uploadingImage === `${sIdx}-${qIdx}` ? "opacity-50 pointer-events-none" : "text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white"
                              }`}>
                              <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                                <path d="M11.5 2.5l2 2-9 9H2.5v-2l9-9z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                              {uploadingImage === `${sIdx}-${qIdx}` ? "UPLOADING..." : "CHANGE_IMAGE"}
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  setUploadingImage(`${sIdx}-${qIdx}`);
                                  try {
                                    const oldUrl = q.imageUrl;
                                    const url = await uploadQuizImage(file);
                                    if (oldUrl) {
                                      try {
                                        await deleteQuizImage(oldUrl);
                                      } catch (err) {
                                        console.warn("Could not delete old image from storage:", err);
                                      }
                                    }
                                    const n = [...sections];
                                    n[sIdx].questions[qIdx].imageUrl = url;
                                    setSections(n);
                                  } catch (err) {
                                    console.error(err);
                                    alert("Image upload failed: " + err.message);
                                  } finally {
                                    setUploadingImage(null);
                                    e.target.value = "";
                                  }
                                }}
                              />
                            </label>
                          </div>
                        ) : (
                          <label className={`inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-wider px-3 py-2 rounded-lg border border-dashed border-black/[0.15] dark:border-white/[0.15] hover:border-black/30 dark:hover:border-white/30 transition-all cursor-pointer ${uploadingImage === `${sIdx}-${qIdx}` ? "opacity-50 pointer-events-none" : "text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white"
                            }`}>
                            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                              <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                            {uploadingImage === `${sIdx}-${qIdx}` ? "UPLOADING..." : "ADD_IMAGE"}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                setUploadingImage(`${sIdx}-${qIdx}`);
                                try {
                                  const url = await uploadQuizImage(file);
                                  const n = [...sections];
                                  n[sIdx].questions[qIdx].imageUrl = url;
                                  setSections(n);
                                } catch (err) {
                                  console.error(err);
                                  alert("Image upload failed: " + err.message);
                                } finally {
                                  setUploadingImage(null);
                                  e.target.value = "";
                                }
                              }}
                            />
                          </label>
                        )}
                      </div>
                      <div className="space-y-2 pl-6">
                        {q.options.map((opt, oIdx) => (
                          <div key={oIdx} className="flex items-center gap-3">
                            <input type="radio" name={`correct-${sIdx}-${qIdx}`} checked={q.answerIndex === oIdx}
                              onChange={() => {
                                const n = [...sections];
                                n[sIdx].questions[qIdx].answerIndex = oIdx;
                                setSections(n);
                              }}
                              className="accent-black"
                            />
                            <input
                              type="text"
                              value={opt}
                              onChange={e => {
                                const n = [...sections];
                                n[sIdx].questions[qIdx].options[oIdx] = e.target.value;
                                setSections(n);
                              }}
                              className="flex-1 border-b border-black/[0.08] dark:border-white/[0.08] bg-transparent outline-none font-mono text-xs text-black dark:text-white focus:border-black dark:focus:border-white pb-0.5 transition-colors"
                            />
                            <button onClick={() => {
                              const n = [...sections];
                              n[sIdx].questions[qIdx].options = n[sIdx].questions[qIdx].options.filter((_, i) => i !== oIdx);
                              if (n[sIdx].questions[qIdx].answerIndex >= oIdx) {
                                n[sIdx].questions[qIdx].answerIndex = Math.max(0, n[sIdx].questions[qIdx].answerIndex - 1);
                              }
                              setSections(n);
                            }} className="text-black/20 dark:text-white/20 hover:text-red-400 transition-colors font-mono text-xs px-1">×</button>
                          </div>
                        ))}
                        <button
                          onClick={() => {
                            const n = [...sections];
                            n[sIdx].questions[qIdx].options.push(`Option ${n[sIdx].questions[qIdx].options.length + 1}`);
                            setSections(n);
                          }}
                          className="font-mono text-[9px] text-black/40 dark:text-white/40 hover:text-black dark:hover:text-white uppercase tracking-wider transition-colors mt-1 inline-block"
                        >
                          + ADD_OPTION
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Feedback Section */}
      <div className="mb-8 p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-[#F8F9FA] dark:bg-[#111111]">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">TASK_FEEDBACK</p>
            <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mt-0.5">Show a feedback prompt when submitting the task</p>
          </div>
          <button
            onClick={() => setFeedbackEnabled(!feedbackEnabled)}
            className={`relative w-10 h-5 rounded-full transition-colors duration-200 focus:outline-none shrink-0 ${feedbackEnabled ? "bg-black dark:bg-white" : "bg-black/10 dark:bg-white/10"
              }`}
          >
            <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white dark:bg-black transition-transform duration-200 ${feedbackEnabled ? "translate-x-5" : "translate-x-0"
              }`} />
          </button>
        </div>
        {feedbackEnabled && (
          <div className="mt-3 pt-3 border-t border-black/[0.06] dark:border-white/[0.06]">
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">FEEDBACK_QUESTION</label>
            <textarea
              value={feedbackQuestion}
              onChange={e => setFeedbackQuestion(e.target.value)}
              rows={2}
              placeholder="e.g. What did you think of today's session?"
              className="w-full border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#0a0a0a] rounded-lg px-3 py-2 font-mono text-sm text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white resize-none"
            />
          </div>
        )}
      </div>

      {/* Star Rating Section */}
      <div className="mb-8 p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-[#F8F9FA] dark:bg-[#111111]">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">STAR_RATING</p>
            <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mt-0.5">Enable students to give a star rating when submitting task feedback</p>
          </div>
          <button
            onClick={() => setStarRatingEnabled(!starRatingEnabled)}
            className={`relative w-10 h-5 rounded-full transition-colors duration-200 focus:outline-none shrink-0 ${starRatingEnabled ? "bg-black dark:bg-white" : "bg-black/10 dark:bg-white/10"
              }`}
          >
            <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white dark:bg-black transition-transform duration-200 ${starRatingEnabled ? "translate-x-5" : "translate-x-0"
              }`} />
          </button>
        </div>
      </div>

      {/* Attendance & Day Feedback Section */}
      <div className="mb-8 p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-[#F8F9FA] dark:bg-[#111111]">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">ATTENDANCE_TRACKING</p>
            <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mt-0.5">Controls attendance points for both monitor/admin marking (including spreadsheet upload) and student day feedback</p>
          </div>
          <button
            onClick={() => setAttendanceEnabled(!attendanceEnabled)}
            className={`relative w-10 h-5 rounded-full transition-colors duration-200 focus:outline-none shrink-0 ${attendanceEnabled ? "bg-black dark:bg-white" : "bg-black/10 dark:bg-white/10"
              }`}
          >
            <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white dark:bg-black transition-transform duration-200 ${attendanceEnabled ? "translate-x-5" : "translate-x-0"
              }`} />
          </button>
        </div>
        {attendanceEnabled && (
          <div className="mt-3 pt-3 border-t border-black/[0.06] dark:border-white/[0.06]">
            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">ATTENDANCE_POINTS</label>
            <input
              type="number"
              min="0"
              value={attendancePoints}
              onChange={e => setAttendancePoints(e.target.value)}
              className="w-full border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#0a0a0a] rounded-lg px-3 py-2 font-mono text-sm text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white mb-1"
            />
            <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mb-3">Points granted when this day&apos;s attendance is marked. Set to 0 for attendance tracking without points.</p>

            <label className="block font-mono text-[9px] tracking-[0.2em] text-black/40 dark:text-white/40 uppercase mb-1.5">ATTENDANCE_FEEDBACK_QUESTION</label>
            <textarea
              value={attendanceFeedbackQuestion}
              onChange={e => setAttendanceFeedbackQuestion(e.target.value)}
              rows={2}
              placeholder="e.g. Share your thoughts on today's session to mark your attendance."
              className="w-full border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#0a0a0a] rounded-lg px-3 py-2 font-mono text-sm text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white resize-none"
            />
          </div>
        )}
      </div>

      {/* Descriptive Questionnaire Section */}
      <div className="mb-8 p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-[#F8F9FA] dark:bg-[#111111]">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">DESCRIPTIVE_QUESTIONNAIRE</p>
            <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mt-0.5">Add descriptive questions for students who did not attend live. Max 3 points total.</p>
          </div>
          <button onClick={() => setDescriptiveQuestions([...descriptiveQuestions, ""])} className="font-mono text-[8px] uppercase px-2 py-0.5 border border-black/10 dark:border-white/10 rounded hover:bg-black/5 dark:hover:bg-white/5 transition-colors">+ ADD</button>
        </div>
        <div className="space-y-2 mt-3">
          {descriptiveQuestions.length === 0 ? (
            <p className="font-mono text-[10px] text-black/30 dark:text-white/30 italic">No descriptive questions added.</p>
          ) : (
            descriptiveQuestions.map((q, idx) => (
              <div key={idx} className="flex gap-2">
                <input type="text" value={q} onChange={e => { const n = [...descriptiveQuestions]; n[idx] = e.target.value; setDescriptiveQuestions(n); }} placeholder="Question text..." className="flex-1 border border-black/[0.12] dark:border-white/[0.12] rounded-lg px-4 py-2.5 font-mono text-sm outline-none focus:border-black dark:focus:border-white transition-colors bg-white dark:bg-[#111111] text-black dark:text-white placeholder:text-black/20 dark:placeholder:text-white/20" />
                <button onClick={() => setDescriptiveQuestions(descriptiveQuestions.filter((_, i) => i !== idx))} className="text-black/30 dark:text-white/30 hover:text-red-500 transition-colors px-2">×</button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Coding Round Section */}
      <div className="mb-8 p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-[#F8F9FA] dark:bg-[#111111]">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="font-mono text-[10px] tracking-[0.3em] text-black/30 dark:text-white/30 uppercase">CODING_ROUND</p>
            <p className="font-mono text-[9px] text-black/40 dark:text-white/40 mt-0.5">Add coding questions to this day. Volunteers mark each answer out of its max points.</p>
          </div>
          <button
            type="button"
            onClick={() => setCodingEnabled(!codingEnabled)}
            className={`relative w-10 h-5 rounded-full transition-colors duration-200 focus:outline-none shrink-0 ${codingEnabled ? "bg-black dark:bg-white" : "bg-black/10 dark:bg-white/10"
              }`}
          >
            <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white dark:bg-black transition-transform duration-200 ${codingEnabled ? "translate-x-5" : "translate-x-0"
              }`} />
          </button>
        </div>
        {codingEnabled && (
          <div className="mt-4 pt-4 border-t border-black/[0.06] dark:border-white/[0.06] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="font-mono text-[9px] text-black/50 dark:text-white/50">
                {(formData.targetCodingLevels || []).length > 0
                  ? `Only ${formData.targetCodingLevels.join(" / ")} students see this day.`
                  : "Tip: pick TARGET_CODING_LEVELS above so only students at that level see this day."}
                {" "}Each question has its own max points ({day?.codingPointsTotal || 0} PTS total).
              </p>
              <button
                type="button"
                onClick={handleManageCodingQuestions}
                disabled={isOpeningCoding || isSaving}
                className="font-mono text-[9px] uppercase tracking-wider px-3.5 py-1.5 rounded bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80 transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                <span>{isOpeningCoding ? "SAVING & OPENING..." : "MANAGE_CODING_QUESTIONS"}</span>
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
                  <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer actions */}
      <div className="flex justify-between items-center pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
        <button onClick={handleDelete} className="font-mono text-[9px] uppercase tracking-wider px-4 py-2.5 rounded border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors flex items-center gap-2">
          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
            <path d="M3 4h10M6 4V2h4v2M6 7v5M10 7v5M4 4l.5 9h7l.5-9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          DELETE_DAY
        </button>
        <button onClick={handleSave} disabled={isSaving} className="font-mono text-[9px] uppercase tracking-wider px-6 py-2.5 rounded bg-black dark:bg-white text-white dark:text-black hover:bg-black/80 dark:hover:bg-white/80 transition-colors disabled:opacity-50 flex items-center gap-2">
          {saved ? (
            <><svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none"><path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg> SAVED</>
          ) : isSaving ? "SAVING..." : (
            <><svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none"><path d="M4 8h8M4 11h8M4 5h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg> SAVE_CHANGES</>
          )}
        </button>
      </div>
    </motion.div>
  );
}
