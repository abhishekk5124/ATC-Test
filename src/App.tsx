import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StudentPortal } from './components/StudentPortal';
import { StudentExamFlow } from './components/StudentExamFlow';
import { AdminOnboarding } from './components/AdminOnboarding';
import { AdminDashboard } from './components/AdminDashboard';
import {
  ensureAdminProfile,
  fetchAttemptById,
  fetchExamPaperByKey,
  getInstituteProfile,
  saveInstituteProfile,
} from './services/firestoreService';
import type { AttemptRecord, ExamPaperRecord, InstituteProfile } from './utils/examSchema';

const SESSION_STORAGE_KEY = 'proctordesk_active_session_v1';

interface SavedStudentSession {
  attemptId: string;
  securityKey: string;
}

type AppView = 'portal' | 'student_exam' | 'admin';

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [institute, setInstitute] = useState<InstituteProfile | null>(null);
  const [loadingInstitute, setLoadingInstitute] = useState(false);

  const [view, setView] = useState<AppView>('portal');
  const [authError, setAuthError] = useState('');

  // Active student exam session
  const [activePaper, setActivePaper] = useState<ExamPaperRecord | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<AttemptRecord | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);

  // Listen to Google Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAdminUser(user);
      setAuthReady(true);
      if (user) {
        setLoadingInstitute(true);
        try {
          await ensureAdminProfile(
            user.uid,
            user.email || '',
            user.displayName || 'Administrator'
          );
          const profile = await getInstituteProfile(user.uid);
          setInstitute(profile);
        } catch (err) {
          console.error('Failed to load admin profile:', err);
        } finally {
          setLoadingInstitute(false);
        }
      } else {
        setInstitute(null);
      }
    });
    return unsub;
  }, []);

  // Restore active student session across refresh (prevents escaping an anti-cheat hold)
  useEffect(() => {
    const restore = async () => {
      try {
        const raw = localStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as SavedStudentSession;
        if (!saved?.attemptId || !saved?.securityKey) return;
        const [attempt, paper] = await Promise.all([
          fetchAttemptById(saved.attemptId),
          fetchExamPaperByKey(saved.securityKey),
        ]);
        if (attempt && paper && attempt.status !== 'submitted') {
          setActiveAttempt(attempt);
          setActivePaper(paper);
          setView('student_exam');
        } else {
          localStorage.removeItem(SESSION_STORAGE_KEY);
        }
      } catch {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      } finally {
        setRestoringSession(false);
      }
    };
    restore();
  }, []);

  const handleAdminGoogleLogin = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
      setView('admin');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Google sign-in could not be completed. Please try again.');
      }
    }
  };

  const handleAdminSignOut = async () => {
    await signOut(auth);
    setView('portal');
  };

  const handleSaveInstitute = async (name: string, logoUrl: string) => {
    if (!adminUser) return;
    const saved = await saveInstituteProfile(adminUser.uid, name, logoUrl, Boolean(institute));
    setInstitute(saved);
  };

  const handleStudentJoined = (paper: ExamPaperRecord, attempt: AttemptRecord) => {
    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ attemptId: attempt.attemptId, securityKey: attempt.securityKey })
    );
    setActivePaper(paper);
    setActiveAttempt(attempt);
    setView('student_exam');
  };

  const handleExitStudentExam = () => {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    setActivePaper(null);
    setActiveAttempt(null);
    setView('portal');
  };

  if (!authReady || restoringSession) {
    return (
      <div className="min-h-screen bg-[#F8F9FB] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-[#1E3A5F] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">Loading examination portal…</p>
        </div>
      </div>
    );
  }

  if (view === 'student_exam' && activePaper && activeAttempt) {
    return (
      <StudentExamFlow
        paper={activePaper}
        initialAttempt={activeAttempt}
        onExitToPortal={handleExitStudentExam}
      />
    );
  }

  if (view === 'admin' && adminUser) {
    if (loadingInstitute) {
      return (
        <div className="min-h-screen bg-[#F8F9FB] flex items-center justify-center p-6">
          <p className="text-sm text-slate-600">Loading institute dashboard…</p>
        </div>
      );
    }

    if (!institute) {
      return (
        <AdminOnboarding
          adminEmail={adminUser.email || undefined}
          onSave={handleSaveInstitute}
          onCancel={() => setView('portal')}
        />
      );
    }

    return (
      <AdminDashboard
        adminUid={adminUser.uid}
        adminEmail={adminUser.email || ''}
        institute={institute}
        onUpdateInstitute={handleSaveInstitute}
        onOpenStudentPortal={() => setView('portal')}
        onSignOut={handleAdminSignOut}
      />
    );
  }

  return (
    <>
      {authError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 bg-red-50 border border-red-200 text-[#B91C1C] text-sm px-4 py-3 rounded-xl shadow-lg flex items-center gap-3"
        >
          <span>{authError}</span>
          <button
            type="button"
            onClick={() => setAuthError('')}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}
      <StudentPortal
        isAdminSignedIn={Boolean(adminUser)}
        adminDisplayName={adminUser?.displayName || adminUser?.email || undefined}
        onAdminLoginClick={handleAdminGoogleLogin}
        onAdminDashboardClick={() => setView('admin')}
        onAdminSignOut={handleAdminSignOut}
        onStudentJoined={handleStudentJoined}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
