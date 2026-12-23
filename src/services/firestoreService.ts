import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  splitTestForFirestore,
  type AttemptRecord,
  type ExamPaperRecord,
  type ExamSolutionRecord,
  type ExamTestRecord,
  type InstituteProfile,
  type QuestionAnswerState,
  type SectionScoreSummary,
  type TestScheduleRecord,
} from '../utils/examSchema';

export async function ensureAdminProfile(uid: string, email: string, displayName: string): Promise<void> {
  const path = `admins/${uid}`;
  try {
    const ref = doc(db, 'admins', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        email: email.slice(0, 200),
        displayName: (displayName || email.split('@')[0] || 'Admin').slice(0, 120),
        role: 'admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email: email.slice(0, 200),
        displayName: (displayName || email.split('@')[0] || 'Admin').slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function getInstituteProfile(uid: string): Promise<InstituteProfile | null> {
  const path = `institutes/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', uid));
    return snap.exists() ? (snap.data() as InstituteProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveInstituteProfile(
  uid: string,
  name: string,
  logoUrl: string,
  isExisting: boolean
): Promise<InstituteProfile> {
  const path = `institutes/${uid}`;
  try {
    const ref = doc(db, 'institutes', uid);
    const cleanName = name.trim().slice(0, 160);
    const cleanLogo = logoUrl.trim().slice(0, 1000);
    if (isExisting) {
      await updateDoc(ref, {
        name: cleanName,
        logoUrl: cleanLogo,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerUid: uid,
        name: cleanName,
        logoUrl: cleanLogo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ownerUid: uid, name: cleanName, logoUrl: cleanLogo };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchPublishedSchedules(): Promise<TestScheduleRecord[]> {
  const path = 'testSchedule';
  try {
    const q = query(collection(db, path), where('status', '==', 'published'), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TestScheduleRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAdminTests(adminUid: string): Promise<ExamTestRecord[]> {
  const path = 'tests';
  try {
    const q = query(collection(db, path), where('adminUid', '==', adminUid), limit(50));
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as ExamTestRecord);
    return rows.sort((a, b) => b.test_starting_timestamp - a.test_starting_timestamp);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveExamTest(
  test: ExamTestRecord,
  isNew: boolean,
  previousSecurityKey?: string
): Promise<void> {
  const path = `tests/${test.id}`;
  try {
    const batch = writeBatch(db);
    const testRef = doc(db, 'tests', test.id);
    const basePayload = {
      id: test.id,
      adminUid: test.adminUid,
      instituteName: test.instituteName.slice(0, 160),
      instituteLogoUrl: test.instituteLogoUrl.slice(0, 1000),
      name: test.name.slice(0, 200),
      description: test.description.slice(0, 2000),
      instructions: test.instructions.slice(0, 10000),
      test_starting_timestamp: Math.floor(test.test_starting_timestamp),
      test_ending_timestamp: Math.floor(test.test_ending_timestamp),
      duration_minutes: Math.floor(test.duration_minutes),
      securityKey: test.securityKey,
      status: test.status,
      totalQuestions: Math.floor(test.totalQuestions),
      totalMarks: Number(test.totalMarks),
      sections: test.sections,
      updatedAt: serverTimestamp(),
    };

    if (isNew) {
      batch.set(testRef, {
        ...basePayload,
        createdAt: serverTimestamp(),
      });
    } else {
      const { id: _id, adminUid: _admin, ...updates } = basePayload;
      batch.update(testRef, updates);
    }

    const scheduleRef = doc(db, 'testSchedule', test.id);
    const paperRef = doc(db, 'examPapers', test.securityKey);
    const solutionsRef = doc(db, 'examSolutions', test.securityKey);

    if (test.status === 'published' || test.status === 'ended') {
      const { publicSchedule, examPaper, examSolutions } = splitTestForFirestore(test);
      batch.set(scheduleRef, {
        ...publicSchedule,
        updatedAt: serverTimestamp(),
      });
      batch.set(paperRef, {
        ...examPaper,
        updatedAt: serverTimestamp(),
      });
      batch.set(solutionsRef, {
        ...examSolutions,
        updatedAt: serverTimestamp(),
      });
    } else if (!isNew) {
      batch.delete(scheduleRef);
      if (previousSecurityKey) {
        batch.delete(doc(db, 'examPapers', previousSecurityKey));
        batch.delete(doc(db, 'examSolutions', previousSecurityKey));
      }
      batch.delete(paperRef);
      batch.delete(solutionsRef);
    }

    // If security key was regenerated, remove old key-gated copies
    if (previousSecurityKey && previousSecurityKey !== test.securityKey) {
      batch.delete(doc(db, 'examPapers', previousSecurityKey));
      batch.delete(doc(db, 'examSolutions', previousSecurityKey));
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteExamTest(test: ExamTestRecord): Promise<void> {
  const path = `tests/${test.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'tests', test.id));
    batch.delete(doc(db, 'testSchedule', test.id));
    batch.delete(doc(db, 'examPapers', test.securityKey));
    batch.delete(doc(db, 'examSolutions', test.securityKey));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchExamPaperByKey(securityKey: string): Promise<ExamPaperRecord | null> {
  const cleanKey = securityKey.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{4,64}$/.test(cleanKey)) {
    return null;
  }
  const path = `examPapers/${cleanKey}`;
  try {
    const snap = await getDoc(doc(db, 'examPapers', cleanKey));
    if (!snap.exists()) return null;
    return snap.data() as ExamPaperRecord;
  } catch (err) {
    // Missing/unmatched security key surfaces permission error when status != published
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
      return null;
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchExamSolutionsByKey(securityKey: string): Promise<ExamSolutionRecord | null> {
  const cleanKey = securityKey.trim().toUpperCase();
  const path = `examSolutions/${cleanKey}`;
  try {
    const snap = await getDoc(doc(db, 'examSolutions', cleanKey));
    return snap.exists() ? (snap.data() as ExamSolutionRecord) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createStudentAttempt(attempt: Omit<AttemptRecord, 'createdAt' | 'updatedAt'>): Promise<void> {
  const path = `attempts/${attempt.attemptId}`;
  try {
    await setDoc(doc(db, 'attempts', attempt.attemptId), {
      ...attempt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchAttemptById(attemptId: string): Promise<AttemptRecord | null> {
  const path = `attempts/${attemptId}`;
  try {
    const snap = await getDoc(doc(db, 'attempts', attemptId));
    return snap.exists() ? (snap.data() as AttemptRecord) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function subscribeToAttempt(
  attemptId: string,
  onData: (attempt: AttemptRecord | null) => void
): Unsubscribe {
  const path = `attempts/${attemptId}`;
  return onSnapshot(
    doc(db, 'attempts', attemptId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as AttemptRecord) : null);
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

export function subscribeToAdminAttempts(
  adminUid: string,
  testId: string | null,
  onData: (attempts: AttemptRecord[]) => void
): Unsubscribe {
  const path = 'attempts';
  const q = query(collection(db, path), where('adminUid', '==', adminUid), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      let list = snap.docs.map((d) => d.data() as AttemptRecord);
      if (testId) {
        list = list.filter((a) => a.testId === testId);
      }
      onData(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function updateStudentProgress(
  attemptId: string,
  payload: {
    status?: 'waiting' | 'instructions' | 'in_progress';
    startedAt?: number;
    endsAt?: number;
    answers?: Record<string, QuestionAnswerState>;
    sectionElapsedSeconds?: Record<string, number>;
  }
): Promise<void> {
  const path = `attempts/${attemptId}`;
  try {
    await updateDoc(doc(db, 'attempts', attemptId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function triggerAttemptHold(
  attemptId: string,
  holdReason: string,
  nextViolationCount: number,
  answers: Record<string, QuestionAnswerState>,
  sectionElapsedSeconds: Record<string, number>
): Promise<void> {
  const path = `attempts/${attemptId}`;
  try {
    await updateDoc(doc(db, 'attempts', attemptId), {
      isHeld: true,
      holdReason: holdReason.slice(0, 240),
      violationCount: Math.floor(nextViolationCount),
      lastViolationAt: Math.floor(Date.now() / 1000),
      answers,
      sectionElapsedSeconds,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function submitStudentAttempt(
  attemptId: string,
  submissionReason: string,
  answers: Record<string, QuestionAnswerState>,
  sectionElapsedSeconds: Record<string, number>,
  scoreData: {
    score: number;
    totalMarks: number;
    percentage: number;
    accuracy: number;
    correctCount: number;
    wrongCount: number;
    skippedCount: number;
    sectionScores: SectionScoreSummary[];
  }
): Promise<void> {
  const path = `attempts/${attemptId}`;
  try {
    await updateDoc(doc(db, 'attempts', attemptId), {
      status: 'submitted',
      isHeld: false,
      holdReason: '',
      submittedAt: Math.floor(Date.now() / 1000),
      submissionReason: submissionReason.slice(0, 80),
      answers,
      sectionElapsedSeconds,
      score: scoreData.score,
      totalMarks: scoreData.totalMarks,
      percentage: scoreData.percentage,
      accuracy: scoreData.accuracy,
      correctCount: scoreData.correctCount,
      wrongCount: scoreData.wrongCount,
      skippedCount: scoreData.skippedCount,
      sectionScores: scoreData.sectionScores,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminGrantResume(attempt: AttemptRecord): Promise<void> {
  const path = `attempts/${attempt.attemptId}`;
  try {
    await updateDoc(doc(db, 'attempts', attempt.attemptId), {
      isHeld: false,
      holdReason: '',
      resumeCount: Math.floor(attempt.resumeCount) + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminForceSubmit(
  attempt: AttemptRecord,
  scoreData: {
    score: number;
    totalMarks: number;
    percentage: number;
    accuracy: number;
    correctCount: number;
    wrongCount: number;
    skippedCount: number;
    sectionScores: SectionScoreSummary[];
  }
): Promise<void> {
  const path = `attempts/${attempt.attemptId}`;
  try {
    await updateDoc(doc(db, 'attempts', attempt.attemptId), {
      status: 'submitted',
      isHeld: false,
      holdReason: '',
      submittedAt: Math.floor(Date.now() / 1000),
      submissionReason: 'admin_force_submit',
      score: scoreData.score,
      totalMarks: scoreData.totalMarks,
      percentage: scoreData.percentage,
      accuracy: scoreData.accuracy,
      correctCount: scoreData.correctCount,
      wrongCount: scoreData.wrongCount,
      skippedCount: scoreData.skippedCount,
      sectionScores: scoreData.sectionScores,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStudentAttempt(attemptId: string): Promise<void> {
  const path = `attempts/${attemptId}`;
  try {
    await deleteDoc(doc(db, 'attempts', attemptId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function adminResetAttemptForRetake(attempt: AttemptRecord): Promise<void> {
  const path = `attempts/${attempt.attemptId}`;
  try {
    await updateDoc(doc(db, 'attempts', attempt.attemptId), {
      status: 'instructions',
      isHeld: false,
      holdReason: '',
      violationCount: 0,
      lastViolationAt: 0,
      startedAt: 0,
      endsAt: 0,
      submittedAt: 0,
      submissionReason: '',
      answers: {},
      sectionElapsedSeconds: {},
      score: 0,
      percentage: 0,
      accuracy: 0,
      correctCount: 0,
      wrongCount: 0,
      skippedCount: 0,
      sectionScores: [],
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

