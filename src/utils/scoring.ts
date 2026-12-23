import { escapeCsvCell } from './sanitize';
import type {
  AttemptRecord,
  QuestionAnswerState,
  QuestionSolution,
  SectionScoreSummary,
  StudentQuestion,
  StudentSection,
  TestScheduleRecord,
} from './examSchema';

export type TestWindowState = 'upcoming' | 'ongoing' | 'ended';

export function getTestWindowState(
  startTimestampSec: number,
  endTimestampSec: number,
  nowSec: number = Math.floor(Date.now() / 1000)
): TestWindowState {
  if (nowSec < startTimestampSec) return 'upcoming';
  if (nowSec >= endTimestampSec) return 'ended';
  return 'ongoing';
}

export function pickFeaturedTest(
  schedules: TestScheduleRecord[],
  nowSec: number = Math.floor(Date.now() / 1000)
): { test: TestScheduleRecord; state: TestWindowState } | null {
  const published = schedules.filter((t) => t.status === 'published');
  const ongoing = published
    .filter((t) => getTestWindowState(t.test_starting_timestamp, t.test_ending_timestamp, nowSec) === 'ongoing')
    .sort((a, b) => a.test_ending_timestamp - b.test_ending_timestamp);

  if (ongoing.length > 0) {
    return { test: ongoing[0], state: 'ongoing' };
  }

  const upcoming = published
    .filter((t) => getTestWindowState(t.test_starting_timestamp, t.test_ending_timestamp, nowSec) === 'upcoming')
    .sort((a, b) => a.test_starting_timestamp - b.test_starting_timestamp);

  if (upcoming.length > 0) {
    return { test: upcoming[0], state: 'upcoming' };
  }

  return null;
}

export function hasSavedResponse(question: StudentQuestion, state?: QuestionAnswerState): boolean {
  if (!state) return false;
  if (state.status !== 'answered' && state.status !== 'answered_and_marked') {
    return false;
  }
  if (question.type === 'mcq') {
    return state.selectedOptionId !== null && state.selectedOptionId !== undefined;
  }
  return state.integerValue !== undefined && state.integerValue.trim() !== '';
}

export interface EvaluatedQuestionResult {
  questionId: string;
  sectionIndex: number;
  outcome: 'correct' | 'wrong' | 'skipped' | 'excluded_over_cap';
  marksAwarded: number;
  studentDisplayAnswer: string;
  correctDisplayAnswer: string;
}

export interface EvaluationResult {
  score: number;
  totalMarks: number;
  percentage: number;
  accuracy: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  sectionScores: SectionScoreSummary[];
  questionResults: Record<string, EvaluatedQuestionResult>;
}

