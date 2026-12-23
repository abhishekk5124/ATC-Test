import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Settings,
  ShieldAlert,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { InstituteLogo } from './InstituteLogo';
import { TestEditor } from './TestEditor';
import { AdminOnboarding } from './AdminOnboarding';
import { WhatsAppShareModal } from './WhatsAppShareModal';
import {
  adminForceSubmit,
  adminGrantResume,
  adminResetAttemptForRetake,
  deleteExamTest,
  deleteStudentAttempt,
  fetchAdminTests,
  saveExamTest,
  subscribeToAdminAttempts,
} from '../services/firestoreService';
import type { AttemptRecord, ExamTestRecord, InstituteProfile } from '../utils/examSchema';
import { splitTestForFirestore } from '../utils/examSchema';
import {
  buildResultSheetCsv,
  evaluateAttempt,
  formatDateTime,
  getTestWindowState,
} from '../utils/scoring';
import {
  buildWhatsAppOverallMessage,
  buildWhatsAppScorecardMessage,
  generateOverallResultsPdf,
  generateStudentScorecardPdf,
  triggerBlobDownload,
} from '../utils/pdfExport';

interface AdminDashboardProps {
  adminUid: string;
  adminEmail: string;
  institute: InstituteProfile;
  onUpdateInstitute: (name: string, logoUrl: string) => Promise<void>;
  onOpenStudentPortal: () => void;
  onSignOut: () => void;
}

type NavSection = 'tests' | 'proctoring' | 'results' | 'settings';

