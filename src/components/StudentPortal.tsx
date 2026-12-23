import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  KeyRound,
  MoreVertical,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { InstituteLogo } from './InstituteLogo';
import type { AttemptRecord, ExamPaperRecord, TestScheduleRecord } from '../utils/examSchema';
import {
  createStudentAttempt,
  fetchExamPaperByKey,
  fetchPublishedSchedules,
} from '../services/firestoreService';
import { generateSafeId } from '../utils/examSchema';
import { formatClock, formatDateTime, getTestWindowState, pickFeaturedTest } from '../utils/scoring';

const CLASS_OPTIONS = [
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'Class 11',
  'Class 12',
  'Undergraduate',
  'Postgraduate',
  'Competitive Batch',
  'Other',
];

interface StudentPortalProps {
  isAdminSignedIn: boolean;
  adminDisplayName?: string;
  onAdminLoginClick: () => void;
  onAdminDashboardClick: () => void;
  onAdminSignOut: () => void;
  onStudentJoined: (paper: ExamPaperRecord, attempt: AttemptRecord) => void;
}

export function StudentPortal({
  isAdminSignedIn,
  adminDisplayName,
  onAdminLoginClick,
  onAdminDashboardClick,
  onAdminSignOut,
  onStudentJoined,
}: StudentPortalProps) {
  const [schedules, setSchedules] = useState<TestScheduleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Hidden 3-dot menu
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Join modal flow: null -> 'key' -> 'details'
  const [joinStep, setJoinStep] = useState<null | 'key' | 'details'>(null);
  const [securityKeyInput, setSecurityKeyInput] = useState('');
  const [keyError, setKeyError] = useState('');
  const [verifyingKey, setVerifyingKey] = useState(false);
  const [verifiedPaper, setVerifiedPaper] = useState<ExamPaperRecord | null>(null);
  const [verifiedKey, setVerifiedKey] = useState('');

  // Student details
  const [studentName, setStudentName] = useState('');
  const [studentClass, setStudentClass] = useState('Class 10');
  const [customClass, setCustomClass] = useState('');
  const [studentId, setStudentId] = useState('');
  const [detailsError, setDetailsError] = useState('');
  const [joining, setJoining] = useState(false);

  const loadSchedules = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const list = await fetchPublishedSchedules();
      setSchedules(list);
    } catch {
      setLoadError('Unable to load scheduled tests. Please check your connection and retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSchedules();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const featured = pickFeaturedTest(schedules, nowSec);
  const instituteName = featured?.test.instituteName || 'ProctorDesk';
  const instituteLogoUrl = featured?.test.instituteLogoUrl || '';

  const openJoinModal = () => {
    setSecurityKeyInput('');
    setKeyError('');
    setDetailsError('');
    setVerifiedPaper(null);
    setVerifiedKey('');
    setJoinStep('key');
  };

  const closeModal = () => {
    if (verifyingKey || joining) return;
    setJoinStep(null);
    setKeyError('');
    setDetailsError('');
  };

  const handleVerifyKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = securityKeyInput.trim().toUpperCase();
    if (!cleaned) {
      setKeyError('Please enter the test security key provided by your administrator.');
      return;
    }
    setVerifyingKey(true);
    setKeyError('');
    try {
      const paper = await fetchExamPaperByKey(cleaned);
      if (!paper) {
        setKeyError('Invalid security key. Please double-check with your administrator.');
        return;
      }
      const state = getTestWindowState(paper.test_starting_timestamp, paper.test_ending_timestamp, Math.floor(Date.now() / 1000));
      if (state === 'ended' || paper.status === 'ended') {
        setKeyError('This examination window has already ended.');
        return;
      }
      setVerifiedPaper(paper);
      setVerifiedKey(cleaned);
      setJoinStep('details');
    } catch {
      setKeyError('Could not verify security key right now. Please try again.');
    } finally {
      setVerifyingKey(false);
    }
  };

  const handleStudentJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedPaper) return;
    const cleanName = studentName.trim();
    const effectiveClass = studentClass === 'Other' ? customClass.trim() : studentClass;
    const cleanId = studentId.trim();

    if (cleanName.length < 2) {
      setDetailsError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!effectiveClass) {
      setDetailsError('Please select or enter your class.');
      return;
    }

    setJoining(true);
    setDetailsError('');
    try {
      const currentSec = Math.floor(Date.now() / 1000);
      const winState = getTestWindowState(
        verifiedPaper.test_starting_timestamp,
        verifiedPaper.test_ending_timestamp,
        currentSec
      );
      if (winState === 'ended') {
        setDetailsError('This examination window has already ended.');
        setJoining(false);
        return;
      }

      const attemptId = generateSafeId('att');
      const initialStatus = winState === 'upcoming' ? 'waiting' : 'instructions';
      const newAttempt: Omit<AttemptRecord, 'createdAt' | 'updatedAt'> = {
        attemptId,
        testId: verifiedPaper.testId,
        securityKey: verifiedKey,
        adminUid: verifiedPaper.adminUid,
        testName: verifiedPaper.name,
        studentName: cleanName.slice(0, 120),
        studentClass: effectiveClass.slice(0, 80),
        studentId: cleanId.slice(0, 80),
        status: initialStatus,
        isHeld: false,
        holdReason: '',
        violationCount: 0,
        resumeCount: 0,
        lastViolationAt: 0,
        startedAt: 0,
        endsAt: 0,
        submittedAt: 0,
        submissionReason: '',
        answers: {},
        sectionElapsedSeconds: {},
        score: 0,
        totalMarks: verifiedPaper.totalMarks,
        percentage: 0,
        accuracy: 0,
        correctCount: 0,
        wrongCount: 0,
        skippedCount: 0,
        sectionScores: [],
      };

      await createStudentAttempt(newAttempt);
      onStudentJoined(verifiedPaper, newAttempt as AttemptRecord);
    } catch {
      setDetailsError('Unable to register your exam session. Please retry.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#0F172A] flex flex-col">
      {/* Top Bar Contract: Institute Wordmark left, subtle 3-dot Admin menu right */}
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <InstituteLogo logoUrl={instituteLogoUrl} name={instituteName} size="sm" />
            <span className="font-display font-semibold text-base sm:text-lg tracking-tight text-slate-900 truncate">
              {instituteName}
            </span>
          </div>

          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="More options"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            >
              <MoreVertical className="w-5 h-5" aria-hidden="true" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Account options"
                className={`absolute right-0 mt-2 ${isAdminSignedIn ? 'w-56' : 'w-44'} bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-40`}
              >
                {isAdminSignedIn ? (
                  <>
                    <div className="px-4 py-2 border-b border-slate-100">
                      <p className="text-xs text-slate-500">Signed in as</p>
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {adminDisplayName || 'Administrator'}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onAdminDashboardClick();
                      }}
                      className="w-full text-left px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      Admin Dashboard
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onAdminSignOut();
                      }}
                      className="w-full text-left px-4 py-2.5 text-sm text-[#B91C1C] hover:bg-red-50 transition-colors whitespace-nowrap"
                    >
                      Sign Out
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onAdminLoginClick();
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    Admin Login
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Split Editorial Portal */}
      <main className="flex-1 flex items-center justify-center p-3.5 sm:p-8 lg:p-12">
        <div className="w-full max-w-[1160px] grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden items-stretch">
          {/* Left architectural visual */}
          <div className="hidden lg:block lg:col-span-5 relative bg-slate-900 min-h-[540px]">
            <img
              src="/src/assets/images/exam_hall_editorial_1798015637786.jpg"
              alt="Sunlit modern examination hall"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#10243C]/85 via-[#10243C]/25 to-transparent" />
            <div className="absolute bottom-8 left-8 right-8 text-white">
              <p className="text-xs font-medium tracking-wide text-slate-200 mb-2">
                Focused Assessment Environment
              </p>
              <h2 className="font-display text-2xl font-semibold leading-snug text-balance">
                Scheduled tests, live monitoring, and instant scorecards.
              </h2>
            </div>
          </div>

          {/* Right Student Entry Panel */}
          <div className="lg:col-span-7 p-5 sm:p-10 lg:p-12 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-3">
                Student Examination Portal
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance mb-4">
                Enter your scheduled test
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-[54ch] mb-8">
                Tests open strictly at their scheduled time. Keep the security key from your
                administrator ready to verify your entry and begin.
              </p>

              {/* Dynamic Test Status Block */}
              {loading ? (
                <div className="border border-slate-200 rounded-xl p-6 bg-slate-50 animate-pulse space-y-3">
                  <div className="h-4 w-32 bg-slate-200 rounded" />
                  <div className="h-6 w-2/3 bg-slate-200 rounded" />
                  <div className="h-4 w-full bg-slate-200 rounded" />
                  <div className="h-11 w-40 bg-slate-200 rounded-lg mt-4" />
                </div>
              ) : loadError ? (
                <div className="border border-red-200 bg-red-50 rounded-xl p-6">
                  <p className="text-sm font-medium text-[#B91C1C] mb-3">{loadError}</p>
                  <button
                    type="button"
                    onClick={loadSchedules}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    Retry
                  </button>
                </div>
              ) : !featured ? (
                <div className="border border-slate-200 bg-slate-50 rounded-xl p-5 sm:p-7">
                  <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                    <div className="w-11 h-11 rounded-lg bg-slate-200/80 text-slate-600 flex items-center justify-center shrink-0">
                      <CalendarClock className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-display text-xl font-semibold text-slate-900 mb-1">
                        No test scheduled right now
                      </h2>
                      <p className="text-sm text-slate-600 leading-relaxed mb-5">
                        There are currently no ongoing or upcoming examinations published. Please check
                        back when your institute schedules the next session.
                      </p>
                      <button
                        type="button"
                        onClick={loadSchedules}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                      >
                        <RefreshCw className="w-4 h-4" aria-hidden="true" />
                        Check Again
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl p-6 sm:p-7 bg-[#FAFBFC]">
                  <div className="flex items-center justify-between gap-4 mb-3">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      {featured.state === 'ongoing' ? (
                        <span className="inline-flex items-center gap-1.5 text-[#15803D]">
                          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                          Ongoing Examination
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[#B45309]">
                          <Clock className="w-4 h-4" aria-hidden="true" />
                          Upcoming Examination
                        </span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {featured.test.duration_minutes} min
                    </span>
                  </div>

                  <h2 className="font-display text-2xl font-bold text-slate-900 mb-2 text-balance">
                    {featured.test.name}
                  </h2>
                  {featured.test.description && (
                    <p className="text-sm text-slate-600 leading-relaxed mb-5">
                      {featured.test.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pb-5 mb-5 border-b border-slate-200 tabular-nums">
                    <span>{featured.test.totalQuestions} questions</span>
                    <span aria-hidden="true">·</span>
                    <span>{featured.test.totalMarks} total marks</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {featured.state === 'ongoing'
                        ? `Closes ${formatDateTime(featured.test.test_ending_timestamp)}`
                        : `Starts ${formatDateTime(featured.test.test_starting_timestamp)}`}
                    </span>
                  </div>

                  {featured.state === 'upcoming' && (
                    <div className="flex items-center justify-between bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 mb-5">
                      <span className="text-sm font-medium text-[#92400E]">Opens in</span>
                      <span className="font-mono tabular-nums text-lg font-semibold text-[#B45309]">
                        {formatClock(featured.test.test_starting_timestamp - nowSec)}
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={openJoinModal}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors whitespace-nowrap"
                  >
                    {featured.state === 'ongoing' ? 'Start Test' : 'Join Waiting Room'}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* List additional published sessions if more than 1 */}
              {!loading && schedules.length > 1 && (
                <div className="mt-6">
                  <p className="text-xs font-medium text-slate-500 mb-2">Other Scheduled Sessions</p>
                  <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
                    {schedules
                      .filter((s) => s.testId !== featured?.test.testId)
                      .map((s) => {
                        const state = getTestWindowState(s.test_starting_timestamp, s.test_ending_timestamp, nowSec);
                        if (state === 'ended') return null;
                        return (
                          <div key={s.testId} className="py-3 flex items-center justify-between gap-4">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 truncate">{s.name}</p>
                              <p className="text-xs text-slate-500 tabular-nums">
                                {state === 'ongoing' ? 'Ongoing' : `Starts ${formatDateTime(s.test_starting_timestamp)}`}
                                {' · '}
                                {s.duration_minutes} min
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={openJoinModal}
                              className="text-xs font-semibold text-[#1E3A5F] hover:underline whitespace-nowrap shrink-0"
                            >
                              Enter Key
                            </button>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-8 pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
              <span className="inline-flex items-start sm:items-center gap-1.5 leading-snug">
                <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                Tab-switch &amp; screen lock monitoring active during exams
              </span>
              <button
                type="button"
                onClick={openJoinModal}
                className="text-[#1E3A5F] hover:underline font-medium whitespace-nowrap"
              >
                Have a security key? Enter here
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Key & Student Details Modal */}
      {joinStep && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {joinStep === 'key' ? (
                  <KeyRound className="w-5 h-5 text-[#1E3A5F]" aria-hidden="true" />
                ) : (
                  <UserCheck className="w-5 h-5 text-[#1E3A5F]" aria-hidden="true" />
                )}
                <h2 id="join-modal-title" className="font-display text-lg font-semibold text-slate-900">
                  {joinStep === 'key' ? 'Enter Security Key' : 'Student Details'}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {joinStep === 'key' ? (
              <form onSubmit={handleVerifyKey} className="p-6 space-y-5">
                <p className="text-sm text-slate-600 leading-relaxed">
                  Enter the unique security key shared by your institute administrator to unlock the
                  registration form.
                </p>

                <div>
                  <label
                    htmlFor="security-key-input"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Security Key
                  </label>
                  <input
                    id="security-key-input"
                    type="text"
                    value={securityKeyInput}
                    onChange={(e) => {
                      setSecurityKeyInput(e.target.value.toUpperCase());
                      if (keyError) setKeyError('');
                    }}
                    placeholder="EXM-XXXX-XXXX"
                    autoComplete="off"
                    autoFocus
                    className="w-full px-4 py-3 text-base font-mono tracking-wider uppercase bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15 outline-none transition-colors"
                  />
                  {keyError && (
                    <p role="alert" className="mt-2 text-sm text-[#B91C1C]">
                      {keyError}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={verifyingKey}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {verifyingKey ? 'Verifying…' : 'Verify Key'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleStudentJoinSubmit} className="p-6 space-y-4">
                {verifiedPaper && (
                  <div className="pb-4 border-b border-slate-100">
                    <p className="text-xs font-medium text-[#15803D] mb-0.5">Key Verified</p>
                    <p className="text-sm font-semibold text-slate-900">{verifiedPaper.name}</p>
                    <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                      {verifiedPaper.duration_minutes} min · {verifiedPaper.totalQuestions} questions ·{' '}
                      {verifiedPaper.totalMarks} marks
                    </p>
                  </div>
                )}

                <div>
                  <label htmlFor="student-name" className="block text-sm font-medium text-slate-800 mb-1">
                    Full Name <span className="text-[#B91C1C]">*</span>
                  </label>
                  <input
                    id="student-name"
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Enter your full name"
                    autoFocus
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15 outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="student-class" className="block text-sm font-medium text-slate-800 mb-1">
                    Class / Group <span className="text-[#B91C1C]">*</span>
                  </label>
                  <select
                    id="student-class"
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15 outline-none"
                  >
                    {CLASS_OPTIONS.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>

                {studentClass === 'Other' && (
                  <div>
                    <label htmlFor="custom-class" className="block text-sm font-medium text-slate-800 mb-1">
                      Specify Class / Batch <span className="text-[#B91C1C]">*</span>
                    </label>
                    <input
                      id="custom-class"
                      type="text"
                      required
                      value={customClass}
                      onChange={(e) => setCustomClass(e.target.value)}
                      placeholder="e.g., Diploma Year 2 or Batch B"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15 outline-none"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="student-id" className="block text-sm font-medium text-slate-800 mb-1">
                    Student ID <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    id="student-id"
                    type="text"
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                    placeholder="Roll number or institute ID"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15 outline-none"
                  />
                </div>

                {detailsError && (
                  <p role="alert" className="text-sm text-[#B91C1C]">
                    {detailsError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setJoinStep('key')}
                    className="px-3 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={joining}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {joining ? 'Entering…' : 'Continue'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
