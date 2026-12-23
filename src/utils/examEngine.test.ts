import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSampleTestPayload,
  calculateMarkingSchemeSummary,
  generateSecurityKey,
  splitTestForFirestore,
  validateAndNormalizeTestJson,
  type ExamTestRecord,
  type QuestionAnswerState,
} from './examSchema';
import {
  buildResultSheetCsv,
  evaluateAttempt,
  formatClock,
  getTestWindowState,
  pickFeaturedTest,
} from './scoring';
import { escapeCsvCell, isSafeHttpUrl } from './sanitize';
import { parseMathSegments, renderLatexSafe, unwrapMathExpression } from './mathRenderer';
import {
  buildWhatsAppOverallMessage,
  buildWhatsAppScorecardMessage,
  buildWhatsAppUrl,
} from './pdfExport';

test('validateAndNormalizeTestJson accepts the exact sample schema with MCQ, INT, HTML & text', () => {
  const sample = buildSampleTestPayload(1750000000, 1750007200);
  const res = validateAndNormalizeTestJson(JSON.stringify(sample));
  assert.equal(res.ok, true);
  assert.equal(res.errors.length, 0);
  assert.ok(res.summary);
  assert.equal(res.summary.totalSections, 2);
  assert.equal(res.summary.totalQuestions, 5);
  // Section A has 3 Qs capped at max_attemptable_questions = 2 (each 4 marks) => 8
  // Section B has 2 Qs (each 4 marks) => 8 => total 16
  assert.equal(res.summary.totalMarks, 16);
});

test('validateAndNormalizeTestJson rejects invalid timestamps, duplicate IDs, and javascript image URLs', () => {
  const sample = buildSampleTestPayload(1750007200, 1750000000);
  sample.sections[0].questions[1].question_id = sample.sections[0].questions[0].question_id;
  sample.sections[0].questions[0].question = {
    content_type: 'img_src',
    content: 'javascript:alert(1)',
  };
  const res = validateAndNormalizeTestJson(sample);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('strictly after')));
  assert.ok(res.errors.some((e) => e.includes('duplicated')));
  assert.ok(res.errors.some((e) => e.includes('http:// or https://')));
});

test('splitTestForFirestore strips answers and explanations from examPaper and key from schedule', () => {
  const sample = buildSampleTestPayload(1750000000, 1750007200);
  const summary = calculateMarkingSchemeSummary(sample.sections);
  const record: ExamTestRecord = {
    ...sample,
    id: 'test_abc123',
    adminUid: 'admin_1',
    instituteName: 'St. Xavier Institute',
    instituteLogoUrl: 'https://example.com/logo.png',
    securityKey: 'EXM-AB23-CD45',
    status: 'published',
    totalQuestions: summary.totalQuestions,
    totalMarks: summary.totalMarks,
  };

  const { publicSchedule, examPaper, examSolutions } = splitTestForFirestore(record);
  assert.equal('securityKey' in publicSchedule, false);
  assert.equal('sections' in publicSchedule, false);

  const firstPaperQ = examPaper.sections[0].questions[0] as unknown as Record<string, unknown>;
  assert.equal('correct_option_id' in firstPaperQ, false);
  assert.equal('correct_integer_answer' in firstPaperQ, false);
  assert.equal('explanation' in firstPaperQ, false);

  assert.equal(examSolutions.solutions['q_101'].correct_option_id, 3);
  assert.equal(examSolutions.solutions['q_103'].correct_integer_answer, 40);
});

