import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AttemptRecord } from './examSchema';
import { formatDateTime } from './scoring';

export interface PdfTestMeta {
  instituteName: string;
  testName: string;
  startTimestamp: number;
  endTimestamp: number;
  durationMinutes: number;
  totalQuestions: number;
  totalMarks: number;
  securityKey?: string;
}

function slugify(value: string): string {
  return (
    value
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'Report'
  );
}

export function generateStudentScorecardPdf(
  meta: PdfTestMeta,
  attempt: AttemptRecord
): { blob: Blob; filename: string; file: File } {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header band
  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 88, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(meta.instituteName || 'ProctorDesk Institute', 40, 34);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Examination Scorecard', 40, 60);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  const scoreText = `${attempt.score} / ${attempt.totalMarks}`;
  doc.text(scoreText, pageWidth - 40, 52, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`${attempt.percentage}% Score`, pageWidth - 40, 68, { align: 'right' });

  // Test title & Student Info
  let y = 118;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(meta.testName || attempt.testName, 40, y);

  y += 22;
  autoTable(doc, {
    startY: y,
    theme: 'grid',
    headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold' },
    styles: { fontSize: 10, cellPadding: 7, textColor: [15, 23, 42] },
    margin: { left: 40, right: 40 },
    body: [
      ['Student Name', attempt.studentName, 'Class / Group', attempt.studentClass],
      [
        'Roll Number / ID',
        attempt.studentId || 'Not Provided',
        'Duration',
        `${meta.durationMinutes} min`,
      ],
      [
        'Submitted At',
        formatDateTime(attempt.submittedAt),
        'Submission Reason',
        attempt.submissionReason === 'time_up'
          ? 'Timer Expired'
          : attempt.submissionReason === 'window_closed'
          ? 'Window Closed'
          : attempt.submissionReason === 'admin_force_submit'
          ? 'Submitted by Admin'
          : 'Manual Submit',
      ],
    ],
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 105 },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 110 },
    },
  });

  const afterInfoY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 90;

  // Performance Summary Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('Performance Summary', 40, afterInfoY + 26);

  autoTable(doc, {
    startY: afterInfoY + 36,
    margin: { left: 40, right: 40 },
    head: [['Score', 'Percentage', 'Accuracy', 'Correct', 'Wrong', 'Skipped', 'Holds']],
    body: [
      [
        `${attempt.score} / ${attempt.totalMarks}`,
        `${attempt.percentage}%`,
        `${attempt.accuracy}%`,
        String(attempt.correctCount),
        String(attempt.wrongCount),
        String(attempt.skippedCount),
        String(attempt.violationCount),
      ],
    ],
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], halign: 'center' },
    styles: { fontSize: 10, cellPadding: 8, halign: 'center', textColor: [15, 23, 42] },
  });

  const afterSummaryY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? afterInfoY + 110;

  // Section Breakdown Table
  if (attempt.sectionScores && attempt.sectionScores.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Section-Wise Breakdown', 40, afterSummaryY + 26);

    autoTable(doc, {
      startY: afterSummaryY + 36,
      margin: { left: 40, right: 40 },
      head: [['Section', 'Attempted', 'Correct', 'Wrong', 'Skipped', 'Score']],
      body: attempt.sectionScores.map((s) => [
        s.title,
        String(s.attempted),
        String(s.correct),
        String(s.wrong),
        String(s.skipped),
        `${s.score} / ${s.maxMarks}`,
      ]),
      headStyles: { fillColor: [241, 245, 249], textColor: [30, 41, 59], fontStyle: 'bold' },
      styles: { fontSize: 10, cellPadding: 7, textColor: [15, 23, 42] },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right', fontStyle: 'bold' },
      },
    });
  }

  // Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Generated by ${meta.instituteName || 'ProctorDesk'} · ${new Date().toLocaleString()}`,
    40,
    doc.internal.pageSize.getHeight() - 32
  );

  const filename = `${slugify(attempt.studentName)}_${slugify(meta.testName)}_Scorecard.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  return { blob, filename, file };
}

export function generateOverallResultsPdf(
  meta: PdfTestMeta,
  attempts: AttemptRecord[]
): { blob: Blob; filename: string; file: File } {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 80, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(meta.instituteName || 'ProctorDesk Institute', 36, 30);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(`${meta.testName} — Overall Result Sheet`, 36, 54);

  const submitted = attempts
    .filter((a) => a.status === 'submitted')
    .sort((a, b) => b.score - a.score);
  const avgScore =
    submitted.length > 0
      ? Math.round((submitted.reduce((s, a) => s + a.score, 0) / submitted.length) * 100) / 100
      : 0;
  const highestScore = submitted.length > 0 ? submitted[0].score : 0;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  const summaryLine = [
    `Window: ${formatDateTime(meta.startTimestamp)} to ${formatDateTime(meta.endTimestamp)}`,
    `Duration: ${meta.durationMinutes} min`,
    `Questions: ${meta.totalQuestions}`,
    `Total Marks: ${meta.totalMarks}`,
    meta.securityKey ? `Key: ${meta.securityKey}` : '',
  ]
    .filter(Boolean)
    .join('   |   ');
  doc.text(summaryLine, 36, 102);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(
    `Submitted: ${submitted.length}    ·    Highest: ${highestScore} / ${meta.totalMarks}    ·    Average: ${avgScore} / ${meta.totalMarks}`,
    36,
    122
  );

  autoTable(doc, {
    startY: 136,
    margin: { left: 36, right: 36 },
    head: [
      [
        'Rank',
        'Student Name',
        'Class',
        'Roll No / ID',
        'Status',
        'Score',
        '%',
        'Accuracy',
        'C / W / S',
        'Holds',
        'Submitted',
      ],
    ],
    body: [...attempts]
      .sort((a, b) => {
        if (a.status === 'submitted' && b.status !== 'submitted') return -1;
        if (b.status === 'submitted' && a.status !== 'submitted') return 1;
        return b.score - a.score;
      })
      .map((att, idx) => [
        att.status === 'submitted' ? String(idx + 1) : '—',
        att.studentName,
        att.studentClass,
        att.studentId || '—',
        att.isHeld ? 'On Hold' : att.status === 'submitted' ? 'Submitted' : att.status,
        att.status === 'submitted' ? `${att.score}/${att.totalMarks}` : '—',
        att.status === 'submitted' ? `${att.percentage}%` : '—',
        att.status === 'submitted' ? `${att.accuracy}%` : '—',
        att.status === 'submitted'
          ? `${att.correctCount}/${att.wrongCount}/${att.skippedCount}`
          : '—',
        String(att.violationCount),
        formatDateTime(att.submittedAt),
      ]),
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 6, textColor: [15, 23, 42] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 38 },
      5: { halign: 'right', fontStyle: 'bold' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'center' },
      9: { halign: 'center' },
    },
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Generated ${new Date().toLocaleString()} · ${meta.instituteName || 'ProctorDesk'}`,
    36,
    doc.internal.pageSize.getHeight() - 24
  );

  const filename = `${slugify(meta.testName)}_Overall_Results.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  return { blob, filename, file };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildWhatsAppScorecardMessage(meta: PdfTestMeta, attempt: AttemptRecord): string {
  const lines = [
    `*${meta.instituteName || 'ProctorDesk'} — Examination Scorecard*`,
    `Test: ${meta.testName}`,
    `Student: ${attempt.studentName}`,
    `Class: ${attempt.studentClass}`,
  ];
  if (attempt.studentId) {
    lines.push(`Roll No / ID: ${attempt.studentId}`);
  }
  lines.push(
    '',
    `Score: *${attempt.score} / ${attempt.totalMarks}* (${attempt.percentage}%)`,
    `Accuracy: ${attempt.accuracy}%`,
    `Correct: ${attempt.correctCount} | Wrong: ${attempt.wrongCount} | Skipped: ${attempt.skippedCount}`,
    `Holds / Violations: ${attempt.violationCount}`,
    `Submitted: ${formatDateTime(attempt.submittedAt)}`
  );
  return lines.join('\n');
}

export function buildWhatsAppOverallMessage(meta: PdfTestMeta, attempts: AttemptRecord[]): string {
  const submitted = attempts
    .filter((a) => a.status === 'submitted')
    .sort((a, b) => b.score - a.score);
  const lines = [
    `*${meta.instituteName || 'ProctorDesk'} — Overall Results*`,
    `Test: ${meta.testName}`,
    `Submitted: ${submitted.length} | Total Marks: ${meta.totalMarks}`,
    '',
  ];
  submitted.slice(0, 15).forEach((r, idx) => {
    const idText = r.studentId ? ` (${r.studentId})` : '';
    lines.push(`${idx + 1}. ${r.studentName}${idText} — ${r.score}/${r.totalMarks} (${r.percentage}%)`);
  });
  if (submitted.length > 15) {
    lines.push(`...and ${submitted.length - 15} more students in the attached PDF.`);
  }
  return lines.join('\n');
}

export function buildWhatsAppUrl(message: string, rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/[^\d]/g, '');
  const encoded = encodeURIComponent(message);
  if (digits.length >= 8) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function canSharePdfFiles(sampleFile?: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (!sampleFile || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [sampleFile] });
  } catch {
    return false;
  }
}

export async function sharePdfNative(file: File, title: string, text: string): Promise<'shared' | 'unsupported' | 'cancelled'> {
  if (!canSharePdfFiles(file)) {
    return 'unsupported';
  }
  try {
    await navigator.share({ title, text, files: [file] });
    return 'shared';
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'AbortError') return 'cancelled';
    return 'unsupported';
  }
}