export function evaluateAttempt(
  sections: StudentSection[],
  solutions: Record<string, QuestionSolution>,
  answers: Record<string, QuestionAnswerState>
): EvaluationResult {
  let totalScore = 0;
  let totalMaxMarks = 0;
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalSkipped = 0;

  const sectionScores: SectionScoreSummary[] = [];
  const questionResults: Record<string, EvaluatedQuestionResult> = {};

  sections.forEach((section, sIdx) => {
    const maxCap = section.max_attemptable_questions;
    const effectiveMaxCount =
      maxCap !== null && maxCap > 0 ? Math.min(maxCap, section.questions.length) : section.questions.length;

    const sortedMaxMarks = section.questions
      .map((q) => Number(solutions[String(q.question_id)]?.correct_answer_marks ?? q.correct_answer_marks) || 0)
      .sort((a, b) => b - a);
    const sectionMaxMarks = sortedMaxMarks.slice(0, effectiveMaxCount).reduce((sum, n) => sum + n, 0);
    totalMaxMarks += sectionMaxMarks;

    // Identify answered questions in attempt order (fallback to question order)
    const answeredEntries = section.questions
      .map((q, idx) => ({ q, idx, ans: answers[String(q.question_id)] }))
      .filter(({ q, ans }) => hasSavedResponse(q, ans));

    answeredEntries.sort((a, b) => {
      const oa = a.ans?.answeredOrder ?? a.idx;
      const ob = b.ans?.answeredOrder ?? b.idx;
      return oa - ob;
    });

    const countableIds = new Set<string>(
      answeredEntries.slice(0, effectiveMaxCount).map(({ q }) => String(q.question_id))
    );

    let secCorrect = 0;
    let secWrong = 0;
    let secSkipped = 0;
    let secScore = 0;
    let secAttempted = 0;

    section.questions.forEach((q) => {
      const qId = String(q.question_id);
      const sol = solutions[qId];
      const ans = answers[qId];

      const correctMarks = Number(sol?.correct_answer_marks ?? q.correct_answer_marks) || 0;
      const wrongMarks = Number(sol?.wrong_answer_marks ?? q.wrong_answer_marks) || 0;
      const skipMarks = Number(sol?.skip_marks ?? q.skip_marks) || 0;

      const isAnswered = hasSavedResponse(q, ans);

      let correctDisplay = '—';
      if (sol) {
        if (sol.type === 'mcq') {
          correctDisplay = `Option ${sol.correct_option_id ?? '—'}`;
        } else {
          correctDisplay = String(sol.correct_integer_answer ?? '—');
        }
      }

      let studentDisplay = 'Not Answered';
      if (isAnswered && ans) {
        if (q.type === 'mcq') {
          studentDisplay = `Option ${ans.selectedOptionId}`;
        } else {
          studentDisplay = ans.integerValue.trim();
        }
      }

      if (!isAnswered) {
        secSkipped += 1;
        secScore += skipMarks;
        questionResults[qId] = {
          questionId: qId,
          sectionIndex: sIdx,
          outcome: 'skipped',
          marksAwarded: skipMarks,
          studentDisplayAnswer: 'Skipped',
          correctDisplayAnswer: correctDisplay,
        };
        return;
      }

      if (!countableIds.has(qId)) {
        questionResults[qId] = {
          questionId: qId,
          sectionIndex: sIdx,
          outcome: 'excluded_over_cap',
          marksAwarded: 0,
          studentDisplayAnswer: studentDisplay,
          correctDisplayAnswer: correctDisplay,
        };
        return;
      }

      secAttempted += 1;
      let isCorrect = false;
      if (sol) {
        if (q.type === 'mcq') {
          isCorrect = Number(ans.selectedOptionId) === Number(sol.correct_option_id);
        } else {
          const parsedInt = Number(ans.integerValue.trim());
          isCorrect = Number.isInteger(parsedInt) && parsedInt === Number(sol.correct_integer_answer);
        }
      }

      if (isCorrect) {
        secCorrect += 1;
        secScore += correctMarks;
        questionResults[qId] = {
          questionId: qId,
          sectionIndex: sIdx,
          outcome: 'correct',
          marksAwarded: correctMarks,
          studentDisplayAnswer: studentDisplay,
          correctDisplayAnswer: correctDisplay,
        };
      } else {
        secWrong += 1;
        secScore += wrongMarks;
        questionResults[qId] = {
          questionId: qId,
          sectionIndex: sIdx,
          outcome: 'wrong',
          marksAwarded: wrongMarks,
          studentDisplayAnswer: studentDisplay,
          correctDisplayAnswer: correctDisplay,
        };
      }
    });

    totalScore += secScore;
    totalCorrect += secCorrect;
    totalWrong += secWrong;
    totalSkipped += secSkipped;

    sectionScores.push({
      sectionIndex: sIdx,
      title: section.title,
      description: section.description,
      totalQuestions: section.questions.length,
      maxAttemptable: maxCap,
      attempted: secAttempted,
      correct: secCorrect,
      wrong: secWrong,
      skipped: secSkipped,
      score: Math.round(secScore * 100) / 100,
      maxMarks: Math.round(sectionMaxMarks * 100) / 100,
    });
  });

  const roundedScore = Math.round(totalScore * 100) / 100;
  const roundedMax = Math.round(totalMaxMarks * 100) / 100;
  const percentage = roundedMax > 0 ? Math.round((roundedScore / roundedMax) * 1000) / 10 : 0;
  const attemptedTotal = totalCorrect + totalWrong;
  const accuracy = attemptedTotal > 0 ? Math.round((totalCorrect / attemptedTotal) * 1000) / 10 : 0;

  return {
    score: roundedScore,
    totalMarks: roundedMax,
    percentage,
    accuracy,
    correctCount: totalCorrect,
    wrongCount: totalWrong,
    skippedCount: totalSkipped,
    sectionScores,
    questionResults,
  };
}