export function AdminDashboard({
  adminUid,
  adminEmail,
  institute,
  onUpdateInstitute,
  onOpenStudentPortal,
  onSignOut,
}: AdminDashboardProps) {
  const [nav, setNav] = useState<NavSection>('tests');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [tests, setTests] = useState<ExamTestRecord[]>([]);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [loadingTests, setLoadingTests] = useState(true);
  const [editingTest, setEditingTest] = useState<ExamTestRecord | 'new' | null>(null);

  const [selectedTestId, setSelectedTestId] = useState<string>('all');
  const [attemptFilter, setAttemptFilter] = useState<'all' | 'held' | 'active' | 'waiting' | 'submitted'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyAttemptId, setBusyAttemptId] = useState<string | null>(null);
  const [deletingTestId, setDeletingTestId] = useState<string | null>(null);
  const [confirmAttemptAction, setConfirmAttemptAction] = useState<{
    kind: 'delete' | 'retake';
    attempt: AttemptRecord;
  } | null>(null);
  const [sharePayload, setSharePayload] = useState<{
    title: string;
    message: string;
    buildPdf: () => { blob: Blob; filename: string; file: File };
  } | null>(null);
  const [feedback, setFeedback] = useState('');
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((prev) => (prev === msg ? '' : prev)), 2500);
  };

  const loadTests = async () => {
    setLoadingTests(true);
    try {
      const list = await fetchAdminTests(adminUid);
      setTests(list);
      if (selectedTestId === 'all' && list.length > 0 && nav === 'results') {
        setSelectedTestId(list[0].id);
      }
    } finally {
      setLoadingTests(false);
    }
  };

  useEffect(() => {
    loadTests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminUid]);

  // Real-time listener for all student attempts owned by this admin
  useEffect(() => {
    const unsubscribe = subscribeToAdminAttempts(adminUid, null, (rows) => {
      setAttempts(rows);
    });
    return unsubscribe;
  }, [adminUid]);

  useEffect(() => {
    const t = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 5000);
    return () => window.clearInterval(t);
  }, []);

  const heldAttemptsCount = useMemo(
    () => attempts.filter((a) => a.isHeld && a.status === 'in_progress').length,
    [attempts]
  );

  const ongoingTestsCount = useMemo(
    () =>
      tests.filter(
        (t) =>
          t.status === 'published' &&
          getTestWindowState(t.test_starting_timestamp, t.test_ending_timestamp, nowSec) === 'ongoing'
      ).length,
    [tests, nowSec]
  );

  const submittedCount = useMemo(
    () => attempts.filter((a) => a.status === 'submitted').length,
    [attempts]
  );

  const handleCopySecurityKey = async (testId: string, key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedId(testId);
      showFeedback(`Copied security key ${key}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === testId ? null : prev)), 1800);
    } catch {
      showFeedback(`Security key: ${key}`);
    }
  };

  const handleSaveTest = async (
    record: ExamTestRecord,
    isNew: boolean,
    previousSecurityKey?: string
  ) => {
    await saveExamTest(record, isNew, previousSecurityKey);
    await loadTests();
    setEditingTest(null);
    showFeedback(record.status === 'published' ? 'Test published and ready.' : 'Test draft saved.');
  };

  const handleTogglePublish = async (test: ExamTestRecord) => {
    const nextStatus = test.status === 'published' ? 'ended' : 'published';
    await saveExamTest({ ...test, status: nextStatus }, false, test.securityKey);
    await loadTests();
    showFeedback(nextStatus === 'published' ? 'Test published.' : 'Test closed.');
  };

  const handleDeleteTest = async (test: ExamTestRecord) => {
    setDeletingTestId(null);
    await deleteExamTest(test);
    await loadTests();
    if (selectedTestId === test.id) setSelectedTestId('all');
    showFeedback(`Deleted "${test.name}".`);
  };

  const handleGrantOk = async (attempt: AttemptRecord) => {
    setBusyAttemptId(attempt.attemptId);
    try {
      await adminGrantResume(attempt);
      showFeedback(`Granted OK to ${attempt.studentName}. Exam resumed.`);
    } finally {
      setBusyAttemptId(null);
    }
  };

  const handleForceSubmit = async (attempt: AttemptRecord) => {
    const matchedTest = tests.find((t) => t.id === attempt.testId);
    setBusyAttemptId(attempt.attemptId);
    try {
      let scoreData = {
        score: attempt.score,
        totalMarks: attempt.totalMarks,
        percentage: attempt.percentage,
        accuracy: attempt.accuracy,
        correctCount: attempt.correctCount,
        wrongCount: attempt.wrongCount,
        skippedCount: attempt.skippedCount,
        sectionScores: attempt.sectionScores,
      };
      if (matchedTest) {
        const { examPaper, examSolutions } = splitTestForFirestore(matchedTest);
        const evalRes = evaluateAttempt(
          examPaper.sections,
          examSolutions.solutions,
          attempt.answers || {}
        );
        scoreData = {
          score: evalRes.score,
          totalMarks: evalRes.totalMarks,
          percentage: evalRes.percentage,
          accuracy: evalRes.accuracy,
          correctCount: evalRes.correctCount,
          wrongCount: evalRes.wrongCount,
          skippedCount: evalRes.skippedCount,
          sectionScores: evalRes.sectionScores,
        };
      }
      await adminForceSubmit(attempt, scoreData);
      showFeedback(`Submitted exam for ${attempt.studentName}.`);
    } finally {
      setBusyAttemptId(null);
    }
  };

  const handleDownloadCsv = (test: ExamTestRecord) => {
    const testAttempts = attempts.filter((a) => a.testId === test.id);
    const csv = buildResultSheetCsv(
      {
        instituteName: test.instituteName || institute.name,
        testName: test.name,
        startTimestamp: test.test_starting_timestamp,
        endTimestamp: test.test_ending_timestamp,
        durationMinutes: test.duration_minutes,
        totalQuestions: test.totalQuestions,
        totalMarks: test.totalMarks,
        securityKey: test.securityKey,
      },
      testAttempts
    );
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeSlug = test.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48);
    link.href = url;
    link.download = `${safeSlug || 'Exam'}_Results.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showFeedback(`Downloaded result sheet (${testAttempts.length} rows).`);
  };

  const filteredAttempts = useMemo(() => {
    let rows = attempts;
    if (selectedTestId !== 'all') {
      rows = rows.filter((a) => a.testId === selectedTestId);
    }
    if (attemptFilter === 'held') {
      rows = rows.filter((a) => a.isHeld && a.status === 'in_progress');
    } else if (attemptFilter === 'active') {
      rows = rows.filter((a) => a.status === 'in_progress' && !a.isHeld);
    } else if (attemptFilter === 'waiting') {
      rows = rows.filter((a) => a.status === 'waiting' || a.status === 'instructions');
    } else if (attemptFilter === 'submitted') {
      rows = rows.filter((a) => a.status === 'submitted');
    }
    // Always surface Held students at the top
    return [...rows].sort((a, b) => {
      if (a.isHeld && !b.isHeld) return -1;
      if (!a.isHeld && b.isHeld) return 1;
      return (b.lastViolationAt || b.startedAt || 0) - (a.lastViolationAt || a.startedAt || 0);
    });
  }, [attempts, selectedTestId, attemptFilter]);

  const activeResultsTest =
    tests.find((t) => t.id === selectedTestId) || (tests.length > 0 ? tests[0] : null);

  const rankedResults = useMemo(() => {
    if (!activeResultsTest) return [];
    return attempts
      .filter((a) => a.testId === activeResultsTest.id && a.status === 'submitted')
      .sort((a, b) => b.score - a.score);
  }, [attempts, activeResultsTest]);

  if (nav === 'settings') {
    return (
      <AdminOnboarding
        initialProfile={institute}
        adminEmail={adminEmail}
        title="Institute Settings"
        submitLabel="Update Institute"
        onSave={async (name, logoUrl) => {
          await onUpdateInstitute(name, logoUrl);
          setNav('tests');
          showFeedback('Institute profile updated.');
        }}
        onCancel={() => setNav('tests')}
      />
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 h-16 border-b border-slate-200 flex items-center gap-3 shrink-0">
        <InstituteLogo logoUrl={institute.logoUrl} name={institute.name} size="sm" />
        <span className="font-display font-semibold text-sm text-slate-900 truncate">
          {institute.name}
        </span>
      </div>

      <nav aria-label="Admin navigation" className="p-3 space-y-1 flex-1">
        <button
          type="button"
          onClick={() => {
            setEditingTest(null);
            setNav('tests');
            setMobileMenuOpen(false);
          }}
          className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            nav === 'tests' ? 'bg-[#1E3A5F] text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <ClipboardList className="w-4 h-4 shrink-0" aria-hidden="true" />
          Tests
        </button>

        <button
          type="button"
          onClick={() => {
            setEditingTest(null);
            setNav('proctoring');
            setMobileMenuOpen(false);
          }}
          className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            nav === 'proctoring' ? 'bg-[#1E3A5F] text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <span className="inline-flex items-center gap-3">
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            Live Proctoring
          </span>
          {heldAttemptsCount > 0 && (
            <span
              className={`font-mono tabular-nums text-xs font-semibold px-1.5 py-0.5 rounded ${
                nav === 'proctoring'
                  ? 'bg-red-500 text-white'
                  : 'bg-red-100 text-[#B91C1C]'
              }`}
            >
              {heldAttemptsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setEditingTest(null);
            setNav('results');
            setMobileMenuOpen(false);
          }}
          className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            nav === 'results' ? 'bg-[#1E3A5F] text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />
          Results &amp; Sheet
        </button>

        <button
          type="button"
          onClick={() => {
            setEditingTest(null);
            setNav('settings');
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
        >
          <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
          Institute Settings
        </button>
      </nav>

      <div className="p-3 border-t border-slate-200 space-y-1">
        <button
          type="button"
          onClick={onOpenStudentPortal}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
        >
          <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
          Student Portal
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium text-[#B91C1C] hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap"
        >
          <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8F9FB] flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex w-64 shrink-0 bg-white border-r border-slate-200 flex-col sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-900/50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Admin menu"
        >
          <div className="w-64 max-w-[85vw] bg-white h-full flex flex-col relative">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-3.5 right-3 p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-20 bg-white border-b border-slate-200 h-16 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <p className="text-sm text-slate-500 truncate">
              Admin Console /{' '}
              <span className="font-semibold text-slate-900">
                {editingTest
                  ? editingTest === 'new'
                    ? 'Create Test'
                    : editingTest.name
                  : nav === 'tests'
                  ? 'Tests'
                  : nav === 'proctoring'
                  ? 'Live Proctoring'
                  : 'Results & Sheet'}
              </span>
            </p>
          </div>

          {!editingTest && (
            <button
              type="button"
              onClick={() => setEditingTest('new')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Create Test
            </button>
          )}
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-[1280px] w-full mx-auto">
          {feedback && (
            <div
              role="status"
              className="no-print mb-5 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg flex items-center gap-2 w-fit"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>{feedback}</span>
            </div>
          )}

          {editingTest ? (
            <TestEditor
              adminUid={adminUid}
              institute={institute}
              existingTest={editingTest === 'new' ? null : editingTest}
              onSave={handleSaveTest}
              onCancel={() => setEditingTest(null)}
            />
          ) : nav === 'tests' ? (
            <div className="space-y-6">
              {/* Clean Single-Elevation KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500 mb-1">Total Tests</p>
                  <p className="font-display text-2xl font-bold text-slate-900">{tests.length}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500 mb-1">Ongoing Now</p>
                  <p className="font-display text-2xl font-bold text-[#15803D]">
                    {ongoingTestsCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500 mb-1">Students On Hold</p>
                  <p
                    className={`font-display text-2xl font-bold ${
                      heldAttemptsCount > 0 ? 'text-[#B91C1C]' : 'text-slate-900'
                    }`}
                  >
                    {heldAttemptsCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500 mb-1">Submitted Papers</p>
                  <p className="font-display text-2xl font-bold text-[#1E3A5F]">{submittedCount}</p>
                </div>
              </div>

              {heldAttemptsCount > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 text-sm text-[#991B1B]">
                    <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span>
                      <strong>{heldAttemptsCount}</strong> student
                      {heldAttemptsCount > 1 ? 's are' : ' is'} currently on hold awaiting your OK
                      approval.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAttemptFilter('held');
                      setNav('proctoring');
                    }}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-lg transition-colors whitespace-nowrap"
                  >
                    Review Held Students
                  </button>
                </div>
              )}

              {/* Tests Table */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h1 className="font-display text-lg font-bold text-slate-900">Your Examinations</h1>
                </div>

                {loadingTests ? (
                  <div className="p-8 space-y-3 animate-pulse">
                    <div className="h-10 bg-slate-100 rounded-lg" />
                    <div className="h-10 bg-slate-100 rounded-lg" />
                  </div>
                ) : tests.length === 0 ? (
                  <div className="p-10 text-center">
                    <p className="font-display text-lg font-semibold text-slate-900 mb-1">
                      No tests created yet
                    </p>
                    <p className="text-sm text-slate-600 mb-5">
                      Create your first scheduled exam using JSON paste or the manual builder.
                    </p>
                    <button
                      type="button"
                      onClick={() => setEditingTest('new')}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      Create First Test
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-5 font-semibold">Examination</th>
                          <th className="py-3 px-3 font-semibold">Status</th>
                          <th className="py-3 px-3 font-semibold">Window</th>
                          <th className="py-3 px-3 font-semibold">Security Key</th>
                          <th className="py-3 px-3 font-semibold text-right">Q / Marks</th>
                          <th className="py-3 px-5 font-semibold text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 tabular-nums">
                        {tests.map((test) => {
                          const win = getTestWindowState(
                            test.test_starting_timestamp,
                            test.test_ending_timestamp,
                            nowSec
                          );
                          const statusText =
                            test.status === 'draft'
                              ? 'Draft'
                              : test.status === 'ended' || win === 'ended'
                              ? 'Ended'
                              : win === 'ongoing'
                              ? 'Ongoing'
                              : 'Upcoming';
                          const statusColor =
                            statusText === 'Ongoing'
                              ? 'text-[#15803D]'
                              : statusText === 'Upcoming'
                              ? 'text-[#B45309]'
                              : 'text-slate-600';

                          return (
                            <tr key={test.id} className="hover:bg-slate-50/70">
                              <td className="py-3.5 px-5">
                                <p className="font-semibold text-slate-900">{test.name}</p>
                                <p className="text-xs text-slate-500">{test.duration_minutes} min</p>
                              </td>
                              <td className={`py-3.5 px-3 font-semibold text-xs ${statusColor}`}>
                                {statusText}
                              </td>
                              <td className="py-3.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                                <div>{formatDateTime(test.test_starting_timestamp)}</div>
                                <div className="text-slate-400">
                                  to {formatDateTime(test.test_ending_timestamp)}
                                </div>
                              </td>
                              <td className="py-3.5 px-3">
                                <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-900">
                                  <span>{test.securityKey}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopySecurityKey(test.id, test.securityKey)}
                                    aria-label={`Copy security key for ${test.name}`}
                                    className="p-1 rounded hover:bg-slate-200 text-slate-600"
                                  >
                                    {copiedId === test.id ? (
                                      <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              </td>
                              <td className="py-3.5 px-3 text-right text-xs text-slate-700 whitespace-nowrap">
                                {test.totalQuestions} Q · {test.totalMarks} M
                              </td>
                              <td className="py-3.5 px-5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setEditingTest(test)}
                                    aria-label={`Edit ${test.name}`}
                                    className="p-2 text-slate-600 hover:text-[#1E3A5F] hover:bg-slate-100 rounded-lg"
                                    title="Edit & Preview"
                                  >
                                    <Pencil className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedTestId(test.id);
                                      setNav('proctoring');
                                    }}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                                  >
                                    Monitor
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedTestId(test.id);
                                      setNav('results');
                                    }}
                                    className="px-2.5 py-1.5 text-xs font-medium text-[#1E3A5F] hover:bg-[#F2F6FA] rounded-lg"
                                  >
                                    Results
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleTogglePublish(test)}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                                  >
                                    {test.status === 'published' ? 'Close' : 'Publish'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingTestId(test.id)}
                                    aria-label={`Delete ${test.name}`}
                                    className="p-2 text-slate-400 hover:text-[#B91C1C] hover:bg-red-50 rounded-lg"
                                    title="Delete"
                                  >
                                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : nav === 'proctoring' ? (
            /* --- LIVE PROCTORING & HOLD APPROVAL --- */
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Live Proctoring Monitor
                  </h1>
                  <p className="text-sm text-slate-600">
                    Students who switch tabs or lock their screen are held automatically until you
                    grant OK.
                  </p>
                </div>

                <select
                  value={selectedTestId}
                  onChange={(e) => setSelectedTestId(e.target.value)}
                  aria-label="Filter by test"
                  className="px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="all">All Examinations</option>
                  {tests.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                {(
                  [
                    ['all', 'All'],
                    ['held', `On Hold (${heldAttemptsCount})`],
                    ['active', 'Taking Test'],
                    ['waiting', 'Waiting'],
                    ['submitted', 'Submitted'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAttemptFilter(key)}
                    className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                      attemptFilter === key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {filteredAttempts.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    No student attempts match the current filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-5 font-semibold">Student</th>
                          <th className="py-3 px-3 font-semibold">Examination</th>
                          <th className="py-3 px-3 font-semibold">Status</th>
                          <th className="py-3 px-3 font-semibold text-right">Violations</th>
                          <th className="py-3 px-5 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 tabular-nums">
                        {filteredAttempts.map((att) => (
                          <tr
                            key={att.attemptId}
                            className={att.isHeld && att.status === 'in_progress' ? 'bg-red-50/60' : ''}
                          >
                            <td className="py-3.5 px-5">
                              <p className="font-semibold text-slate-900">{att.studentName}</p>
                              <p className="text-xs text-slate-500">
                                {att.studentClass}
                                {att.studentId ? ` · ${att.studentId}` : ''}
                              </p>
                            </td>
                            <td className="py-3.5 px-3 text-xs text-slate-700">{att.testName}</td>
                            <td className="py-3.5 px-3 text-xs">
                              {att.isHeld && att.status === 'in_progress' ? (
                                <div>
                                  <p className="font-semibold text-[#B91C1C]">On Hold</p>
                                  <p className="text-[11px] text-[#991B1B] max-w-[240px]">
                                    {att.holdReason}
                                  </p>
                                </div>
                              ) : att.status === 'submitted' ? (
                                <span className="font-semibold text-[#15803D]">
                                  Submitted ({att.score}/{att.totalMarks})
                                </span>
                              ) : att.status === 'in_progress' ? (
                                <span className="font-semibold text-[#1E3A5F]">In Progress</span>
                              ) : (
                                <span className="font-medium text-[#B45309]">Waiting</span>
                              )}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono font-semibold">
                              <span className={att.violationCount > 0 ? 'text-[#B91C1C]' : 'text-slate-600'}>
                                {att.violationCount}
                              </span>
                            </td>
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                {att.isHeld && att.status === 'in_progress' && (
                                  <button
                                    type="button"
                                    disabled={busyAttemptId === att.attemptId}
                                    onClick={() => handleGrantOk(att)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 rounded-lg transition-colors"
                                  >
                                    <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                                    Grant OK
                                  </button>
                                )}
                                {att.status === 'in_progress' && (
                                  <button
                                    type="button"
                                    disabled={busyAttemptId === att.attemptId}
                                    onClick={() => handleForceSubmit(att)}
                                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                                  >
                                    Force Submit
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={busyAttemptId === att.attemptId}
                                  onClick={() => setConfirmAttemptAction({ kind: 'retake', attempt: att })}
                                  aria-label={`Allow retake for ${att.studentName}`}
                                  title="Reset & allow retake"
                                  className="p-1.5 text-slate-500 hover:text-[#1E3A5F] hover:bg-slate-100 rounded-lg"
                                >
                                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAttemptId === att.attemptId}
                                  onClick={() => setConfirmAttemptAction({ kind: 'delete', attempt: att })}
                                  aria-label={`Delete attempt for ${att.studentName}`}
                                  title="Delete attempt"
                                  className="p-1.5 text-slate-400 hover:text-[#B91C1C] hover:bg-red-50 rounded-lg"
                                >
                                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : (
            /* --- RESULTS & GENERAL SHEET EXPORT --- */
            <div className="space-y-6 print-container">
              <div className="no-print flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Results &amp; General Sheet
                  </h1>
                  <p className="text-sm text-slate-600">
                    Download the complete student score sheet with test metadata in CSV format.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={activeResultsTest?.id || ''}
                    onChange={(e) => setSelectedTestId(e.target.value)}
                    aria-label="Select examination for results"
                    className="px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {tests.length === 0 && <option value="">No tests</option>}
                    {tests.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>

                  {activeResultsTest && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const meta = {
                            instituteName: activeResultsTest.instituteName || institute.name,
                            testName: activeResultsTest.name,
                            startTimestamp: activeResultsTest.test_starting_timestamp,
                            endTimestamp: activeResultsTest.test_ending_timestamp,
                            durationMinutes: activeResultsTest.duration_minutes,
                            totalQuestions: activeResultsTest.totalQuestions,
                            totalMarks: activeResultsTest.totalMarks,
                            securityKey: activeResultsTest.securityKey,
                          };
                          const testAtts = attempts.filter((a) => a.testId === activeResultsTest.id);
                          const { blob, filename } = generateOverallResultsPdf(meta, testAtts);
                          triggerBlobDownload(blob, filename);
                          showFeedback(`Downloaded ${filename}`);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" aria-hidden="true" />
                        Overall PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const meta = {
                            instituteName: activeResultsTest.instituteName || institute.name,
                            testName: activeResultsTest.name,
                            startTimestamp: activeResultsTest.test_starting_timestamp,
                            endTimestamp: activeResultsTest.test_ending_timestamp,
                            durationMinutes: activeResultsTest.duration_minutes,
                            totalQuestions: activeResultsTest.totalQuestions,
                            totalMarks: activeResultsTest.totalMarks,
                            securityKey: activeResultsTest.securityKey,
                          };
                          const testAtts = attempts.filter((a) => a.testId === activeResultsTest.id);
                          setSharePayload({
                            title: 'Send Overall Results to WhatsApp',
                            message: buildWhatsAppOverallMessage(meta, testAtts),
                            buildPdf: () => generateOverallResultsPdf(meta, testAtts),
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg whitespace-nowrap"
                      >
                        <MessageCircle className="w-4 h-4" aria-hidden="true" />
                        WhatsApp PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadCsv(activeResultsTest)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                      >
                        <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                      >
                        <Printer className="w-4 h-4" aria-hidden="true" />
                        Print
                      </button>
                    </>
                  )}
                </div>
              </div>

              {activeResultsTest ? (
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-5 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-xs text-slate-500">{institute.name}</p>
                      <h2 className="font-display text-xl font-bold text-slate-900">
                        {activeResultsTest.name}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">
                        {formatDateTime(activeResultsTest.test_starting_timestamp)} ·{' '}
                        {activeResultsTest.duration_minutes} min · {activeResultsTest.totalQuestions}{' '}
                        questions · {activeResultsTest.totalMarks} marks · Key:{' '}
                        <span className="font-mono">{activeResultsTest.securityKey}</span>
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="text-xs text-slate-500">Submitted</p>
                      <p className="font-display text-2xl font-bold text-slate-900">
                        {rankedResults.length}
                      </p>
                    </div>
                  </div>

                  {rankedResults.length === 0 ? (
                    <div className="p-10 text-center text-sm text-slate-500">
                      No submitted scorecards yet for this examination.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left border-collapse">
                        <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="py-3 px-4 font-semibold">Rank</th>
                            <th className="py-3 px-4 font-semibold">Student</th>
                            <th className="py-3 px-3 font-semibold">Class</th>
                            <th className="py-3 px-3 font-semibold">Roll / ID</th>
                            <th className="py-3 px-3 font-semibold text-right">Score</th>
                            <th className="py-3 px-3 font-semibold text-right">%</th>
                            <th className="py-3 px-3 font-semibold text-right">C / W / S</th>
                            <th className="py-3 px-3 font-semibold text-right">Holds</th>
                            <th className="py-3 px-4 font-semibold text-right">Submitted</th>
                            <th className="no-print py-3 px-4 font-semibold text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 tabular-nums">
                          {rankedResults.map((r, idx) => {
                            const meta = {
                              instituteName: activeResultsTest.instituteName || institute.name,
                              testName: activeResultsTest.name,
                              startTimestamp: activeResultsTest.test_starting_timestamp,
                              endTimestamp: activeResultsTest.test_ending_timestamp,
                              durationMinutes: activeResultsTest.duration_minutes,
                              totalQuestions: activeResultsTest.totalQuestions,
                              totalMarks: activeResultsTest.totalMarks,
                              securityKey: activeResultsTest.securityKey,
                            };
                            return (
                              <tr key={r.attemptId}>
                                <td className="py-3 px-4 font-mono font-semibold text-slate-700">
                                  {idx + 1}
                                </td>
                                <td className="py-3 px-4 font-semibold text-slate-900">
                                  {r.studentName}
                                </td>
                                <td className="py-3 px-3 text-slate-600">{r.studentClass}</td>
                                <td className="py-3 px-3 font-mono text-xs text-slate-500">
                                  {r.studentId || '—'}
                                </td>
                                <td className="py-3 px-3 text-right font-semibold text-[#1E3A5F]">
                                  {r.score} / {r.totalMarks}
                                </td>
                                <td className="py-3 px-3 text-right text-slate-700">
                                  {r.percentage}%
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-xs text-slate-600">
                                  <span className="text-[#15803D]">{r.correctCount}</span>/
                                  <span className="text-[#B91C1C]">{r.wrongCount}</span>/
                                  <span>{r.skippedCount}</span>
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-xs">
                                  {r.violationCount}
                                </td>
                                <td className="py-3 px-4 text-right text-xs text-slate-500 whitespace-nowrap">
                                  {formatDateTime(r.submittedAt)}
                                </td>
                                <td className="no-print py-3 px-4 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const { blob, filename } = generateStudentScorecardPdf(meta, r);
                                        triggerBlobDownload(blob, filename);
                                        showFeedback(`Downloaded ${r.studentName}'s scorecard PDF.`);
                                      }}
                                      aria-label={`Download PDF for ${r.studentName}`}
                                      title="Download student PDF"
                                      className="p-1.5 text-slate-600 hover:text-[#1E3A5F] hover:bg-slate-100 rounded-lg"
                                    >
                                      <Download className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSharePayload({
                                          title: `Send ${r.studentName}'s Scorecard`,
                                          message: buildWhatsAppScorecardMessage(meta, r),
                                          buildPdf: () => generateStudentScorecardPdf(meta, r),
                                        })
                                      }
                                      aria-label={`Send ${r.studentName}'s PDF to WhatsApp`}
                                      title="Send PDF to WhatsApp"
                                      className="p-1.5 text-[#15803D] hover:bg-emerald-50 rounded-lg"
                                    >
                                      <MessageCircle className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAttemptAction({ kind: 'retake', attempt: r })
                                      }
                                      aria-label={`Allow retake for ${r.studentName}`}
                                      title="Reset & allow retake"
                                      className="p-1.5 text-slate-500 hover:text-[#1E3A5F] hover:bg-slate-100 rounded-lg"
                                    >
                                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAttemptAction({ kind: 'delete', attempt: r })
                                      }
                                      aria-label={`Delete result for ${r.studentName}`}
                                      title="Delete result"
                                      className="p-1.5 text-slate-400 hover:text-[#B91C1C] hover:bg-red-50 rounded-lg"
                                    >
                                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  Create a test first to collect results and export sheets.
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Delete Confirmation Dialog */}
      {deletingTestId && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 shadow-xl">
            <h2 className="font-display text-lg font-bold text-slate-900 mb-2">Delete Test?</h2>
            <p className="text-sm text-slate-600 mb-5">
              This removes the test paper, schedule entry, and security key immediately.
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingTestId(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = tests.find((t) => t.id === deletingTestId);
                  if (target) handleDeleteTest(target);
                }}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-lg"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete / Retake Student Attempt Confirmation */}
      {confirmAttemptAction && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 shadow-xl">
            <h2 className="font-display text-lg font-bold text-slate-900 mb-2">
              {confirmAttemptAction.kind === 'retake'
                ? `Allow Retake for ${confirmAttemptAction.attempt.studentName}?`
                : `Delete ${confirmAttemptAction.attempt.studentName}'s Attempt?`}
            </h2>
            <p className="text-sm text-slate-600 mb-5">
              {confirmAttemptAction.kind === 'retake'
                ? 'This clears previous answers, score, and violations so the student can immediately retake the exam.'
                : 'This permanently removes this student attempt and scorecard from Firebase.'}
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmAttemptAction(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { kind, attempt } = confirmAttemptAction;
                  setConfirmAttemptAction(null);
                  setBusyAttemptId(attempt.attemptId);
                  try {
                    if (kind === 'retake') {
                      await adminResetAttemptForRetake(attempt);
                      showFeedback(`${attempt.studentName} can now retake the test.`);
                    } else {
                      await deleteStudentAttempt(attempt.attemptId);
                      showFeedback(`Deleted attempt for ${attempt.studentName}.`);
                    }
                  } finally {
                    setBusyAttemptId(null);
                  }
                }}
                className={`px-4 py-2 text-sm font-semibold text-white rounded-lg ${
                  confirmAttemptAction.kind === 'retake'
                    ? 'bg-[#1E3A5F] hover:bg-[#162C49]'
                    : 'bg-[#B91C1C] hover:bg-[#991B1B]'
                }`}
              >
                {confirmAttemptAction.kind === 'retake' ? 'Reset for Retake' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {sharePayload && (
        <WhatsAppShareModal
          title={sharePayload.title}
          message={sharePayload.message}
          buildPdf={sharePayload.buildPdf}
          onClose={() => setSharePayload(null)}
        />
      )}
    </div>
  );
}
