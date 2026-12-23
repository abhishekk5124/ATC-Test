import { isSafeHttpUrl } from './sanitize';

export type ContentType = 'html' | 'img_src' | 'text' | 'jmath' | 'latex' | 'math';
export type QuestionType = 'mcq' | 'int';
export type DifficultyLevel = 'easy' | 'medium' | 'hard';
export type TestPublishStatus = 'draft' | 'published' | 'ended';
export type AttemptStatus = 'waiting' | 'instructions' | 'in_progress' | 'submitted';

export interface ContentBlock {
  content_type: ContentType;
  content: string;
}

export interface QuestionOption {
  option_id: number;
  content_type: ContentType;
  content: string;
}

export interface ExamQuestion {
  question_id: string | number;
  type: QuestionType;
  difficulty: DifficultyLevel;
  topic: string;
  question: ContentBlock;
  options?: QuestionOption[];
  correct_option_id?: number;
  correct_integer_answer?: number;
  correct_answer_marks: number;
  wrong_answer_marks: number;
  skip_marks: number;
  explanation: ContentBlock;
}

/** Question shape exposed to students during an active exam (no answer key or explanation) */
export interface StudentQuestion {
  question_id: string | number;
  type: QuestionType;
  difficulty: DifficultyLevel;
  topic: string;
  question: ContentBlock;
  options?: QuestionOption[];
  correct_answer_marks: number;
  wrong_answer_marks: number;
  skip_marks: number;
}

export interface ExamSection {
  title: string;
  description: string;
  section_duration_minutes: number | null;
  max_attemptable_questions: number | null;
  questions: ExamQuestion[];
}

export interface StudentSection {
  title: string;
  description: string;
  section_duration_minutes: number | null;
  max_attemptable_questions: number | null;
  questions: StudentQuestion[];
}

export interface RawTestPayload {
  name: string;
  description: string;
  instructions: string;
  test_starting_timestamp: number;
  test_ending_timestamp: number;
  duration_minutes: number;
  sections: ExamSection[];
}

export interface QuestionSolution {
  type: QuestionType;
  correct_option_id?: number;
  correct_integer_answer?: number;
  correct_answer_marks: number;
  wrong_answer_marks: number;
  skip_marks: number;
  explanation: ContentBlock;
}

