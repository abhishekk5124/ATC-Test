import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Grid2x2,
  Lock,
  MessageCircle,
  Printer,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  X,
} from 'lucide-react';
import { InstituteLogo } from './InstituteLogo';
import { ContentRenderer } from './ContentRenderer';
import { WhatsAppShareModal } from './WhatsAppShareModal';
import {
  fetchExamSolutionsByKey,
  submitStudentAttempt,
  subscribeToAttempt,
  triggerAttemptHold,
  updateStudentProgress,
} from '../services/firestoreService';
import type {
  AnswerPaletteStatus,
  AttemptRecord,
  ExamPaperRecord,
  ExamSolutionRecord,
  QuestionAnswerState,
  StudentQuestion,
} from '../utils/examSchema';
import {
  evaluateAttempt,
  formatClock,
  formatDateTime,
  hasSavedResponse,
} from '../utils/scoring';
import {
  buildWhatsAppScorecardMessage,
  generateStudentScorecardPdf,
  triggerBlobDownload,
} from '../utils/pdfExport';

interface StudentExamFlowProps {
  paper: ExamPaperRecord;
  initialAttempt: AttemptRecord;
  onExitToPortal: () => void;
}

const PALETTE_STYLE: Record<AnswerPaletteStatus, { bg: string; text: string; label: string; code: string }> = {
  not_visited: { bg: 'bg-slate-100 border-slate-300', text: 'text-slate-700', label: 'Not Visited', code: 'NV' },
  not_answered: { bg: 'bg-red-50 border-red-300', text: 'text-[#B91C1C]', label: 'Not Answered', code: 'NA' },
  answered: { bg: 'bg-emerald-50 border-emerald-500', text: 'text-[#15803D]', label: 'Answered', code: 'A' },
  marked_for_review: { bg: 'bg-indigo-50 border-indigo-400', text: 'text-[#4338CA]', label: 'Marked for Review', code: 'MR' },
  answered_and_marked: { bg: 'bg-[#1E3A5F] border-[#1E3A5F]', text: 'text-white', label: 'Answered & Marked', code: 'AM' },
};