test('evaluateAttempt computes positive, negative, skip marks, and respects max_attemptable_questions', () => {
  const sample = buildSampleTestPayload(1750000000, 1750007200);
  const summary = calculateMarkingSchemeSummary(sample.sections);
  const record: ExamTestRecord = {
    ...sample,
    id: 'test_1',
    adminUid: 'admin_1',
    instituteName: 'Academy',
    instituteLogoUrl: '',
    securityKey: 'EXM-TEST-1234',
    status: 'published',
    totalQuestions: summary.totalQuestions,
    totalMarks: summary.totalMarks,
  };
  const { examPaper, examSolutions } = splitTestForFirestore(record);

  const answers: Record<string, QuestionAnswerState> = {
    // Section A cap is 2: q_101 correct (+4), q_102 wrong (-1), q_103 answered 3rd (excluded_over_cap = 0!)
    q_101: { status: 'answered', selectedOptionId: 3, integerValue: '', answeredOrder: 1, updatedAt: 10 },
    q_102: { status: 'answered', selectedOptionId: 2, integerValue: '', answeredOrder: 2, updatedAt: 11 },
    q_103: { status: 'answered', selectedOptionId: null, integerValue: '40', answeredOrder: 3, updatedAt: 12 },
    // Section B no cap: q_201 correct (+4), q_202 skipped (0)
    q_201: { status: 'answered_and_marked', selectedOptionId: null, integerValue: '10', answeredOrder: 4, updatedAt: 13 },
    q_202: { status: 'marked_for_review', selectedOptionId: null, integerValue: '', updatedAt: 14 },
  };

  const result = evaluateAttempt(examPaper.sections, examSolutions.solutions, answers);
  assert.equal(result.score, 7); // 4 - 1 + 0 + 4 + 0
  assert.equal(result.totalMarks, 16);
  assert.equal(result.correctCount, 2);
  assert.equal(result.wrongCount, 1);
  assert.equal(result.skippedCount, 1);
  assert.equal(result.questionResults['q_103'].outcome, 'excluded_over_cap');
  assert.equal(result.questionResults['q_103'].marksAwarded, 0);
  assert.equal(result.accuracy, 66.7);
});

test('getTestWindowState and pickFeaturedTest prioritize ongoing over upcoming', () => {
  assert.equal(getTestWindowState(100, 200, 99), 'upcoming');
  assert.equal(getTestWindowState(100, 200, 100), 'ongoing');
  assert.equal(getTestWindowState(100, 200, 199), 'ongoing');
  assert.equal(getTestWindowState(100, 200, 200), 'ended');

  const picked = pickFeaturedTest(
    [
      {
        testId: 't_up',
        adminUid: 'a',
        instituteName: 'Inst',
        instituteLogoUrl: '',
        name: 'Upcoming',
        description: '',
        test_starting_timestamp: 500,
        test_ending_timestamp: 1000,
        duration_minutes: 30,
        status: 'published',
        totalQuestions: 5,
        totalMarks: 20,
      },
      {
        testId: 't_live',
        adminUid: 'a',
        instituteName: 'Inst',
        instituteLogoUrl: '',
        name: 'Live Now',
        description: '',
        test_starting_timestamp: 100,
        test_ending_timestamp: 400,
        duration_minutes: 30,
        status: 'published',
        totalQuestions: 5,
        totalMarks: 20,
      },
    ],
    200
  );
  assert.ok(picked);
  assert.equal(picked.state, 'ongoing');
  assert.equal(picked.test.testId, 't_live');
});