export interface InstituteProfile {
  ownerUid: string;
  name: string;
  logoUrl: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExamTestRecord extends RawTestPayload {
  id: string;
  adminUid: string;
  instituteName: string;
  instituteLogoUrl: string;
  securityKey: string;
  status: TestPublishStatus;
  totalQuestions: number;
  totalMarks: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TestScheduleRecord {
  testId: string;
  adminUid: string;
  instituteName: string;
  instituteLogoUrl: string;
  name: string;
  description: string;
  test_starting_timestamp: number;
  test_ending_timestamp: number;
  duration_minutes: number;
  status: 'published' | 'ended';
  totalQuestions: number;
  totalMarks: number;
  updatedAt?: unknown;
}

export interface ExamPaperRecord {
  testId: string;
  adminUid: string;
  instituteName: string;
  instituteLogoUrl: string;
  name: string;
  description: string;
  instructions: string;
  test_starting_timestamp: number;
  test_ending_timestamp: number;
  duration_minutes: number;
  status: 'published' | 'ended';
  totalQuestions: number;
  totalMarks: number;
  sections: StudentSection[];
  updatedAt?: unknown;
}

export interface ExamSolutionRecord {
  testId: string;
  adminUid: string;
  solutions: Record<string, QuestionSolution>;
  updatedAt?: unknown;
}

export type AnswerPaletteStatus =
  | 'not_visited'
  | 'not_answered'
  | 'answered'
  | 'marked_for_review'
  | 'answered_and_marked';

export interface QuestionAnswerState {
  status: AnswerPaletteStatus;
  selectedOptionId: number | null;
  integerValue: string;
  answeredOrder?: number;
  updatedAt: number;
}

export interface SectionScoreSummary {
  sectionIndex: number;
  title: string;
  description: string;
  totalQuestions: number;
  maxAttemptable: number | null;
  attempted: number;
  correct: number;
  wrong: number;
  skipped: number;
  score: number;
  maxMarks: number;
}

export interface AttemptRecord {
  attemptId: string;
  testId: string;
  securityKey: string;
  adminUid: string;
  testName: string;
  studentName: string;
  studentClass: string;
  studentId: string;
  status: AttemptStatus;
  isHeld: boolean;
  holdReason: string;
  violationCount: number;
  resumeCount: number;
  lastViolationAt: number;
  startedAt: number;
  endsAt: number;
  submittedAt: number;
  submissionReason: string;
  answers: Record<string, QuestionAnswerState>;
  sectionElapsedSeconds: Record<string, number>;
  score: number;
  totalMarks: number;
  percentage: number;
  accuracy: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  sectionScores: SectionScoreSummary[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MarkingSchemeSection {
  title: string;
  description: string;
  questionCount: number;
  mcqCount: number;
  intCount: number;
  maxAttemptable: number | null;
  effectiveQuestions: number;
  sectionDurationMinutes: number | null;
  maxMarks: number;
  markingPatterns: string[];
}

export interface MarkingSchemeSummary {
  totalSections: number;
  totalQuestions: number;
  totalEffectiveQuestions: number;
  totalMarks: number;
  totalMcq: number;
  totalInt: number;
  sections: MarkingSchemeSection[];
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  data?: RawTestPayload;
  summary?: MarkingSchemeSummary;
}

const VALID_CONTENT_TYPES: ContentType[] = ['html', 'img_src', 'text', 'jmath', 'latex', 'math'];
const VALID_QUESTION_TYPES: QuestionType[] = ['mcq', 'int'];
const VALID_DIFFICULTIES: DifficultyLevel[] = ['easy', 'medium', 'hard'];

export function isValidContentBlock(
  block: unknown,
  path: string,
  errors: string[],
  allowEmpty = false
): block is ContentBlock {
  if (!block || typeof block !== 'object') {
    errors.push(`${path} must be an object with "content_type" and "content".`);
    return false;
  }
  const obj = block as Record<string, unknown>;
  if (!VALID_CONTENT_TYPES.includes(obj.content_type as ContentType)) {
    errors.push(`${path}.content_type must be one of "html", "img_src", "text", "jmath", "latex", or "math".`);
    return false;
  }
  if (typeof obj.content !== 'string') {
    errors.push(`${path}.content must be a string.`);
    return false;
  }
  const trimmed = obj.content.trim();
  if (!allowEmpty && !trimmed) {
    errors.push(`${path}.content cannot be empty.`);
    return false;
  }
  if (obj.content_type === 'img_src' && trimmed && !isSafeHttpUrl(trimmed)) {
    errors.push(`${path}.content must be a valid http:// or https:// image URL.`);
    return false;
  }
  return true;
}

export function validateAndNormalizeTestJson(input: string | unknown): ValidationResult {
  const errors: string[] = [];
  let parsed: unknown = input;

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) {
      return { ok: false, errors: ['Please paste test JSON before validating.'] };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      return {
        ok: false,
        errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`],
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, errors: ['Root JSON payload must be an object.'] };
  }

  const root = parsed as Record<string, unknown>;

  if (typeof root.name !== 'string' || root.name.trim().length < 2) {
    errors.push('"name" must be a non-empty string (at least 2 characters).');
  }
  if (typeof root.description !== 'string') {
    errors.push('"description" must be a string.');
  }
  if (typeof root.instructions !== 'string') {
    errors.push('"instructions" must be a string.');
  }

  const startTs = Number(root.test_starting_timestamp);
  const endTs = Number(root.test_ending_timestamp);
  if (!Number.isInteger(startTs) || startTs <= 0) {
    errors.push('"test_starting_timestamp" must be a valid Unix timestamp integer (in seconds).');
  }
  if (!Number.isInteger(endTs) || endTs <= 0) {
    errors.push('"test_ending_timestamp" must be a valid Unix timestamp integer (in seconds).');
  } else if (Number.isInteger(startTs) && endTs <= startTs) {
    errors.push('"test_ending_timestamp" must be strictly after "test_starting_timestamp".');
  }

  const duration = Number(root.duration_minutes);
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
    errors.push('"duration_minutes" must be an integer between 1 and 1440.');
  }

  if (!Array.isArray(root.sections) || root.sections.length === 0) {
    errors.push('"sections" must be a non-empty array.');
    return { ok: false, errors };
  }

  const seenQuestionIds = new Set<string>();
  const normalizedSections: ExamSection[] = [];

  root.sections.forEach((secRaw, sIdx) => {
    const sPath = `sections[${sIdx}]`;
    if (!secRaw || typeof secRaw !== 'object') {
      errors.push(`${sPath} must be an object.`);
      return;
    }
    const sec = secRaw as Record<string, unknown>;
    if (typeof sec.title !== 'string' || !sec.title.trim()) {
      errors.push(`${sPath}.title must be a non-empty string.`);
    }
    if (typeof sec.description !== 'string') {
      errors.push(`${sPath}.description must be a string.`);
    }

    let secDuration: number | null = null;
    if (sec.section_duration_minutes !== null && sec.section_duration_minutes !== undefined) {
      const n = Number(sec.section_duration_minutes);
      if (!Number.isInteger(n) || n < 1 || n > 1440) {
        errors.push(`${sPath}.section_duration_minutes must be null or a positive integer.`);
      } else {
        secDuration = n;
      }
    }

    let maxAttemptable: number | null = null;
    if (sec.max_attemptable_questions !== null && sec.max_attemptable_questions !== undefined) {
      const n = Number(sec.max_attemptable_questions);
      if (!Number.isInteger(n) || n < 1) {
        errors.push(`${sPath}.max_attemptable_questions must be null or a positive integer.`);
      } else {
        maxAttemptable = n;
      }
    }

    if (!Array.isArray(sec.questions) || sec.questions.length === 0) {
      errors.push(`${sPath}.questions must be a non-empty array.`);
      return;
    }

    const normalizedQuestions: ExamQuestion[] = [];

    sec.questions.forEach((qRaw, qIdx) => {
      const qPath = `${sPath}.questions[${qIdx}]`;
      if (!qRaw || typeof qRaw !== 'object') {
        errors.push(`${qPath} must be an object.`);
        return;
      }
      const q = qRaw as Record<string, unknown>;

      const qIdValid =
        (typeof q.question_id === 'string' && q.question_id.trim().length > 0) ||
        (typeof q.question_id === 'number' && Number.isFinite(q.question_id));
      if (!qIdValid) {
        errors.push(`${qPath}.question_id must be a non-empty string or integer.`);
      } else {
        const key = String(q.question_id);
        if (seenQuestionIds.has(key)) {
          errors.push(`${qPath}.question_id "${key}" is duplicated. Each question_id must be unique.`);
        }
        seenQuestionIds.add(key);
      }

      if (!VALID_QUESTION_TYPES.includes(q.type as QuestionType)) {
        errors.push(`${qPath}.type must be "mcq" or "int".`);
      }

      if (!VALID_DIFFICULTIES.includes(q.difficulty as DifficultyLevel)) {
        errors.push(`${qPath}.difficulty must be "easy", "medium", or "hard".`);
      }

      if (typeof q.topic !== 'string') {
        errors.push(`${qPath}.topic must be a string.`);
      }

      isValidContentBlock(q.question, `${qPath}.question`, errors);

      let options: QuestionOption[] | undefined;
      let correctOptionId: number | undefined;
      let correctIntAnswer: number | undefined;

      if (q.type === 'mcq') {
        if (!Array.isArray(q.options) || q.options.length < 2) {
          errors.push(`${qPath}.options must contain at least 2 options for MCQ questions.`);
        } else {
          const seenOptIds = new Set<number>();
          options = [];
          q.options.forEach((optRaw, oIdx) => {
            const oPath = `${qPath}.options[${oIdx}]`;
            if (!optRaw || typeof optRaw !== 'object') {
              errors.push(`${oPath} must be an object.`);
              return;
            }
            const opt = optRaw as Record<string, unknown>;
            const optId = Number(opt.option_id);
            if (!Number.isInteger(optId)) {
              errors.push(`${oPath}.option_id must be an integer.`);
            } else if (seenOptIds.has(optId)) {
              errors.push(`${oPath}.option_id ${optId} is duplicated.`);
            } else {
              seenOptIds.add(optId);
            }
            isValidContentBlock(opt, oPath, errors);
            options!.push({
              option_id: optId,
              content_type: opt.content_type as ContentType,
              content: typeof opt.content === 'string' ? opt.content : '',
            });
          });

          const cOpt = Number(q.correct_option_id);
          if (!Number.isInteger(cOpt) || !seenOptIds.has(cOpt)) {
            errors.push(`${qPath}.correct_option_id must match one of the option_id values.`);
          } else {
            correctOptionId = cOpt;
          }
        }
      } else if (q.type === 'int') {
        const cInt = Number(q.correct_integer_answer);
        if (!Number.isInteger(cInt)) {
          errors.push(`${qPath}.correct_integer_answer must be an exact integer for "int" questions.`);
        } else {
          correctIntAnswer = cInt;
        }
      }

      const correctMarks = Number(q.correct_answer_marks);
      const wrongMarks = Number(q.wrong_answer_marks);
      const skipMarks = Number(q.skip_marks);
      if (!Number.isFinite(correctMarks)) {
        errors.push(`${qPath}.correct_answer_marks must be a number.`);
      }
      if (!Number.isFinite(wrongMarks)) {
        errors.push(`${qPath}.wrong_answer_marks must be a number.`);
      }
      if (!Number.isFinite(skipMarks)) {
        errors.push(`${qPath}.skip_marks must be a number.`);
      }

      const explanationBlock: ContentBlock =
        q.explanation && typeof q.explanation === 'object'
          ? (q.explanation as ContentBlock)
          : { content_type: 'text', content: '' };
      if (q.explanation !== undefined && q.explanation !== null) {
        isValidContentBlock(q.explanation, `${qPath}.explanation`, errors, true);
      }

      const normalizedQuestion: ExamQuestion = {
        question_id: q.question_id as string | number,
        type: q.type as QuestionType,
        difficulty: q.difficulty as DifficultyLevel,
        topic: typeof q.topic === 'string' ? q.topic.trim() : '',
        question: {
          content_type: (q.question as ContentBlock)?.content_type || 'text',
          content: (q.question as ContentBlock)?.content || '',
        },
        correct_answer_marks: correctMarks,
        wrong_answer_marks: wrongMarks,
        skip_marks: skipMarks,
        explanation: {
          content_type: explanationBlock.content_type || 'text',
          content: explanationBlock.content || '',
        },
      };

      if (q.type === 'mcq') {
        normalizedQuestion.options = options || [];
        normalizedQuestion.correct_option_id = correctOptionId;
      } else {
        normalizedQuestion.correct_integer_answer = correctIntAnswer;
      }

      normalizedQuestions.push(normalizedQuestion);
    });

    if (maxAttemptable !== null && maxAttemptable > normalizedQuestions.length) {
      maxAttemptable = normalizedQuestions.length;
    }

    normalizedSections.push({
      title: typeof sec.title === 'string' ? sec.title.trim() : `Section ${sIdx + 1}`,
      description: typeof sec.description === 'string' ? sec.description.trim() : '',
      section_duration_minutes: secDuration,
      max_attemptable_questions: maxAttemptable,
      questions: normalizedQuestions,
    });
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const normalizedPayload: RawTestPayload = {
    name: (root.name as string).trim(),
    description: (root.description as string).trim(),
    instructions: (root.instructions as string).trim(),
    test_starting_timestamp: Math.floor(startTs),
    test_ending_timestamp: Math.floor(endTs),
    duration_minutes: Math.floor(duration),
    sections: normalizedSections,
  };

  return {
    ok: true,
    errors: [],
    data: normalizedPayload,
    summary: calculateMarkingSchemeSummary(normalizedSections),
  };
}

export function calculateMarkingSchemeSummary(sections: ExamSection[]): MarkingSchemeSummary {
  let totalQuestions = 0;
  let totalEffectiveQuestions = 0;
  let totalMarks = 0;
  let totalMcq = 0;
  let totalInt = 0;

  const sectionSummaries: MarkingSchemeSection[] = sections.map((section) => {
    const questionCount = section.questions.length;
    const mcqCount = section.questions.filter((q) => q.type === 'mcq').length;
    const intCount = section.questions.filter((q) => q.type === 'int').length;
    const maxAttemptable = section.max_attemptable_questions;
    const effectiveQuestions =
      maxAttemptable !== null && maxAttemptable > 0
        ? Math.min(maxAttemptable, questionCount)
        : questionCount;

    // Max marks respecting optional attempt cap (sum highest-value effectiveQuestions)
    const sortedMarks = section.questions
      .map((q) => Number(q.correct_answer_marks) || 0)
      .sort((a, b) => b - a);
    const maxMarks = sortedMarks.slice(0, effectiveQuestions).reduce((acc, m) => acc + m, 0);

    const patternsSet = new Set<string>();
    for (const q of section.questions) {
      const c = q.correct_answer_marks >= 0 ? `+${q.correct_answer_marks}` : `${q.correct_answer_marks}`;
      const w = q.wrong_answer_marks > 0 ? `+${q.wrong_answer_marks}` : `${q.wrong_answer_marks}`;
      const s = q.skip_marks > 0 ? `+${q.skip_marks}` : `${q.skip_marks}`;
      patternsSet.add(`${c} / ${w} / ${s}`);
    }

    totalQuestions += questionCount;
    totalEffectiveQuestions += effectiveQuestions;
    totalMarks += maxMarks;
    totalMcq += mcqCount;
    totalInt += intCount;

    return {
      title: section.title,
      description: section.description,
      questionCount,
      mcqCount,
      intCount,
      maxAttemptable,
      effectiveQuestions,
      sectionDurationMinutes: section.section_duration_minutes,
      maxMarks,
      markingPatterns: Array.from(patternsSet),
    };
  });

  return {
    totalSections: sections.length,
    totalQuestions,
    totalEffectiveQuestions,
    totalMarks,
    totalMcq,
    totalInt,
    sections: sectionSummaries,
  };
}

/**
 * Splits an authoritative exam into:
 * - publicSchedule (no security key, no questions, no answers)
 * - examPaper (key-gated questions without answers/explanations)
 * - examSolutions (key-gated answers/explanations fetched only on submit/review)
 */
export function splitTestForFirestore(test: ExamTestRecord): {
  publicSchedule: Omit<TestScheduleRecord, 'updatedAt'>;
  examPaper: Omit<ExamPaperRecord, 'updatedAt'>;
  examSolutions: Omit<ExamSolutionRecord, 'updatedAt'>;
} {
  const statusForPublic: 'published' | 'ended' = test.status === 'ended' ? 'ended' : 'published';

  const solutions: Record<string, QuestionSolution> = {};
  const studentSections: StudentSection[] = test.sections.map((section) => ({
    title: section.title,
    description: section.description,
    section_duration_minutes: section.section_duration_minutes,
    max_attemptable_questions: section.max_attemptable_questions,
    questions: section.questions.map((q) => {
      const qKey = String(q.question_id);
      const sol: QuestionSolution = {
        type: q.type,
        correct_answer_marks: q.correct_answer_marks,
        wrong_answer_marks: q.wrong_answer_marks,
        skip_marks: q.skip_marks,
        explanation: q.explanation || { content_type: 'text', content: '' },
      };
      if (q.type === 'mcq') {
        sol.correct_option_id = q.correct_option_id;
      } else {
        sol.correct_integer_answer = q.correct_integer_answer;
      }
      solutions[qKey] = sol;

      const studentQ: StudentQuestion = {
        question_id: q.question_id,
        type: q.type,
        difficulty: q.difficulty,
        topic: q.topic,
        question: q.question,
        correct_answer_marks: q.correct_answer_marks,
        wrong_answer_marks: q.wrong_answer_marks,
        skip_marks: q.skip_marks,
      };
      if (q.type === 'mcq' && q.options) {
        studentQ.options = q.options;
      }
      return studentQ;
    }),
  }));

  const publicSchedule: Omit<TestScheduleRecord, 'updatedAt'> = {
    testId: test.id,
    adminUid: test.adminUid,
    instituteName: test.instituteName,
    instituteLogoUrl: test.instituteLogoUrl,
    name: test.name,
    description: test.description,
    test_starting_timestamp: Math.floor(test.test_starting_timestamp),
    test_ending_timestamp: Math.floor(test.test_ending_timestamp),
    duration_minutes: Math.floor(test.duration_minutes),
    status: statusForPublic,
    totalQuestions: test.totalQuestions,
    totalMarks: test.totalMarks,
  };

  const examPaper: Omit<ExamPaperRecord, 'updatedAt'> = {
    ...publicSchedule,
    instructions: test.instructions,
    sections: studentSections,
  };

  const examSolutions: Omit<ExamSolutionRecord, 'updatedAt'> = {
    testId: test.id,
    adminUid: test.adminUid,
    solutions,
  };

  return { publicSchedule, examPaper, examSolutions };
}

/** Generates a readable, high-entropy security key without ambiguous characters (O/0/I/1). */
export function generateSecurityKey(prefix = 'EXM'): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len: number) => {
    let out = '';
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint8Array(len);
      crypto.getRandomValues(buf);
      for (let i = 0; i < len; i++) {
        out += alphabet[buf[i] % alphabet.length];
      }
    } else {
      for (let i = 0; i < len; i++) {
        out += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
    }
    return out;
  };
  return `${prefix}-${pick(4)}-${pick(4)}`;
}

export function generateSafeId(prefix = 'id'): string {
  const randomPart =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
  return `${prefix}_${randomPart}`;
}

export function buildSampleTestPayload(startTs?: number, endTs?: number): RawTestPayload {
  const now = Math.floor(Date.now() / 1000);
  const start = startTs ?? now;
  const end = endTs ?? start + 7200;

  return {
    name: 'National Aptitude & Science Assessment',
    description: 'Comprehensive assessment covering quantitative reasoning, mental abilities, and core physics concepts.',
    instructions:
      '1. Read each question carefully before saving your response.\n' +
      '2. Do not switch tabs, minimize the browser, or lock your screen during the exam. Doing so will automatically place your exam on hold until the administrator grants approval.\n' +
      '3. Use Save, Save & Next, Skip, Save & Mark for Review, or Mark for Review to navigate.\n' +
      '4. Your exam will automatically submit once the timer expires.',
    test_starting_timestamp: start,
    test_ending_timestamp: end,
    duration_minutes: 45,
    sections: [
      {
        title: 'Section A',
        description: 'Mental Abilities & Logic',
        section_duration_minutes: null,
        max_attemptable_questions: 2,
        questions: [
          {
            question_id: 'q_101',
            type: 'mcq',
            difficulty: 'easy',
            topic: 'Number Series',
            question: {
              content_type: 'text',
              content: 'Find the next number in the sequence: 2, 6, 12, 20, 30, ?',
            },
            options: [
              { option_id: 1, content_type: 'text', content: '38' },
              { option_id: 2, content_type: 'text', content: '40' },
              { option_id: 3, content_type: 'text', content: '42' },
              { option_id: 4, content_type: 'text', content: '44' },
            ],
            correct_option_id: 3,
            correct_answer_marks: 4,
            wrong_answer_marks: -1,
            skip_marks: 0,
            explanation: {
              content_type: 'html',
              content:
                '<p>The differences between consecutive terms increase by 2:</p><p><strong>+4, +6, +8, +10, +12</strong></p><p>Therefore, 30 + 12 = <strong>42</strong>.</p>',
            },
          },
          {
            question_id: 'q_102',
            type: 'mcq',
            difficulty: 'medium',
            topic: 'Direction Sense',
            question: {
              content_type: 'text',
              content: 'A student walks 6 km North, then turns right and walks 8 km East. What is the shortest distance back to the starting point?',
            },
            options: [
              { option_id: 1, content_type: 'text', content: '10 km' },
              { option_id: 2, content_type: 'text', content: '12 km' },
              { option_id: 3, content_type: 'text', content: '14 km' },
              { option_id: 4, content_type: 'text', content: '9 km' },
            ],
            correct_option_id: 1,
            correct_answer_marks: 4,
            wrong_answer_marks: -1,
            skip_marks: 0,
            explanation: {
              content_type: 'text',
              content: 'By the Pythagorean theorem: sqrt(6² + 8²) = sqrt(36 + 64) = sqrt(100) = 10 km.',
            },
          },
          {
            question_id: 'q_103',
            type: 'int',
            difficulty: 'medium',
            topic: 'Work & Time',
            question: {
              content_type: 'text',
              content: 'If 4 machines assemble 48 units in 3 hours, how many units do 5 identical machines assemble in 2 hours?',
            },
            correct_integer_answer: 40,
            correct_answer_marks: 4,
            wrong_answer_marks: 0,
            skip_marks: 0,
            explanation: {
              content_type: 'text',
              content: 'Rate per machine = 48 / (4 × 3) = 4 units/hour. For 5 machines in 2 hours: 5 × 2 × 4 = 40 units.',
            },
          },
        ],
      },
      {
        title: 'Section B',
        description: 'Quantitative & Science',
        section_duration_minutes: 20,
        max_attemptable_questions: null,
        questions: [
          {
            question_id: 'q_201',
            type: 'int',
            difficulty: 'easy',
            topic: 'Algebra & Vectors',
            question: {
              content_type: 'text',
              content:
                'Find the magnitude of the vector $\\vec{v} = 6\\hat{\\imath} + 8\\hat{\\jmath}$ and evaluate $\\sqrt{6^2 + 8^2}$:',
            },
            correct_integer_answer: 10,
            correct_answer_marks: 4,
            wrong_answer_marks: -1,
            skip_marks: 0,
            explanation: {
              content_type: 'jmath',
              content: '$$|\\vec{v}| = \\sqrt{6^2 + 8^2} = \\sqrt{36 + 64} = \\sqrt{100} = 10$$',
            },
          },
          {
            question_id: 'q_202',
            type: 'mcq',
            difficulty: 'hard',
            topic: 'Kinematics',
            question: {
              content_type: 'text',
              content: 'An object falls freely from rest under gravity (g = 10 m/s²). What distance does it cover in the first 4 seconds?',
            },
            options: [
              { option_id: 1, content_type: 'text', content: '40 m' },
              { option_id: 2, content_type: 'text', content: '60 m' },
              { option_id: 3, content_type: 'text', content: '80 m' },
              { option_id: 4, content_type: 'text', content: '100 m' },
            ],
            correct_option_id: 3,
            correct_answer_marks: 4,
            wrong_answer_marks: -1,
            skip_marks: 0,
            explanation: {
              content_type: 'text',
              content: 'Using s = ut + ½gt² with u = 0: s = 0.5 × 10 × 4² = 5 × 16 = 80 m.',
            },
          },
        ],
      },
    ],
  };
}