export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatDateTime(unixSeconds: number): string {
  if (!unixSeconds || unixSeconds <= 0) return '—';
  const d = new Date(unixSeconds * 1000);
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function unixToDatetimeLocal(unixSeconds: number): string {
  if (!unixSeconds) return '';
  const d = new Date(unixSeconds * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function datetimeLocalToUnix(value: string): number {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

export function buildResultSheetCsv(
  meta: {
    instituteName: string;
    testName: string;
    startTimestamp: number;
    endTimestamp: number;
    durationMinutes: number;
    totalQuestions: number;
    totalMarks: number;
    securityKey: string;
  },
  attempts: AttemptRecord[]
): string {
  const lines: string[] = [];

  // Test Details Header Block
  lines.push(['Institute', meta.instituteName].map(escapeCsvCell).join(','));
  lines.push(['Test Title', meta.testName].map(escapeCsvCell).join(','));
  lines.push(['Security Key', meta.securityKey].map(escapeCsvCell).join(','));
  lines.push(['Window Start', formatDateTime(meta.startTimestamp)].map(escapeCsvCell).join(','));
  lines.push(['Window End', formatDateTime(meta.endTimestamp)].map(escapeCsvCell).join(','));
  lines.push(['Duration (minutes)', meta.durationMinutes].map(escapeCsvCell).join(','));
  lines.push(['Total Questions', meta.totalQuestions].map(escapeCsvCell).join(','));
  lines.push(['Total Marks', meta.totalMarks].map(escapeCsvCell).join(','));
  lines.push(['Total Participants', attempts.length].map(escapeCsvCell).join(','));
  lines.push('');

  const headers = [
    'Rank',
    'Student Name',
    'Class',
    'Student ID',
    'Status',
    'Score',
    'Total Marks',
    'Percentage (%)',
    'Accuracy (%)',
    'Correct',
    'Wrong',
    'Skipped',
    'Violations',
    'Resumes',
    'Started At',
    'Submitted At',
    'Submission Reason',
  ];
  lines.push(headers.map(escapeCsvCell).join(','));

  const sorted = [...attempts].sort((a, b) => {
    if (a.status === 'submitted' && b.status !== 'submitted') return -1;
    if (b.status === 'submitted' && a.status !== 'submitted') return 1;
    return b.score - a.score;
  });

  sorted.forEach((att, idx) => {
    const rank = att.status === 'submitted' ? idx + 1 : '—';
    const row = [
      rank,
      att.studentName,
      att.studentClass,
      att.studentId || '—',
      att.isHeld ? 'On Hold' : att.status,
      att.status === 'submitted' ? att.score : '—',
      att.totalMarks || meta.totalMarks,
      att.status === 'submitted' ? att.percentage : '—',
      att.status === 'submitted' ? att.accuracy : '—',
      att.status === 'submitted' ? att.correctCount : '—',
      att.status === 'submitted' ? att.wrongCount : '—',
      att.status === 'submitted' ? att.skippedCount : '—',
      att.violationCount,
      att.resumeCount,
      formatDateTime(att.startedAt),
      formatDateTime(att.submittedAt),
      att.submissionReason || '—',
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  });

  return lines.join('\r\n');
}
