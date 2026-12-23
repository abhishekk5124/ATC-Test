import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  FileJson,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { ContentRenderer } from './ContentRenderer';
import {
  buildSampleTestPayload,
  calculateMarkingSchemeSummary,
  generateSafeId,
  generateSecurityKey,
  validateAndNormalizeTestJson,
  type ContentType,
  type DifficultyLevel,
  type ExamQuestion,
  type ExamSection,
  type ExamTestRecord,
  type InstituteProfile,
  type QuestionOption,
  type QuestionType,
} from '../utils/examSchema';
import { datetimeLocalToUnix, formatDateTime, unixToDatetimeLocal } from '../utils/scoring';

interface TestEditorProps {
  adminUid: string;
  institute: InstituteProfile;
  existingTest?: ExamTestRecord | null;
  onSave: (record: ExamTestRecord, isNew: boolean, previousSecurityKey?: string) => Promise<void>;
  onCancel: () => void;
}

function createEmptyQuestion(seedIndex: number): ExamQuestion {
  return {
    question_id: `q_${Date.now().toString(36)}_${seedIndex}`,
    type: 'mcq',
    difficulty: 'medium',
    topic: 'General',
    question: { content_type: 'text', content: '' },
    options: [
      { option_id: 1, content_type: 'text', content: '' },
      { option_id: 2, content_type: 'text', content: '' },
      { option_id: 3, content_type: 'text', content: '' },
      { option_id: 4, content_type: 'text', content: '' },
    ],
    correct_option_id: 1,
    correct_answer_marks: 4,
    wrong_answer_marks: -1,
    skip_marks: 0,
    explanation: { content_type: 'text', content: '' },
  };
}

function createEmptySection(index: number): ExamSection {
  return {
    title: `Section ${String.fromCharCode(65 + (index % 26))}`,
    description: 'General Section',
    section_duration_minutes: null,
    max_attemptable_questions: null,
    questions: [createEmptyQuestion(index * 10 + 1)],
  };
}