test('buildResultSheetCsv escapes formula injection and includes test metadata', () => {
  const csv = buildResultSheetCsv(
    {
      instituteName: 'Test Institute',
      testName: 'Math Midterm',
      startTimestamp: 1750000000,
      endTimestamp: 1750003600,
      durationMinutes: 60,
      totalQuestions: 10,
      totalMarks: 40,
      securityKey: 'EXM-1234-ABCD',
    },
    [
      {
        attemptId: 'att_1',
        testId: 't1',
        securityKey: 'EXM-1234-ABCD',
        adminUid: 'a1',
        testName: 'Math Midterm',
        studentName: '=cmd|"/C calc"!A0',
        studentClass: 'Grade 10',
        studentId: 'S-101',
        status: 'submitted',
        isHeld: false,
        holdReason: '',
        violationCount: 1,
        resumeCount: 1,
        lastViolationAt: 0,
        startedAt: 1750000100,
        endsAt: 1750003600,
        submittedAt: 1750002000,
        submissionReason: 'manual',
        answers: {},
        sectionElapsedSeconds: {},
        score: 36,
        totalMarks: 40,
        percentage: 90,
        accuracy: 100,
        correctCount: 9,
        wrongCount: 0,
        skippedCount: 1,
        sectionScores: [],
      },
    ]
  );

  assert.ok(csv.includes('Math Midterm'));
  assert.ok(csv.includes("'=cmd|"));
  assert.equal(escapeCsvCell('+123'), "'+123");
  assert.equal(formatClock(3661), '01:01:01');
  assert.equal(formatClock(75), '01:15');
  assert.equal(isSafeHttpUrl('https://example.com/a.png'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.match(generateSecurityKey(), /^EXM-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
});

test('parseMathSegments, unwrapMathExpression, and renderLatexSafe handle jMath/LaTeX safely', () => {
  const segments = parseMathSegments(
    'Given $\\vec{v} = 6\\hat{\\imath} + 8\\hat{\\jmath}$ and $$|\\vec{v}| = 10$$ plus \\(x^2\\) and \\[y^3\\].'
  );
  assert.equal(segments.filter((s) => s.kind === 'inline').length, 2);
  assert.equal(segments.filter((s) => s.kind === 'display').length, 2);
  assert.equal(segments[1].value, '\\vec{v} = 6\\hat{\\imath} + 8\\hat{\\jmath}');

  assert.deepEqual(unwrapMathExpression('$$a + b$$'), { expr: 'a + b', display: true });
  assert.deepEqual(unwrapMathExpression('\\[a + b\\]'), { expr: 'a + b', display: true });
  assert.deepEqual(unwrapMathExpression('\\(a + b\\)'), { expr: 'a + b', display: false });
  assert.deepEqual(unwrapMathExpression('$a + b$'), { expr: 'a + b', display: false });
  assert.deepEqual(unwrapMathExpression('\\jhat + \\ihat'), { expr: '\\jhat + \\ihat', display: false });

  const rendered = renderLatexSafe('\\vec{v} = 6\\hat{\\imath} + 8\\hat{\\jmath}');
  assert.ok(rendered.includes('katex'));
  assert.ok(rendered.includes('ȷ') || rendered.includes('jmath') || rendered.includes('accent'));

  // Malformed LaTeX must never throw
  const broken = renderLatexSafe('\\frac{1}{');
  assert.ok(broken.includes('katex-error') || broken.length > 0);
});

test('validateAndNormalizeTestJson accepts jmath, latex, and math content_type values', () => {
  const sample = buildSampleTestPayload(1750000000, 1750007200);
  sample.sections[0].questions[0].question = {
    content_type: 'jmath',
    content: '\\vec{F} = 3\\hat{\\imath} + 4\\hat{\\jmath}',
  };
  sample.sections[0].questions[0].options![0] = {
    option_id: 1,
    content_type: 'latex',
    content: '\\sqrt{3^2 + 4^2}',
  };
  sample.sections[0].questions[0].options![1] = {
    option_id: 2,
    content_type: 'math',
    content: '5\\,\\text{N}',
  };
  const res = validateAndNormalizeTestJson(sample);
  assert.equal(res.ok, true);
  assert.equal(res.errors.length, 0);
});

test('WhatsApp scorecard/overall messages and wa.me URL builders sanitize phone and include student metadata', () => {
  const meta = {
    instituteName: 'Apex Academy',
    testName: 'Physics Quiz',
    startTimestamp: 1750000000,
    endTimestamp: 1750003600,
    durationMinutes: 60,
    totalQuestions: 5,
    totalMarks: 20,
  };
  const attempt = {
    attemptId: 'att_1',
    testId: 't1',
    securityKey: 'EXM-1234-ABCD',
    adminUid: 'a1',
    testName: 'Physics Quiz',
    studentName: 'Aarav Sharma',
    studentClass: 'Grade 12',
    studentId: 'ROLL-42',
    status: 'submitted' as const,
    isHeld: false,
    holdReason: '',
    violationCount: 0,
    resumeCount: 0,
    lastViolationAt: 0,
    startedAt: 1750000100,
    endsAt: 1750003600,
    submittedAt: 1750002000,
    submissionReason: 'manual' as const,
    answers: {},
    sectionElapsedSeconds: {},
    score: 18,
    totalMarks: 20,
    percentage: 90,
    accuracy: 100,
    correctCount: 4,
    wrongCount: 0,
    skippedCount: 1,
    sectionScores: [],
  };

  const scoreMsg = buildWhatsAppScorecardMessage(meta, attempt);
  assert.ok(scoreMsg.includes('Aarav Sharma'));
  assert.ok(scoreMsg.includes('Grade 12'));
  assert.ok(scoreMsg.includes('ROLL-42'));
  assert.ok(scoreMsg.includes('18 / 20'));

  const overallMsg = buildWhatsAppOverallMessage(meta, [attempt]);
  assert.ok(overallMsg.includes('1. Aarav Sharma (ROLL-42)'));

  const waWithPhone = buildWhatsAppUrl('Hello World!', '+91 98765-43210');
  assert.equal(waWithPhone, 'https://wa.me/919876543210?text=Hello%20World!');
  const waNoPhone = buildWhatsAppUrl('Hello');
  assert.equal(waNoPhone, 'https://wa.me/?text=Hello');
});