export function StudentExamFlow({ paper, initialAttempt, onExitToPortal }: StudentExamFlowProps) {
  const [attempt, setAttempt] = useState<AttemptRecord>(initialAttempt);
  const [answers, setAnswers] = useState<Record<string, QuestionAnswerState>>(initialAttempt.answers || {});
  const [sectionElapsed, setSectionElapsed] = useState<Record<string, number>>(
    initialAttempt.sectionElapsedSeconds || {}
  );
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const [sectionIdx, setSectionIdx] = useState(0);
  const [questionIdx, setQuestionIdx] = useState(0);
  const [draftOptionId, setDraftOptionId] = useState<number | null>(null);
  const [draftInt, setDraftInt] = useState('');
  const [instructionsAccepted, setInstructionsAccepted] = useState(false);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [solutions, setSolutions] = useState<ExamSolutionRecord | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [sessionDeleted, setSessionDeleted] = useState(false);

  // Keep refs for event listeners (prevents stale closures in visibilitychange/blur/timeout)
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const sectionElapsedRef = useRef(sectionElapsed);
  sectionElapsedRef.current = sectionElapsed;
  const submittingRef = useRef(false);
  const holdTriggeredRef = useRef(false);
  const blurTimeoutRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const orderCounterRef = useRef<number>(
    Object.values(initialAttempt.answers || {}).reduce(
      (max, a) => Math.max(max, a.answeredOrder ?? 0),
      0
    )
  );

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 2200);
  }, []);

  // Real-time Firestore listener so Admin "Grant OK & Resume" or "Force Submit" reflects instantaneously
  useEffect(() => {
    const unsubscribe = subscribeToAttempt(attempt.attemptId, (live) => {
      if (!live) {
        setSessionDeleted(true);
        return;
      }
      const prevStatus = attemptRef.current.status;
      const wasHeld = attemptRef.current.isHeld;
      setAttempt(live);
      if (prevStatus === 'submitted' && live.status === 'instructions') {
        setAnswers({});
        setSectionElapsed({});
        setSectionIdx(0);
        setQuestionIdx(0);
        setDraftOptionId(null);
        setDraftInt('');
        setInstructionsAccepted(false);
        setSolutions(null);
        submittingRef.current = false;
        holdTriggeredRef.current = false;
        orderCounterRef.current = 0;
        showToast('Administrator reset this test for a retake.');
      } else if (wasHeld && !live.isHeld && live.status === 'in_progress') {
        holdTriggeredRef.current = false;
        showToast('Administrator approved your resume.');
      }
      if (live.status === 'submitted') {
        fetchExamSolutionsByKey(initialAttempt.securityKey)
          .then((sol) => setSolutions(sol))
          .catch(() => {});
      }
    });
    return unsubscribe;
  }, [attempt.attemptId, initialAttempt.securityKey, paper.testId]);

  // If initialAttempt already submitted (e.g. reload), fetch solutions immediately
  useEffect(() => {
    if (attempt.status === 'submitted' && !solutions) {
      fetchExamSolutionsByKey(attempt.securityKey)
        .then((sol) => setSolutions(sol))
        .catch(() => {});
    }
  }, [attempt.status, attempt.securityKey, solutions]);

  // Wake Lock API to keep screen on while taking test
  const requestWakeLock = useCallback(async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> };
      };
      if (nav.wakeLock && !wakeLockRef.current) {
        const sentinel = await nav.wakeLock.request('screen');
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener('release', () => {
          wakeLockRef.current = null;
          setWakeLockActive(false);
        });
      }
    } catch {
      // Unsupported browser or iframe policy
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    } catch {
      // Ignore
    } finally {
      setWakeLockActive(false);
    }
  }, []);

  useEffect(() => {
    if (attempt.status === 'in_progress' && !attempt.isHeld) {
      requestWakeLock();
    } else if (attempt.status === 'submitted') {
      releaseWakeLock();
    }
    return () => {
      if (attempt.status !== 'in_progress') {
        releaseWakeLock();
      }
    };
  }, [attempt.status, attempt.isHeld, requestWakeLock, releaseWakeLock]);

  // Finalize & Submit helper (used for manual submit and auto-submit on timeout)
  const finalizeSubmission = useCallback(
    async (reason: 'manual' | 'time_up' | 'window_closed') => {
      if (submittingRef.current || attemptRef.current.status === 'submitted') return;
      submittingRef.current = true;
      setSubmitting(true);
      setConfirmSubmitOpen(false);
      try {
        const sol = await fetchExamSolutionsByKey(attemptRef.current.securityKey);
        const evalResult = evaluateAttempt(
          paper.sections,
          sol?.solutions || {},
          answersRef.current
        );
        await submitStudentAttempt(
          attemptRef.current.attemptId,
          reason,
          answersRef.current,
          sectionElapsedRef.current,
          {
            score: evalResult.score,
            totalMarks: evalResult.totalMarks,
            percentage: evalResult.percentage,
            accuracy: evalResult.accuracy,
            correctCount: evalResult.correctCount,
            wrongCount: evalResult.wrongCount,
            skippedCount: evalResult.skippedCount,
            sectionScores: evalResult.sectionScores,
          }
        );
        setSolutions(sol);
        setAttempt((prev) => ({
          ...prev,
          status: 'submitted',
          isHeld: false,
          holdReason: '',
          submittedAt: Math.floor(Date.now() / 1000),
          submissionReason: reason,
          score: evalResult.score,
          totalMarks: evalResult.totalMarks,
          percentage: evalResult.percentage,
          accuracy: evalResult.accuracy,
          correctCount: evalResult.correctCount,
          wrongCount: evalResult.wrongCount,
          skippedCount: evalResult.skippedCount,
          sectionScores: evalResult.sectionScores,
          answers: answersRef.current,
        }));
        releaseWakeLock();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      } catch {
        submittingRef.current = false;
        showToast('Submission failed. Please check your connection and try again.');
      } finally {
        setSubmitting(false);
      }
    },
    [paper.sections, releaseWakeLock, showToast]
  );

  // Heartbeat 1-second clock + automatic timeout submission + section timer tracking
  useEffect(() => {
    const interval = window.setInterval(() => {
      const t = Math.floor(Date.now() / 1000);
      setNowSec(t);

      const currentAtt = attemptRef.current;
      // Waiting room auto-advance when exact starting timestamp arrives
      if (currentAtt.status === 'waiting' && t >= paper.test_starting_timestamp) {
        updateStudentProgress(currentAtt.attemptId, { status: 'instructions' }).catch(() => {});
        setAttempt((prev) => ({ ...prev, status: 'instructions' }));
      }

      // Active exam timers & auto-submit even if held!
      if (currentAtt.status === 'in_progress') {
        if (!currentAtt.isHeld) {
          setSectionElapsed((prev) => {
            const key = String(sectionIdx);
            return { ...prev, [key]: (prev[key] || 0) + 1 };
          });
        }
        if (currentAtt.endsAt > 0 && t >= currentAtt.endsAt) {
          finalizeSubmission(
            t >= paper.test_ending_timestamp ? 'window_closed' : 'time_up'
          );
        }
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [finalizeSubmission, paper.test_starting_timestamp, paper.test_ending_timestamp, sectionIdx]);

  // Anti-cheat hold trigger
  const handleViolation = useCallback(
    async (reason: string) => {
      const currentAtt = attemptRef.current;
      if (currentAtt.status !== 'in_progress' || currentAtt.isHeld || submittingRef.current) {
        return;
      }
      if (holdTriggeredRef.current) return;
      holdTriggeredRef.current = true;

      const nextCount = (currentAtt.violationCount || 0) + 1;
      setAttempt((prev) => ({
        ...prev,
        isHeld: true,
        holdReason: reason,
        violationCount: nextCount,
        lastViolationAt: Math.floor(Date.now() / 1000),
      }));

      try {
        await triggerAttemptHold(
          currentAtt.attemptId,
          reason,
          nextCount,
          answersRef.current,
          sectionElapsedRef.current
        );
      } catch {
        // Keep local lock active even on transient network hiccup
      }
    },
    []
  );

  useEffect(() => {
    if (attempt.status !== 'in_progress') return;

    const onVisibilityChange = () => {
      if (document.hidden) {
        handleViolation('Tab switched, browser minimized, or screen turned off');
      } else if (!attemptRef.current.isHeld) {
        requestWakeLock();
      }
    };

    const onBlur = () => {
      if (attemptRef.current.isHeld || submittingRef.current) return;
      if (blurTimeoutRef.current) window.clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = window.setTimeout(() => {
        if (!document.hasFocus()) {
          handleViolation('Window lost focus or switched to another application');
        }
      }, 250);
    };

    const onFocus = () => {
      if (blurTimeoutRef.current) {
        window.clearTimeout(blurTimeoutRef.current);
        blurTimeoutRef.current = null;
      }
    };

    const onCopyCut = (e: ClipboardEvent) => {
      e.preventDefault();
      showToast('Copying is disabled during the examination.');
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const blockedCombo =
        (e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'p', 's', 'u'].includes(e.key.toLowerCase());
      if (blockedCombo) {
        e.preventDefault();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('copy', onCopyCut);
    document.addEventListener('cut', onCopyCut);
    document.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      if (blurTimeoutRef.current) window.clearTimeout(blurTimeoutRef.current);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('copy', onCopyCut);
      document.removeEventListener('cut', onCopyCut);
      document.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [attempt.status, handleViolation, requestWakeLock, showToast]);

  const currentSection = paper.sections[sectionIdx];
  const currentQuestion: StudentQuestion | undefined = currentSection?.questions[questionIdx];

  // Sync draft answer inputs when navigating between questions
  useEffect(() => {
    if (!currentQuestion) return;
    const qId = String(currentQuestion.question_id);
    const saved = answers[qId];
    setDraftOptionId(saved?.selectedOptionId ?? null);
    setDraftInt(saved?.integerValue ?? '');

    // Mark as visited (not_answered) if never visited
    if (attempt.status === 'in_progress' && !attempt.isHeld && !saved) {
      setAnswers((prev) => ({
        ...prev,
        [qId]: {
          status: 'not_answered',
          selectedOptionId: null,
          integerValue: '',
          updatedAt: Math.floor(Date.now() / 1000),
        },
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionIdx, questionIdx, attempt.status]);

  // Persist answers to Firestore
  const persistAnswers = useCallback(
    async (nextAnswers: Record<string, QuestionAnswerState>) => {
      if (attemptRef.current.isHeld || attemptRef.current.status !== 'in_progress') return;
      try {
        await updateStudentProgress(attemptRef.current.attemptId, {
          answers: nextAnswers,
          sectionElapsedSeconds: sectionElapsedRef.current,
        });
      } catch {
        // Retry gracefully on next save
      }
    },
    []
  );

  // Start test from General Instructions
  const handleStartTest = async () => {
    const startNow = Math.floor(Date.now() / 1000);
    if (startNow < paper.test_starting_timestamp) {
      showToast('Exam window has not opened yet.');
      return;
    }
    const maxEnds = Math.min(
      startNow + paper.duration_minutes * 60,
      paper.test_ending_timestamp
    );
    try {
      await updateStudentProgress(attempt.attemptId, {
        status: 'in_progress',
        startedAt: startNow,
        endsAt: maxEnds,
      });
      setAttempt((prev) => ({
        ...prev,
        status: 'in_progress',
        startedAt: startNow,
        endsAt: maxEnds,
      }));
      // Safe fullscreen & wake lock attempts
      try {
        await document.documentElement.requestFullscreen?.();
      } catch {
        // Safe inside sandboxed iframe
      }
      await requestWakeLock();
    } catch {
      showToast('Could not start test. Please retry.');
    }
  };

  // Navigate to next question (wraps into next section if at end)
  const goToNext = () => {
    if (!currentSection) return;
    if (questionIdx + 1 < currentSection.questions.length) {
      setQuestionIdx(questionIdx + 1);
    } else if (sectionIdx + 1 < paper.sections.length) {
      setSectionIdx(sectionIdx + 1);
      setQuestionIdx(0);
    } else {
      showToast('You are on the last question.');
    }
  };

  const goToPrevious = () => {
    if (questionIdx > 0) {
      setQuestionIdx(questionIdx - 1);
    } else if (sectionIdx > 0) {
      const prevSec = paper.sections[sectionIdx - 1];
      setSectionIdx(sectionIdx - 1);
      setQuestionIdx(prevSec.questions.length - 1);
    }
  };

  const hasDraftValue = () => {
    if (!currentQuestion) return false;
    if (currentQuestion.type === 'mcq') return draftOptionId !== null;
    return draftInt.trim() !== '' && /^-?\d+$/.test(draftInt.trim());
  };

  const countSectionAttempted = (secIdx: number, answerMap: Record<string, QuestionAnswerState>) => {
    const sec = paper.sections[secIdx];
    if (!sec) return 0;
    return sec.questions.filter((q) => hasSavedResponse(q, answerMap[String(q.question_id)])).length;
  };

  const enforceAttemptCapBeforeSave = (qId: string): boolean => {
    const cap = currentSection?.max_attemptable_questions;
    if (cap === null || cap === undefined) return true;
    const alreadySaved = hasSavedResponse(currentQuestion!, answers[qId]);
    if (alreadySaved) return true;
    const attemptedCount = countSectionAttempted(sectionIdx, answers);
    if (attemptedCount >= cap) {
      showToast(`This section allows at most ${cap} attempted questions. Clear another answer first.`);
      return false;
    }
    return true;
  };

  // 1. Save (and optional Mark for Review / advance)
  const applyQuestionAction = (
    action: 'save' | 'save_next' | 'skip' | 'save_mark' | 'mark_review' | 'clear'
  ) => {
    if (!currentQuestion || attempt.isHeld) return;
    const qId = String(currentQuestion.question_id);
    const now = Math.floor(Date.now() / 1000);
    let nextState: QuestionAnswerState;

    if (action === 'clear') {
      setDraftOptionId(null);
      setDraftInt('');
      nextState = {
        status: 'not_answered',
        selectedOptionId: null,
        integerValue: '',
        updatedAt: now,
      };
    } else if (action === 'skip') {
      setDraftOptionId(null);
      setDraftInt('');
      nextState = {
        status: 'not_answered',
        selectedOptionId: null,
        integerValue: '',
        updatedAt: now,
      };
    } else if (action === 'mark_review') {
      nextState = {
        status: 'marked_for_review',
        selectedOptionId: currentQuestion.type === 'mcq' ? draftOptionId : null,
        integerValue: currentQuestion.type === 'int' ? draftInt.trim() : '',
        updatedAt: now,
      };
    } else {
      // save, save_next, save_mark
      if (!hasDraftValue()) {
        if (currentQuestion.type === 'int' && draftInt.trim() !== '') {
          showToast('Please enter a valid whole integer answer.');
        } else {
          showToast('Please choose an option or enter an integer answer first.');
        }
        return;
      }
      if (!enforceAttemptCapBeforeSave(qId)) return;

      const existingOrder = answers[qId]?.answeredOrder;
      const assignedOrder = existingOrder ?? ++orderCounterRef.current;

      nextState = {
        status: action === 'save_mark' ? 'answered_and_marked' : 'answered',
        selectedOptionId: currentQuestion.type === 'mcq' ? draftOptionId : null,
        integerValue: currentQuestion.type === 'int' ? draftInt.trim() : '',
        answeredOrder: assignedOrder,
        updatedAt: now,
      };
    }

    const updatedAnswers = { ...answers, [qId]: nextState };
    setAnswers(updatedAnswers);
    persistAnswers(updatedAnswers);

    if (action === 'save') {
      showToast('Response saved.');
    } else if (action === 'save_next' || action === 'skip' || action === 'save_mark' || action === 'mark_review') {
      goToNext();
    }
  };

  // Summary counts for palette & submit dialog
  const paletteStats = useMemo(() => {
    const counts: Record<AnswerPaletteStatus, number> = {
      not_visited: 0,
      not_answered: 0,
      answered: 0,
      marked_for_review: 0,
      answered_and_marked: 0,
    };
    paper.sections.forEach((sec) => {
      sec.questions.forEach((q) => {
        const st = answers[String(q.question_id)]?.status || 'not_visited';
        counts[st] += 1;
      });
    });
    return counts;
  }, [answers, paper.sections]);

  const sectionTimerRemaining = useMemo(() => {
    const limitMin = currentSection?.section_duration_minutes;
    if (!limitMin) return null;
    const elapsed = sectionElapsed[String(sectionIdx)] || 0;
    return Math.max(0, limitMin * 60 - elapsed);
  }, [currentSection, sectionElapsed, sectionIdx]);

  const totalRemaining = attempt.endsAt > 0 ? Math.max(0, attempt.endsAt - nowSec) : paper.duration_minutes * 60;

  if (sessionDeleted) {
    return (
      <div className="min-h-screen bg-[#F8F9FB] flex items-center justify-center p-5">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <div className="w-12 h-12 mx-auto rounded-xl bg-blue-50 text-[#1E3A5F] flex items-center justify-center mb-4">
            <RotateCcw className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900 mb-2">
            Session Removed or Reset
          </h1>
          <p className="text-sm text-slate-600 mb-6">
            Your administrator has removed or reset this attempt. You can return to the portal to
            enter again with the security key if a retake is allowed.
          </p>
          <button
            type="button"
            onClick={onExitToPortal}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors"
          >
            Back to Portal
          </button>
        </div>
      </div>
    );
  }

  // --- VIEW 1: WAITING SCREEN ---
  if (attempt.status === 'waiting') {
    const waitRemaining = Math.max(0, paper.test_starting_timestamp - nowSec);
    const canProceed = waitRemaining === 0;
    return (
      <div className="min-h-screen bg-[#F8F9FB] flex flex-col">
        <header className="bg-white border-b border-slate-200 px-5 sm:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <InstituteLogo logoUrl={paper.instituteLogoUrl} name={paper.instituteName} size="sm" />
            <span className="font-display font-semibold text-slate-900 truncate">{paper.instituteName}</span>
          </div>
          <span className="text-xs text-slate-600 truncate max-w-[180px]">
            {attempt.studentName} · {attempt.studentClass}
          </span>
        </header>

        <main className="flex-1 flex items-center justify-center p-5 sm:p-8">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center">
            <div className="w-14 h-14 mx-auto rounded-xl bg-amber-50 text-[#B45309] flex items-center justify-center mb-5">
              <Clock className="w-7 h-7" aria-hidden="true" />
            </div>
            <p className="text-xs font-semibold text-[#B45309] mb-2">Waiting Room</p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 mb-3 text-balance">
              {paper.name}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed mb-8">
              You are registered and verified. The examination will unlock automatically at{' '}
              <span className="font-medium text-slate-900">
                {formatDateTime(paper.test_starting_timestamp)}
              </span>.
            </p>

            <div className="bg-slate-50 border border-slate-200 rounded-xl py-6 px-4 mb-8">
              <p className="text-xs text-slate-500 mb-2">Time until start</p>
              <p className="font-mono tabular-nums text-4xl sm:text-5xl font-semibold text-slate-900 tracking-tight">
                {formatClock(waitRemaining)}
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-slate-600 mb-8 tabular-nums">
              <span>{paper.duration_minutes} minutes duration</span>
              <span aria-hidden="true">·</span>
              <span>{paper.totalQuestions} questions</span>
              <span aria-hidden="true">·</span>
              <span>{paper.totalMarks} total marks</span>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                disabled={!canProceed}
                onClick={() => {
                  updateStudentProgress(attempt.attemptId, { status: 'instructions' }).catch(() => {});
                  setAttempt((prev) => ({ ...prev, status: 'instructions' }));
                }}
                className="w-full sm:w-auto px-6 py-3 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                {canProceed ? 'Proceed to Instructions' : 'Waiting for Scheduled Start'}
              </button>
              <button
                type="button"
                onClick={onExitToPortal}
                className="w-full sm:w-auto px-5 py-3 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Leave
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // --- VIEW 2: GENERAL INSTRUCTIONS ---
  if (attempt.status === 'instructions') {
    return (
      <div className="min-h-screen bg-[#F8F9FB] flex flex-col">
        <header className="bg-white border-b border-slate-200 px-5 sm:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <InstituteLogo logoUrl={paper.instituteLogoUrl} name={paper.instituteName} size="sm" />
            <span className="font-display font-semibold text-slate-900 truncate">{paper.instituteName}</span>
          </div>
          <span className="text-xs text-slate-600 truncate">
            {attempt.studentName} · {attempt.studentClass}
            {attempt.studentId ? ` · ${attempt.studentId}` : ''}
          </span>
        </header>

        <main className="flex-1 max-w-4xl w-full mx-auto px-5 sm:px-8 py-8 sm:py-10">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10">
            <p className="text-xs font-medium text-slate-500 mb-2">General Instructions</p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 mb-2">
              {paper.name}
            </h1>
            {paper.description && (
              <p className="text-sm text-slate-600 leading-relaxed mb-6">{paper.description}</p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-slate-200 mb-7 tabular-nums">
              <div>
                <p className="text-xs text-slate-500">Duration</p>
                <p className="text-lg font-semibold text-slate-900">{paper.duration_minutes} min</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Sections</p>
                <p className="text-lg font-semibold text-slate-900">{paper.sections.length}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Questions</p>
                <p className="text-lg font-semibold text-slate-900">{paper.totalQuestions}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Total Marks</p>
                <p className="text-lg font-semibold text-slate-900">{paper.totalMarks}</p>
              </div>
            </div>

            {paper.instructions && (
              <div className="mb-7">
                <h2 className="font-display text-base font-semibold text-slate-900 mb-2.5">
                  Examination Guidelines
                </h2>
                <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-xl p-5">
                  {paper.instructions}
                </div>
              </div>
            )}

            <div className="mb-7">
              <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
                Section &amp; Marking Overview
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Section</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Questions</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Max Attemptable</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Section Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 tabular-nums">
                    {paper.sections.map((sec, i) => (
                      <tr key={i}>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{sec.title}</p>
                          <p className="text-xs text-slate-500">{sec.description}</p>
                        </td>
                        <td className="py-3 px-4 text-right text-slate-700">{sec.questions.length}</td>
                        <td className="py-3 px-4 text-right text-slate-700">
                          {sec.max_attemptable_questions ?? 'All'}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-700">
                          {sec.section_duration_minutes ? `${sec.section_duration_minutes} min` : 'Overall timer'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-7 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm text-[#92400E] leading-relaxed">
                <p className="font-semibold mb-0.5">Important Proctoring Notice</p>
                <p>
                  Keep this window open and your screen active throughout the exam. Switching tabs,
                  minimizing the screen, turning off your display, or leaving the window will immediately
                  place your test <strong>on hold</strong> until the administrator grants OK approval.
                </p>
              </div>
            </div>

            <label className="flex items-start gap-3 mb-7 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={instructionsAccepted}
                onChange={(e) => setInstructionsAccepted(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
              />
              <span className="text-sm text-slate-800">
                I have read and understood the instructions and agree to abide by the examination rules.
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <button
                type="button"
                onClick={onExitToPortal}
                className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!instructionsAccepted}
                onClick={handleStartTest}
                className="px-7 py-3 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
              >
                I Am Ready — Start Test
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // --- VIEW 3: INSTANT SCORECARD & EXPLANATIONS ---
  if (attempt.status === 'submitted') {
    const evalDetail = solutions
      ? evaluateAttempt(paper.sections, solutions.solutions, attempt.answers || answers)
      : null;

    const pdfMeta = {
      instituteName: paper.instituteName,
      testName: paper.name,
      startTimestamp: paper.test_starting_timestamp,
      endTimestamp: paper.test_ending_timestamp,
      durationMinutes: paper.duration_minutes,
      totalQuestions: paper.totalQuestions,
      totalMarks: paper.totalMarks,
    };

    const handleDownloadScorecardPdf = () => {
      const { blob, filename } = generateStudentScorecardPdf(pdfMeta, attempt);
      triggerBlobDownload(blob, filename);
      showToast('Scorecard PDF downloaded.');
    };

    const waMessage = buildWhatsAppScorecardMessage(pdfMeta, attempt);

    return (
      <div className="min-h-screen bg-[#F8F9FB] pb-12">
        <header className="no-print bg-white border-b border-slate-200 px-4 sm:px-8 h-auto min-h-16 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <InstituteLogo logoUrl={paper.instituteLogoUrl} name={paper.instituteName} size="sm" />
            <span className="font-display font-semibold text-slate-900 truncate">{paper.instituteName}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadScorecardPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              WhatsApp
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              aria-label="Print scorecard"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Print</span>
            </button>
            <button
              type="button"
              onClick={onExitToPortal}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors whitespace-nowrap"
            >
              Done
            </button>
          </div>
        </header>

        <main className="print-container max-w-4xl mx-auto px-4 sm:px-8 pt-7 space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-slate-200">
              <div>
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D] mb-2">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Examination Scorecard
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                  {paper.name}
                </h1>
              </div>
              <div className="text-left sm:text-right tabular-nums">
                <p className="text-xs text-slate-500">Final Score</p>
                <p className="font-display text-4xl font-bold text-[#1E3A5F]">
                  {attempt.score}
                  <span className="text-xl font-normal text-slate-400"> / {attempt.totalMarks}</span>
                </p>
                <p className="text-xs font-medium text-slate-600 mt-0.5">{attempt.percentage}%</p>
              </div>
            </div>

            {/* Prominent Student Identity Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4 px-4 my-5 bg-slate-50 border border-slate-200 rounded-xl">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Student Name</p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">{attempt.studentName}</p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500">Class / Group</p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">{attempt.studentClass}</p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500">Roll Number / Student ID</p>
                <p className="text-sm font-semibold font-mono text-slate-900 mt-0.5">
                  {attempt.studentId || '—'}
                </p>
              </div>
            </div>

            {shareOpen && (
              <WhatsAppShareModal
                title="Send Scorecard to WhatsApp"
                message={waMessage}
                buildPdf={() => generateStudentScorecardPdf(pdfMeta, attempt)}
                onClose={() => setShareOpen(false)}
              />
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 py-6 border-b border-slate-200 tabular-nums">
              <div>
                <p className="text-xs text-slate-500">Correct</p>
                <p className="text-xl font-semibold text-[#15803D]">{attempt.correctCount}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Wrong</p>
                <p className="text-xl font-semibold text-[#B91C1C]">{attempt.wrongCount}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Skipped</p>
                <p className="text-xl font-semibold text-slate-700">{attempt.skippedCount}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Accuracy</p>
                <p className="text-xl font-semibold text-slate-900">{attempt.accuracy}%</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Holds / Violations</p>
                <p className="text-xl font-semibold text-slate-900">{attempt.violationCount}</p>
              </div>
            </div>

            <div className="mt-6">
              <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
                Section Breakdown
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Section</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Attempted</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Correct</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Wrong</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Skipped</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 tabular-nums">
                    {(attempt.sectionScores || []).map((s) => (
                      <tr key={s.sectionIndex}>
                        <td className="py-3 px-4 font-medium text-slate-900">{s.title}</td>
                        <td className="py-3 px-3 text-right">{s.attempted}</td>
                        <td className="py-3 px-3 text-right text-[#15803D] font-medium">{s.correct}</td>
                        <td className="py-3 px-3 text-right text-[#B91C1C] font-medium">{s.wrong}</td>
                        <td className="py-3 px-3 text-right text-slate-600">{s.skipped}</td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-900">
                          {s.score} / {s.maxMarks}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-4 tabular-nums">
              Submitted {formatDateTime(attempt.submittedAt)} · Reason:{' '}
              {attempt.submissionReason === 'time_up'
                ? 'Timer Expired (Auto-submitted)'
                : attempt.submissionReason === 'window_closed'
                ? 'Exam Window Closed'
                : attempt.submissionReason === 'admin_force_submit'
                ? 'Submitted by Administrator'
                : 'Submitted by Student'}
            </p>
          </div>

          {/* Step-by-Step Explanations */}
          {evalDetail && solutions && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
              <h2 className="font-display text-xl font-bold text-slate-900">
                Answer Key &amp; Explanations
              </h2>
              {paper.sections.map((sec, sIdx) => (
                <div key={sIdx} className="space-y-4">
                  <h3 className="font-display text-base font-semibold text-slate-800 pb-2 border-b border-slate-200">
                    {sec.title} — {sec.description}
                  </h3>
                  {sec.questions.map((q, qIdx) => {
                    const qId = String(q.question_id);
                    const res = evalDetail.questionResults[qId];
                    const sol = solutions.solutions[qId];
                    const outcomeLabel =
                      res?.outcome === 'correct'
                        ? 'Correct'
                        : res?.outcome === 'wrong'
                        ? 'Wrong'
                        : res?.outcome === 'excluded_over_cap'
                        ? 'Beyond Attempt Limit'
                        : 'Skipped';
                    const outcomeColor =
                      res?.outcome === 'correct'
                        ? 'text-[#15803D]'
                        : res?.outcome === 'wrong'
                        ? 'text-[#B91C1C]'
                        : 'text-slate-600';

                    return (
                      <div key={qId} className="border border-slate-200 rounded-xl p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900">
                            Q{qIdx + 1} · {q.topic}
                          </span>
                          <span className={`font-semibold tabular-nums ${outcomeColor}`}>
                            {outcomeLabel} ({res?.marksAwarded >= 0 ? `+${res?.marksAwarded}` : res?.marksAwarded})
                          </span>
                        </div>
                        <ContentRenderer block={q.question} className="text-sm text-slate-900" />
                        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs pt-2 border-t border-slate-100">
                          <span className="text-slate-600">
                            Your answer: <strong className="text-slate-900">{res?.studentDisplayAnswer}</strong>
                          </span>
                          <span className="text-slate-600">
                            Correct answer: <strong className="text-[#15803D]">{res?.correctDisplayAnswer}</strong>
                          </span>
                        </div>
                        {sol?.explanation?.content && (
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-sm text-slate-700">
                            <p className="text-xs font-semibold text-slate-500 mb-1">Explanation</p>
                            <ContentRenderer block={sol.explanation} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </main>
      </div>
    );
  }

  // --- VIEW 4: ACTIVE EXAM CONSOLE ---
  const isUrgent = totalRemaining <= 300;
  const currentSecAttempted = countSectionAttempted(sectionIdx, answers);

  return (
    <div className="min-h-screen bg-[#F8F9FB] flex flex-col exam-protected">
      {/* Compact Top Bar (<=15% mobile height cap) */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <InstituteLogo logoUrl={paper.instituteLogoUrl} name={paper.instituteName} size="sm" />
          <div className="min-w-0 hidden sm:block">
            <p className="font-display text-sm font-semibold text-slate-900 truncate">{paper.name}</p>
            <p className="text-[11px] text-slate-500 truncate">
              {attempt.studentName} · {attempt.studentClass}
              {wakeLockActive ? ' · Screen kept awake' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div
            className={`px-3 py-1.5 rounded-lg font-mono tabular-nums text-sm font-semibold flex items-center gap-1.5 ${
              isUrgent ? 'bg-red-50 text-[#B91C1C] border border-red-200' : 'bg-slate-100 text-slate-900'
            }`}
            aria-label="Remaining time"
          >
            <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
            {formatClock(totalRemaining)}
          </div>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open question palette"
            className="lg:hidden px-2.5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1"
          >
            <Grid2x2 className="w-4 h-4" aria-hidden="true" />
            <span className="hidden xs:inline">Questions</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmSubmitOpen(true)}
            disabled={submitting || attempt.isHeld}
            className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Submit
          </button>
        </div>
      </header>

      {/* Section Switcher Bar */}
      <nav
        aria-label="Exam sections"
        className="bg-white border-b border-slate-200 px-3 sm:px-6 overflow-x-auto"
      >
        <div className="flex items-center justify-between gap-4 min-w-max">
          <div className="flex items-center gap-1 py-1.5">
            {paper.sections.map((sec, idx) => {
              const active = idx === sectionIdx;
              const secAttempted = countSectionAttempted(idx, answers);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setSectionIdx(idx);
                    setQuestionIdx(0);
                  }}
                  className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap flex items-center gap-2 ${
                    active
                      ? 'bg-[#1E3A5F] text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{sec.title}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? 'text-slate-200' : 'text-slate-500'
                    }`}
                  >
                    {sec.max_attemptable_questions
                      ? `${secAttempted}/${sec.max_attemptable_questions}`
                      : `${secAttempted}/${sec.questions.length}`}
                  </span>
                </button>
              );
            })}
          </div>

          {sectionTimerRemaining !== null && (
            <div className="text-xs font-mono tabular-nums text-slate-600 pr-2 whitespace-nowrap">
              Section time: {formatClock(sectionTimerRemaining)}
            </div>
          )}
        </div>
      </nav>

      {/* Main Split Workspace */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto flex">
        {/* Question Canvas */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 flex flex-col justify-between min-w-0">
          {currentQuestion && currentSection ? (
            <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 flex-1 flex flex-col">
              {/* Question Header with Top-Right Marking Scheme */}
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 mb-6 border-b border-slate-200">
                <div>
                  <p className="font-display text-lg font-bold text-slate-900">
                    Question {questionIdx + 1}{' '}
                    <span className="font-normal text-slate-400 text-sm">
                      of {currentSection.questions.length}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 capitalize">
                    {currentQuestion.topic} · {currentQuestion.difficulty} ·{' '}
                    {currentQuestion.type === 'mcq' ? 'Multiple Choice' : 'Integer Answer'}
                    {currentSection.max_attemptable_questions
                      ? ` · Attempt limit: ${currentSecAttempted}/${currentSection.max_attemptable_questions}`
                      : ''}
                  </p>
                </div>

                {/* Marking Indicator (Top-Right Corner) */}
                <div
                  aria-label="Marking scheme"
                  className="text-right tabular-nums text-xs sm:text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 shrink-0"
                >
                  <span className="text-[#15803D] font-semibold">
                    +{currentQuestion.correct_answer_marks}
                  </span>
                  <span className="text-slate-400 mx-1.5">/</span>
                  <span className="text-[#B91C1C] font-semibold">
                    {currentQuestion.wrong_answer_marks > 0
                      ? `+${currentQuestion.wrong_answer_marks}`
                      : currentQuestion.wrong_answer_marks}
                  </span>
                  <span className="text-slate-400 mx-1.5">/</span>
                  <span className="text-slate-600 font-medium">{currentQuestion.skip_marks}</span>
                  <p className="font-sans text-[10px] text-slate-500 mt-0.5">
                    Correct / Wrong / Skip
                  </p>
                </div>
              </div>

              {/* Question Body */}
              <div className="mb-7 text-base sm:text-[17px] text-slate-900 leading-relaxed">
                <ContentRenderer block={currentQuestion.question} />
              </div>

              {/* Response Inputs */}
              {currentQuestion.type === 'mcq' && currentQuestion.options ? (
                <div className="space-y-3 mb-8" role="radiogroup" aria-label="Answer options">
                  {currentQuestion.options.map((opt, idx) => {
                    const selected = draftOptionId === opt.option_id;
                    const optionLetter = String.fromCharCode(65 + idx);
                    return (
                      <button
                        key={opt.option_id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setDraftOptionId(opt.option_id)}
                        className={`w-full text-left p-4 rounded-xl border transition-colors flex items-start gap-3.5 min-h-[52px] ${
                          selected
                            ? 'border-[#1E3A5F] bg-[#F2F6FA] ring-1 ring-[#1E3A5F]'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-md text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 ${
                            selected
                              ? 'bg-[#1E3A5F] text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {optionLetter}
                        </span>
                        <div className="flex-1 min-w-0 text-sm sm:text-base text-slate-900">
                          <ContentRenderer block={opt} imageMaxHeight="max-h-[220px]" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="max-w-sm mb-8">
                  <label
                    htmlFor="integer-answer-input"
                    className="block text-sm font-medium text-slate-800 mb-2"
                  >
                    Enter exact integer answer
                  </label>
                  <input
                    id="integer-answer-input"
                    type="text"
                    inputMode="numeric"
                    value={draftInt}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '' || /^-?\d*$/.test(val)) {
                        setDraftInt(val);
                      }
                    }}
                    placeholder="e.g., 42"
                    autoComplete="off"
                    className="w-full px-4 py-3 text-lg font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15 outline-none"
                  />
                </div>
              )}

              {/* Action Controls Bar (All 5 required buttons + Previous/Clear) */}
              <div className="mt-auto pt-5 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => applyQuestionAction('save_next')}
                    className="px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors whitespace-nowrap"
                  >
                    Save &amp; Next
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuestionAction('save')}
                    className="px-4 py-2.5 text-sm font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuestionAction('save_mark')}
                    className="px-4 py-2.5 text-sm font-medium text-[#4338CA] bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Save &amp; Mark for Review
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuestionAction('mark_review')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Bookmark className="w-4 h-4" aria-hidden="true" />
                    Mark for Review
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuestionAction('skip')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <SkipForward className="w-4 h-4" aria-hidden="true" />
                    Skip
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={goToPrevious}
                      disabled={sectionIdx === 0 && questionIdx === 0}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-40 rounded-lg hover:bg-slate-100"
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={goToNext}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                    >
                      Next
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => applyQuestionAction('clear')}
                    className="text-xs font-medium text-slate-500 hover:text-[#B91C1C] transition-colors"
                  >
                    Clear Response
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </main>

        {/* Desktop Question Palette Sidebar */}
        <aside className="hidden lg:flex w-80 shrink-0 border-l border-slate-200 bg-white flex-col p-5">
          <h2 className="font-display text-sm font-semibold text-slate-900 mb-3">
            {currentSection?.title} Palette
          </h2>
          <div className="grid grid-cols-5 gap-2 mb-6">
            {currentSection?.questions.map((q, idx) => {
              const st = answers[String(q.question_id)]?.status || 'not_visited';
              const style = PALETTE_STYLE[st];
              const isCurrent = idx === questionIdx;
              return (
                <button
                  key={q.question_id}
                  type="button"
                  onClick={() => setQuestionIdx(idx)}
                  aria-label={`Question ${idx + 1}, ${style.label}`}
                  className={`h-10 rounded-lg border text-xs font-semibold tabular-nums flex flex-col items-center justify-center leading-none transition-colors ${style.bg} ${style.text} ${
                    isCurrent ? 'ring-2 ring-[#1E3A5F] ring-offset-1' : ''
                  }`}
                >
                  <span>{idx + 1}</span>
                </button>
              );
            })}
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-2.5 text-xs">
            <p className="font-semibold text-slate-700 mb-1">Legend (All Sections)</p>
            {(Object.keys(PALETTE_STYLE) as AnswerPaletteStatus[]).map((key) => {
              const meta = PALETTE_STYLE[key];
              return (
                <div key={key} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-6 h-5 rounded border text-[10px] font-semibold flex items-center justify-center ${meta.bg} ${meta.text}`}
                    >
                      {meta.code}
                    </span>
                    <span className="text-slate-700">{meta.label}</span>
                  </div>
                  <span className="font-mono tabular-nums text-slate-900 font-semibold">
                    {paletteStats[key]}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-auto pt-6 border-t border-slate-200">
            <div className="flex items-center gap-2 text-xs text-slate-600 mb-3">
              <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" aria-hidden="true" />
              <span>Proctoring active · Violations: {attempt.violationCount}</span>
            </div>
            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(true)}
              className="w-full py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors"
            >
              Finish &amp; Submit Test
            </button>
          </div>
        </aside>
      </div>

      {/* Mobile Palette Drawer */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-slate-900/50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Question palette"
        >
          <div className="w-80 max-w-full bg-white h-full p-5 flex flex-col">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-200">
              <h2 className="font-display font-semibold text-slate-900">
                {currentSection?.title} Palette
              </h2>
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                aria-label="Close question palette"
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-5 gap-2 mb-6">
              {currentSection?.questions.map((q, idx) => {
                const st = answers[String(q.question_id)]?.status || 'not_visited';
                const style = PALETTE_STYLE[st];
                return (
                  <button
                    key={q.question_id}
                    type="button"
                    onClick={() => {
                      setQuestionIdx(idx);
                      setPaletteOpen(false);
                    }}
                    className={`h-11 rounded-lg border text-xs font-semibold tabular-nums ${style.bg} ${style.text} ${
                      idx === questionIdx ? 'ring-2 ring-[#1E3A5F]' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
            <div className="space-y-2 text-xs">
              {(Object.keys(PALETTE_STYLE) as AnswerPaletteStatus[]).map((key) => (
                <div key={key} className="flex items-center justify-between">
                  <span className="text-slate-600">{PALETTE_STYLE[key].label}</span>
                  <span className="font-mono font-semibold tabular-nums">{paletteStats[key]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmSubmitOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-dialog-title"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 id="submit-dialog-title" className="font-display text-xl font-bold text-slate-900 mb-2">
              Submit Examination?
            </h2>
            <p className="text-sm text-slate-600 mb-5">
              Once submitted, you cannot change your answers. Your scorecard will be generated instantly.
            </p>
            <div className="grid grid-cols-3 gap-3 py-4 border-y border-slate-200 text-center tabular-nums mb-6">
              <div>
                <p className="text-xs text-slate-500">Answered</p>
                <p className="text-xl font-semibold text-[#15803D]">
                  {paletteStats.answered + paletteStats.answered_and_marked}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Marked</p>
                <p className="text-xl font-semibold text-[#4338CA]">
                  {paletteStats.marked_for_review + paletteStats.answered_and_marked}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Unanswered</p>
                <p className="text-xl font-semibold text-slate-700">
                  {paletteStats.not_visited + paletteStats.not_answered}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Continue Test
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => finalizeSubmission('manual')}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg"
              >
                {submitting ? 'Submitting…' : 'Confirm Submit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ANTI-CHEAT AUTOMATIC HOLD OVERLAY (Cannot be bypassed by student) */}
      {attempt.isHeld && (
        <div
          className="fixed inset-0 z-[100] bg-[#10243C]/95 backdrop-blur-sm flex items-center justify-center p-5"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="hold-title"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-8 text-center shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-xl bg-red-50 text-[#B91C1C] flex items-center justify-center mb-4">
              <Lock className="w-7 h-7" aria-hidden="true" />
            </div>
            <p className="text-xs font-semibold text-[#B91C1C] mb-1">Exam Automatically Placed On Hold</p>
            <h2 id="hold-title" className="font-display text-2xl font-bold text-slate-900 mb-3">
              Waiting for Admin Approval
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed mb-5">
              {attempt.holdReason || 'Screen focus was lost during the examination.'}
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-5 space-y-2 tabular-nums">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Time remaining (continues running)</span>
                <span className="font-mono font-semibold text-slate-900 text-sm">
                  {formatClock(totalRemaining)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Recorded violations</span>
                <span className="font-mono font-semibold text-[#B91C1C]">
                  {attempt.violationCount}
                </span>
              </div>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              This screen will unlock automatically as soon as your administrator grants{' '}
              <strong>OK</strong> status. If the timer expires before approval, your saved responses
              will be submitted automatically.
            </p>
          </div>
        </div>
      )}

      {/* Brief floating status toast */}
      {toastMsg && !attempt.isHeld && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