export function TestEditor({
  adminUid,
  institute,
  existingTest,
  onSave,
  onCancel,
}: TestEditorProps) {
  const isNew = !existingTest;
  const previousKey = existingTest?.securityKey;

  const defaultStart = existingTest?.test_starting_timestamp ?? Math.floor(Date.now() / 1000) + 300;
  const defaultEnd = existingTest?.test_ending_timestamp ?? defaultStart + 7200;

  const [tab, setTab] = useState<'build' | 'preview'>('build');
  const [inputMode, setInputMode] = useState<'manual' | 'json'>(existingTest ? 'manual' : 'json');

  const [testId] = useState(() => existingTest?.id || generateSafeId('test'));
  const [securityKey, setSecurityKey] = useState(() => existingTest?.securityKey || generateSecurityKey());
  const [title, setTitle] = useState(existingTest?.name || '');
  const [description, setDescription] = useState(existingTest?.description || '');
  const [instructions, setInstructions] = useState(
    existingTest?.instructions ||
      '1. Read each question carefully before saving your response.\n2. Do not switch tabs, minimize the window, or turn off your screen. Doing so will hold your exam until the administrator grants OK approval.\n3. The test submits automatically when the timer expires.'
  );
  const [startLocal, setStartLocal] = useState(() => unixToDatetimeLocal(defaultStart));
  const [endLocal, setEndLocal] = useState(() => unixToDatetimeLocal(defaultEnd));
  const [durationMinutes, setDurationMinutes] = useState<number>(existingTest?.duration_minutes || 60);
  const [sections, setSections] = useState<ExamSection[]>(
    existingTest?.sections || [createEmptySection(0)]
  );

  // JSON paste state
  const [jsonText, setJsonText] = useState(() =>
    existingTest
      ? JSON.stringify(
          {
            name: existingTest.name,
            description: existingTest.description,
            instructions: existingTest.instructions,
            test_starting_timestamp: existingTest.test_starting_timestamp,
            test_ending_timestamp: existingTest.test_ending_timestamp,
            duration_minutes: existingTest.duration_minutes,
            sections: existingTest.sections,
          },
          null,
          2
        )
      : ''
  );
  const [jsonErrors, setJsonErrors] = useState<string[]>([]);
  const [jsonAppliedMsg, setJsonAppliedMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Preview & save state
  const [showPreviewAnswers, setShowPreviewAnswers] = useState(true);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  const summary = useMemo(() => calculateMarkingSchemeSummary(sections), [sections]);

  const handleLoadSample = () => {
    const startTs = datetimeLocalToUnix(startLocal) || Math.floor(Date.now() / 1000) + 300;
    const endTs = datetimeLocalToUnix(endLocal) || startTs + 7200;
    const sample = buildSampleTestPayload(startTs, endTs);
    setJsonText(JSON.stringify(sample, null, 2));
    setJsonErrors([]);
    setJsonAppliedMsg('');
  };

  const handleJsonFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setJsonText(reader.result);
        setJsonErrors([]);
        setJsonAppliedMsg('');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleValidateAndApplyJson = () => {
    const res = validateAndNormalizeTestJson(jsonText);
    if (!res.ok || !res.data) {
      setJsonErrors(res.errors);
      setJsonAppliedMsg('');
      return;
    }
    setJsonErrors([]);
    setTitle(res.data.name);
    setDescription(res.data.description);
    setInstructions(res.data.instructions);
    setStartLocal(unixToDatetimeLocal(res.data.test_starting_timestamp));
    setEndLocal(unixToDatetimeLocal(res.data.test_ending_timestamp));
    setDurationMinutes(res.data.duration_minutes);
    setSections(res.data.sections);
    setJsonAppliedMsg(
      `Imported ${res.summary?.totalSections} sections, ${res.summary?.totalQuestions} questions (${res.summary?.totalMarks} total marks).`
    );
  };

  const syncManualToJson = () => {
    const payload = {
      name: title.trim() || 'Untitled Test',
      description: description.trim(),
      instructions: instructions.trim(),
      test_starting_timestamp: datetimeLocalToUnix(startLocal) || defaultStart,
      test_ending_timestamp: datetimeLocalToUnix(endLocal) || defaultEnd,
      duration_minutes: Math.floor(Number(durationMinutes) || 60),
      sections,
    };
    setJsonText(JSON.stringify(payload, null, 2));
    setJsonErrors([]);
    setJsonAppliedMsg('');
  };

  // Manual section/question helpers
  const updateSection = (sIdx: number, patch: Partial<ExamSection>) => {
    setSections((prev) => prev.map((s, i) => (i === sIdx ? { ...s, ...patch } : s)));
  };

  const updateQuestion = (sIdx: number, qIdx: number, patch: Partial<ExamQuestion>) => {
    setSections((prev) =>
      prev.map((s, i) =>
        i !== sIdx
          ? s
          : {
              ...s,
              questions: s.questions.map((q, j) => (j === qIdx ? { ...q, ...patch } : q)),
            }
      )
    );
  };

  const updateOption = (sIdx: number, qIdx: number, oIdx: number, patch: Partial<QuestionOption>) => {
    setSections((prev) =>
      prev.map((s, i) =>
        i !== sIdx
          ? s
          : {
              ...s,
              questions: s.questions.map((q, j) =>
                j !== qIdx
                  ? q
                  : {
                      ...q,
                      options: (q.options || []).map((o, k) => (k === oIdx ? { ...o, ...patch } : o)),
                    }
              ),
            }
      )
    );
  };

  const handleCopyKey = async () => {
    try {
      await navigator.clipboard.writeText(securityKey);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      // ignore
    }
  };

  const handlePersist = async (status: 'draft' | 'published') => {
    setSaveError('');
    const startTs = datetimeLocalToUnix(startLocal);
    const endTs = datetimeLocalToUnix(endLocal);

    const payloadCandidate = {
      name: title.trim(),
      description: description.trim(),
      instructions: instructions.trim(),
      test_starting_timestamp: startTs,
      test_ending_timestamp: endTs,
      duration_minutes: Math.floor(Number(durationMinutes)),
      sections,
    };

    const check = validateAndNormalizeTestJson(payloadCandidate);
    if (!check.ok || !check.data || !check.summary) {
      setSaveError(check.errors[0] || 'Please fix validation errors before saving.');
      return;
    }

    const record: ExamTestRecord = {
      ...check.data,
      id: testId,
      adminUid,
      instituteName: institute.name,
      instituteLogoUrl: institute.logoUrl,
      securityKey,
      status,
      totalQuestions: check.summary.totalQuestions,
      totalMarks: check.summary.totalMarks,
    };

    setSaving(true);
    try {
      await onSave(record, isNew, previousKey);
    } catch {
      setSaveError('Failed to save test to Firestore. Please verify your connection and retry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors"
            aria-label="Back to tests"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-slate-900 truncate">
              {isNew ? 'Create Examination' : 'Edit Examination'}
            </h1>
            <p className="text-xs text-slate-500">
              {summary.totalSections} sections · {summary.totalQuestions} questions ·{' '}
              {summary.totalMarks} total marks
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Security Key Chip with Copy */}
          <div className="flex items-center gap-2 bg-slate-100 border border-slate-200 rounded-lg px-3 py-1.5">
            <span className="text-[11px] text-slate-500">Key:</span>
            <span className="font-mono text-xs font-semibold text-slate-900 tracking-wider">
              {securityKey}
            </span>
            <button
              type="button"
              onClick={handleCopyKey}
              aria-label="Copy security key"
              className="p-1 text-slate-600 hover:text-[#1E3A5F] rounded"
            >
              {copiedKey ? (
                <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setSecurityKey(generateSecurityKey())}
              aria-label="Regenerate security key"
              className="p-1 text-slate-600 hover:text-[#1E3A5F] rounded"
              title="Regenerate key"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => handlePersist('draft')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            Save Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handlePersist('published')}
            className="px-5 py-2 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
          >
            {saving ? 'Saving…' : 'Publish Test'}
          </button>
        </div>
      </div>

      {saveError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-[#B91C1C] flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Primary Workspace Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setTab('build')}
          className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
            tab === 'build' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Configure &amp; Questions
        </button>
        <button
          type="button"
          onClick={() => setTab('preview')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
            tab === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Eye className="w-4 h-4" aria-hidden="true" />
          Preview &amp; Marking Scheme
        </button>
      </div>

      {tab === 'build' ? (
        <div className="space-y-6">
          {/* Core Schedule & Title Card */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Schedule &amp; General Details
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label htmlFor="test-title" className="block text-sm font-medium text-slate-700 mb-1">
                  Test Title <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="test-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Mid-Term Physics & Aptitude Test"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15 outline-none"
                />
              </div>

              <div>
                <label htmlFor="test-start" className="block text-sm font-medium text-slate-700 mb-1">
                  Starting Date &amp; Time <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="test-start"
                  type="datetime-local"
                  value={startLocal}
                  onChange={(e) => setStartLocal(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="test-end" className="block text-sm font-medium text-slate-700 mb-1">
                  Ending Date &amp; Time <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="test-end"
                  type="datetime-local"
                  value={endLocal}
                  onChange={(e) => setEndLocal(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="test-duration" className="block text-sm font-medium text-slate-700 mb-1">
                  Duration (minutes) <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="test-duration"
                  type="number"
                  min={1}
                  max={1440}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="test-description" className="block text-sm font-medium text-slate-700 mb-1">
                  Brief Description
                </label>
                <input
                  id="test-description"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Summary of topics covered"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="test-instructions" className="block text-sm font-medium text-slate-700 mb-1">
                  General Instructions
                </label>
                <textarea
                  id="test-instructions"
                  rows={3}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none"
                />
              </div>
            </div>
          </section>

          {/* Authoring Mode Switch */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  syncManualToJson();
                  setInputMode('json');
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  inputMode === 'json' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileJson className="w-4 h-4" aria-hidden="true" />
                Paste JSON
              </button>
              <button
                type="button"
                onClick={() => setInputMode('manual')}
                className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  inputMode === 'manual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Manual Builder
              </button>
            </div>

            {inputMode === 'manual' && (
              <button
                type="button"
                onClick={() => setSections((prev) => [...prev, createEmptySection(prev.length)])}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-[#1E3A5F] bg-[#F2F6FA] hover:bg-[#E6EDF5] border border-[#CBD5E1] rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Section
              </button>
            )}
          </div>

          {inputMode === 'json' ? (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Import Test JSON
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Supports sections, MCQ &amp; integer questions, HTML / image URL / text content,
                    section timers, attempt caps, and explanations.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Load Sample JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    Upload .json
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleJsonFileUpload}
                    className="hidden"
                  />
                </div>
              </div>

              <textarea
                rows={18}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                spellCheck={false}
                placeholder='{"name": "My Test", "description": "...", "instructions": "...", "test_starting_timestamp": ..., "test_ending_timestamp": ..., "duration_minutes": 60, "sections": [...]}'
                className="w-full font-mono text-xs sm:text-[13px] leading-relaxed p-4 bg-slate-950 text-slate-100 rounded-xl border border-slate-800 outline-none focus:ring-2 focus:ring-[#1E3A5F]"
              />

              {jsonErrors.length > 0 && (
                <div
                  role="alert"
                  className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-1.5 text-xs text-[#B91C1C]"
                >
                  <p className="font-semibold">Found {jsonErrors.length} validation issue(s):</p>
                  <ul className="list-disc pl-5 space-y-1">
                    {jsonErrors.slice(0, 12).map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                    {jsonErrors.length > 12 && <li>…and {jsonErrors.length - 12} more issues.</li>}
                  </ul>
                </div>
              )}

              {jsonAppliedMsg && (
                <div
                  role="status"
                  className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-[#15803D] flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{jsonAppliedMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={handleValidateAndApplyJson}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors whitespace-nowrap"
                >
                  Validate &amp; Apply JSON
                </button>
              </div>
            </section>
          ) : (
            <div className="space-y-6">
              {sections.map((sec, sIdx) => (
                <section
                  key={sIdx}
                  className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 flex-1 min-w-0">
                      <input
                        type="text"
                        value={sec.title}
                        onChange={(e) => updateSection(sIdx, { title: e.target.value })}
                        placeholder="Section title"
                        aria-label={`Section ${sIdx + 1} title`}
                        className="px-3 py-2 text-sm font-semibold border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none"
                      />
                      <input
                        type="text"
                        value={sec.description}
                        onChange={(e) => updateSection(sIdx, { description: e.target.value })}
                        placeholder="Topic or focus"
                        aria-label={`Section ${sIdx + 1} description`}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none"
                      />
                      <input
                        type="number"
                        min={1}
                        value={sec.section_duration_minutes ?? ''}
                        onChange={(e) =>
                          updateSection(sIdx, {
                            section_duration_minutes: e.target.value ? Math.floor(Number(e.target.value)) : null,
                          })
                        }
                        placeholder="Section min (optional)"
                        aria-label={`Section ${sIdx + 1} duration minutes`}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none tabular-nums"
                      />
                      <input
                        type="number"
                        min={1}
                        value={sec.max_attemptable_questions ?? ''}
                        onChange={(e) =>
                          updateSection(sIdx, {
                            max_attemptable_questions: e.target.value ? Math.floor(Number(e.target.value)) : null,
                          })
                        }
                        placeholder="Max attempt (optional)"
                        aria-label={`Section ${sIdx + 1} max attemptable questions`}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none tabular-nums"
                      />
                    </div>
                    {sections.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSections((prev) => prev.filter((_, i) => i !== sIdx))}
                        aria-label={`Delete ${sec.title}`}
                        className="p-2 text-slate-400 hover:text-[#B91C1C] hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {/* Questions List */}
                  <div className="space-y-5">
                    {sec.questions.map((q, qIdx) => (
                      <div
                        key={q.question_id}
                        className="border border-slate-200 bg-[#FAFBFC] rounded-xl p-4 sm:p-5 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-display text-sm font-semibold text-slate-900">
                            Q{qIdx + 1} ({q.question_id})
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={q.type}
                              aria-label={`Question ${qIdx + 1} type`}
                              onChange={(e) => {
                                const newType = e.target.value as QuestionType;
                                if (newType === 'mcq') {
                                  updateQuestion(sIdx, qIdx, {
                                    type: 'mcq',
                                    options: q.options?.length
                                      ? q.options
                                      : [
                                          { option_id: 1, content_type: 'text', content: '' },
                                          { option_id: 2, content_type: 'text', content: '' },
                                          { option_id: 3, content_type: 'text', content: '' },
                                          { option_id: 4, content_type: 'text', content: '' },
                                        ],
                                    correct_option_id: q.correct_option_id ?? 1,
                                    correct_integer_answer: undefined,
                                  });
                                } else {
                                  updateQuestion(sIdx, qIdx, {
                                    type: 'int',
                                    correct_integer_answer: q.correct_integer_answer ?? 0,
                                    options: undefined,
                                    correct_option_id: undefined,
                                  });
                                }
                              }}
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                            >
                              <option value="mcq">MCQ</option>
                              <option value="int">Integer</option>
                            </select>

                            <select
                              value={q.difficulty}
                              aria-label={`Question ${qIdx + 1} difficulty`}
                              onChange={(e) =>
                                updateQuestion(sIdx, qIdx, { difficulty: e.target.value as DifficultyLevel })
                              }
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                            >
                              <option value="easy">Easy</option>
                              <option value="medium">Medium</option>
                              <option value="hard">Hard</option>
                            </select>

                            <input
                              type="text"
                              value={q.topic}
                              onChange={(e) => updateQuestion(sIdx, qIdx, { topic: e.target.value })}
                              placeholder="Topic"
                              aria-label={`Question ${qIdx + 1} topic`}
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md w-32"
                            />

                            {sec.questions.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateSection(sIdx, {
                                    questions: sec.questions.filter((_, j) => j !== qIdx),
                                  })
                                }
                                aria-label={`Delete question ${qIdx + 1}`}
                                className="p-1.5 text-slate-400 hover:text-[#B91C1C] rounded"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Question Body */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-600">Question Content</span>
                            <select
                              value={q.question.content_type}
                              aria-label={`Question ${qIdx + 1} content format`}
                              onChange={(e) =>
                                updateQuestion(sIdx, qIdx, {
                                  question: { ...q.question, content_type: e.target.value as ContentType },
                                })
                              }
                              className="px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                            >
                              <option value="text">Text (+ inline $math$)</option>
                              <option value="jmath">jMath / LaTeX</option>
                              <option value="html">HTML</option>
                              <option value="img_src">Image URL</option>
                            </select>
                          </div>
                          <textarea
                            rows={2}
                            value={q.question.content}
                            onChange={(e) =>
                              updateQuestion(sIdx, qIdx, {
                                question: { ...q.question, content: e.target.value },
                              })
                            }
                            placeholder={
                              q.question.content_type === 'img_src'
                                ? 'https://example.com/diagram.png'
                                : q.question.content_type === 'html'
                                ? '<p>Enter HTML markup (supports $math$ too)...</p>'
                                : q.question.content_type === 'jmath'
                                ? '$$\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$ or \\vec{v} = 3\\hat{\\imath} + 4\\hat{\\jmath}'
                                : 'Enter text or inline math like $\\sqrt{x^2 + y^2}$...'
                            }
                            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none"
                          />
                          {(q.question.content_type === 'jmath' ||
                            q.question.content_type === 'latex' ||
                            q.question.content_type === 'math' ||
                            /\$|\\\(/.test(q.question.content || '')) &&
                            q.question.content.trim() && (
                              <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2 text-sm">
                                <span className="block text-[10px] font-medium text-slate-400 mb-1">
                                  Live Math Preview
                                </span>
                                <ContentRenderer block={q.question} />
                              </div>
                            )}
                        </div>

                        {/* MCQ Options or INT Answer */}
                        {q.type === 'mcq' && q.options ? (
                          <div className="space-y-2">
                            <p className="text-xs font-medium text-slate-600">
                              Options (select radio for correct option)
                            </p>
                            {q.options.map((opt, oIdx) => (
                              <div key={opt.option_id} className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name={`correct_${q.question_id}`}
                                  checked={q.correct_option_id === opt.option_id}
                                  onChange={() =>
                                    updateQuestion(sIdx, qIdx, { correct_option_id: opt.option_id })
                                  }
                                  aria-label={`Mark option ${opt.option_id} correct`}
                                  className="w-4 h-4 text-[#1E3A5F]"
                                />
                                <input
                                  type="text"
                                  value={opt.content}
                                  onChange={(e) =>
                                    updateOption(sIdx, qIdx, oIdx, { content: e.target.value })
                                  }
                                  placeholder={`Option ${opt.option_id}`}
                                  className="flex-1 px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-[#1E3A5F]"
                                />
                                <select
                                  value={opt.content_type}
                                  onChange={(e) =>
                                    updateOption(sIdx, qIdx, oIdx, {
                                      content_type: e.target.value as ContentType,
                                    })
                                  }
                                  aria-label={`Option ${opt.option_id} format`}
                                  className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                                >
                                  <option value="text">Text</option>
                                  <option value="jmath">jMath</option>
                                  <option value="html">HTML</option>
                                  <option value="img_src">URL</option>
                                </select>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="max-w-xs">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Correct Integer Answer
                            </label>
                            <input
                              type="number"
                              step={1}
                              value={q.correct_integer_answer ?? 0}
                              onChange={(e) =>
                                updateQuestion(sIdx, qIdx, {
                                  correct_integer_answer: Math.floor(Number(e.target.value)),
                                })
                              }
                              className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg outline-none focus:border-[#1E3A5F]"
                            />
                          </div>
                        )}

                        {/* Marking & Explanation */}
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 pt-2 border-t border-slate-200/80">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Correct +</label>
                            <input
                              type="number"
                              value={q.correct_answer_marks}
                              onChange={(e) =>
                                updateQuestion(sIdx, qIdx, {
                                  correct_answer_marks: Number(e.target.value),
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Wrong</label>
                            <input
                              type="number"
                              value={q.wrong_answer_marks}
                              onChange={(e) =>
                                updateQuestion(sIdx, qIdx, {
                                  wrong_answer_marks: Number(e.target.value),
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Skip</label>
                            <input
                              type="number"
                              value={q.skip_marks}
                              onChange={(e) =>
                                updateQuestion(sIdx, qIdx, { skip_marks: Number(e.target.value) })
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md tabular-nums"
                            />
                          </div>
                          <div className="col-span-3">
                            <label className="block text-[11px] text-slate-500 mb-1">
                              Explanation (optional)
                            </label>
                            <input
                              type="text"
                              value={q.explanation.content}
                              onChange={(e) =>
                                updateQuestion(sIdx, qIdx, {
                                  explanation: { ...q.explanation, content: e.target.value },
                                })
                              }
                              placeholder="Shown after submission"
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      updateSection(sIdx, {
                        questions: [...sec.questions, createEmptyQuestion(sec.questions.length + 1)],
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add Question to {sec.title}
                  </button>
                </section>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* --- PREVIEW & OVERALL MARKING SCHEME --- */
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1">Complete Test Preview</p>
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  {title || 'Untitled Examination'}
                </h2>
                {description && <p className="text-sm text-slate-600 mt-1">{description}</p>}
                <p className="text-xs text-slate-500 mt-2 tabular-nums">
                  Opens: {formatDateTime(datetimeLocalToUnix(startLocal))} · Closes:{' '}
                  {formatDateTime(datetimeLocalToUnix(endLocal))} · Duration: {durationMinutes} min
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-right">
                <p className="text-[11px] text-slate-500">Student Security Key</p>
                <p className="font-mono text-base font-bold text-[#1E3A5F] tracking-wider">
                  {securityKey}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">Sections</p>
                <p className="font-display text-2xl font-bold text-slate-900">{summary.totalSections}</p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">Total Questions</p>
                <p className="font-display text-2xl font-bold text-slate-900">
                  {summary.totalQuestions}
                </p>
                <p className="text-[11px] text-slate-500">
                  {summary.totalMcq} MCQ · {summary.totalInt} INT
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">Max Attemptable</p>
                <p className="font-display text-2xl font-bold text-slate-900">
                  {summary.totalEffectiveQuestions}
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">Total Possible Marks</p>
                <p className="font-display text-2xl font-bold text-[#1E3A5F]">{summary.totalMarks}</p>
              </div>
            </div>

            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-3">
                Overall Marking Scheme
              </h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Section</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Questions</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Max Attempt</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Section Time</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Marks (+ / − / Skip)</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Max Marks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 tabular-nums">
                    {summary.sections.map((s, idx) => (
                      <tr key={idx}>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{s.title}</p>
                          <p className="text-xs text-slate-500">{s.description}</p>
                        </td>
                        <td className="py-3 px-3 text-right">{s.questionCount}</td>
                        <td className="py-3 px-3 text-right">{s.maxAttemptable ?? 'All'}</td>
                        <td className="py-3 px-3 text-right">
                          {s.sectionDurationMinutes ? `${s.sectionDurationMinutes} min` : 'Overall'}
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-xs text-slate-700">
                          {s.markingPatterns.join(', ')}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-900">
                          {s.maxMarks}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-slate-900">Question Paper Preview</h3>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showPreviewAnswers}
                onChange={(e) => setShowPreviewAnswers(e.target.checked)}
                className="rounded border-slate-300 text-[#1E3A5F]"
              />
              Show answer key &amp; explanations
            </label>
          </div>

          {sections.map((sec, sIdx) => (
            <section
              key={sIdx}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
            >
              <div className="pb-3 border-b border-slate-200">
                <h4 className="font-display text-base font-bold text-slate-900">
                  {sec.title} — {sec.description}
                </h4>
              </div>
              {sec.questions.map((q, qIdx) => (
                <div key={q.question_id} className="pb-5 border-b border-slate-100 last:border-b-0 last:pb-0 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      Q{qIdx + 1} · {q.topic} · <span className="capitalize">{q.difficulty}</span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-600">
                      +{q.correct_answer_marks} / {q.wrong_answer_marks} / {q.skip_marks}
                    </span>
                  </div>
                  <ContentRenderer block={q.question} className="text-sm text-slate-900" />
                  {q.type === 'mcq' && q.options && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options.map((opt, oIdx) => {
                        const isAns = showPreviewAnswers && opt.option_id === q.correct_option_id;
                        return (
                          <div
                            key={opt.option_id}
                            className={`px-3 py-2 rounded-lg border text-sm flex items-start gap-2 ${
                              isAns
                                ? 'border-emerald-400 bg-emerald-50 text-[#15803D]'
                                : 'border-slate-200 bg-slate-50 text-slate-800'
                            }`}
                          >
                            <span className="font-semibold">{String.fromCharCode(65 + oIdx)}.</span>
                            <ContentRenderer block={opt} imageMaxHeight="max-h-[140px]" />
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {q.type === 'int' && showPreviewAnswers && (
                    <p className="text-xs text-[#15803D] font-medium">
                      Correct Integer Answer: <span className="font-mono">{q.correct_integer_answer}</span>
                    </p>
                  )}
                  {showPreviewAnswers && q.explanation?.content && (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700">
                      <span className="font-semibold text-slate-500 block mb-1">Explanation</span>
                      <ContentRenderer block={q.explanation} />
                    </div>
                  )}
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
