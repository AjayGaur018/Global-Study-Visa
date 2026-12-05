import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileUp,
  Sparkles,
  Upload,
} from 'lucide-react';
import { DOCUMENT_CHECKLISTS } from '../data/destinations.ts';
import { recordApplicantEvent } from '../firebase.ts';
import type {
  CountryId,
  DocumentChecklistItem,
  DocumentVerificationRecord,
} from '../types/studyVisa.ts';

interface DocumentVerificationPortalProps {
  activeCountry: CountryId;
  onChangeCountry: (country: CountryId) => void;
  onSubmissionsChange?: (records: DocumentVerificationRecord[]) => void;
  onProceedToStepFee?: () => void;
  onNotify?: (toast: {
    title: string;
    description: string;
    referenceId?: string;
  }) => void;
}

const COUNTRIES: CountryId[] = ['UK', 'Germany', 'Malaysia', 'Dubai'];

export function DocumentVerificationPortal({
  activeCountry,
  onChangeCountry,
  onSubmissionsChange,
  onProceedToStepFee,
  onNotify,
}: DocumentVerificationPortalProps) {
  const [checklist, setChecklist] = useState<DocumentChecklistItem[]>(
    DOCUMENT_CHECKLISTS[activeCountry]
  );
  const [studentName, setStudentName] = useState('');
  const [email, setEmail] = useState('');
  const [documentType, setDocumentType] = useState(
    DOCUMENT_CHECKLISTS[activeCountry][0]?.title || ''
  );
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    sizeKb: number;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<DocumentVerificationRecord | null>(
    null
  );
  const [submissions, setSubmissions] = useState<DocumentVerificationRecord[]>([]);

  useEffect(() => {
    const fallback = DOCUMENT_CHECKLISTS[activeCountry];
    setChecklist(fallback);
    setDocumentType(fallback[0]?.title || '');

    fetch(`/api/documents/checklist?country=${encodeURIComponent(activeCountry)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.items?.length) {
          setChecklist(data.items);
          setDocumentType(data.items[0].title);
        }
      })
      .catch(() => {});
  }, [activeCountry]);

  useEffect(() => {
    fetch('/api/documents/submissions')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.submissions)) {
          setSubmissions(data.submissions);
          onSubmissionsChange?.(data.submissions);
        }
      })
      .catch(() => {});
  }, [onSubmissionsChange]);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = new Set([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    if (!allowed.has(file.type)) {
      setErrorMsg('Please select a PDF, JPG, PNG, or WEBP document.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('File exceeds the 5 MB upload limit.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : '';
      setSelectedFile({
        name: file.name,
        mimeType: file.type,
        base64,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
      });
    };
    reader.readAsDataURL(file);
  }

  function handleCreateSampleSheet() {
    setErrorMsg(null);
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 560;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('CONSOLIDATED ACADEMIC TRANSCRIPT / VISA RECORD', 54, 78);

    ctx.fillStyle = '#475569';
    ctx.font = '16px sans-serif';
    ctx.fillText(`Target Corridor: ${activeCountry} · Document: ${documentType}`, 54, 114);
    ctx.fillText(`Applicant: ${studentName.trim() || 'Aarav Sharma'} (Passport Valid: 2031)`, 54, 146);

    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(54, 175);
    ctx.lineTo(846, 175);
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = '16px monospace';
    ctx.fillText('Institution: University of Mumbai — B.E. Computer Engineering', 54, 215);
    ctx.fillText('CGPA: 8.64 / 10.00 (First Class with Distinction)', 54, 248);
    ctx.fillText('Medium of Instruction: English (Full-Time 4-Year Program)', 54, 281);
    ctx.fillText('Verification QR Reference: IND-UNI-2026-88412', 54, 314);
    ctx.fillText('Financial Readiness: SBI Education Loan Sanction INR 24,00,000', 54, 347);

    ctx.fillStyle = '#1D4ED8';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('SAMPLE DOCUMENT FOR FREE INITIAL EVALUATION', 54, 490);

    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1] || '';
    setSelectedFile({
      name: `sample_${activeCountry.toLowerCase()}_evaluation.png`,
      mimeType: 'image/png',
      base64,
      sizeKb: Math.round((base64.length * 0.75) / 1024),
    });
  }

  function handleSelectChecklistItem(title: string) {
    setDocumentType(title);
    const inputEl = document.getElementById('doc-file-input');
    inputEl?.focus();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedFile) {
      setErrorMsg('Attach a PDF or image file (or load a sample document) for your free evaluation.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/documents/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName,
          email,
          targetCountry: activeCountry,
          documentType,
          fileName: selectedFile.name,
          mimeType: selectedFile.mimeType,
          fileBase64: selectedFile.base64,
          notes,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Evaluation failed.');
      }

      const record = data.record as DocumentVerificationRecord;
      setLatestResult(record);
      setSubmissions((prev) => {
        const next = [record, ...prev];
        onSubmissionsChange?.(next);
        return next;
      });
      recordApplicantEvent({
        eventType: 'document_eval',
        fullName: record.studentName,
        email: record.email,
        targetCountry: record.targetCountry,
        referenceId: record.id,
        title: `Free Document Eval: ${record.documentType}`,
        details: `${record.status} — ${record.summary}`,
      }).catch((syncErr) => {
        console.error('Firestore doc sync notice:', syncErr);
      });
      onNotify?.({
        title: 'Document Submitted for Free Evaluation',
        description: `${record.documentType} (${record.targetCountry}) received status: ${record.status}.`,
        referenceId: record.id,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to evaluate document right now.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  // Track which required checklist docs have already been evaluated in this session
  const evaluatedForCountry = submissions.filter(
    (s) => s.targetCountry === activeCountry
  );
  const completedCount = checklist.filter((item) =>
    evaluatedForCountry.some((s) => s.documentType === item.title)
  ).length;

  return (
    <section id="documents" className="py-14 sm:py-16 border-b border-[#E2E7F0] bg-[#F8F9FB]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-emerald-700 mb-1.5">
              Free of Charge for Initial Evaluation · No Card Required
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0D1628]">
              Document Verification & Free Initial Evaluation
            </h2>
            <p className="mt-2 text-base text-[#42516B] max-w-2xl">
              Upload your required passport, academic marksheets, APS, CAS, or financial proof for a complimentary initial readiness check before paying any embassy or filing fees.
            </p>
          </div>

          <div
            role="group"
            aria-label="Select country checklist"
            className="inline-flex items-center p-1 bg-[#E9EDF4] rounded-lg"
          >
            {COUNTRIES.map((country) => (
              <button
                key={country}
                type="button"
                onClick={() => onChangeCountry(country)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeCountry === country
                    ? 'bg-white text-[#0D1628] shadow-xs'
                    : 'text-[#42516B] hover:text-[#0D1628]'
                }`}
              >
                {country}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Interactive Required Documents Checklist */}
          <div className="lg:col-span-5 bg-white rounded-xl border border-[#E2E7F0] p-6">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#E2E7F0]">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#0D1628]">
                  {activeCountry} Required Documents
                </h3>
                <p className="text-xs text-[#54637D] mt-0.5">
                  Select any document below to upload for free evaluation.
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-[#334155] tabular-nums">
                {completedCount}/{checklist.length} Checked
              </span>
            </div>

            <div className="mt-4 divide-y divide-slate-200">
              {checklist.map((item, idx) => {
                const matchedSubmission = evaluatedForCountry.find(
                  (s) => s.documentType === item.title
                );
                const isSelectedType = documentType === item.title;

                return (
                  <div
                    key={item.id}
                    className={`py-4 first:pt-1 last:pb-0 transition-colors ${
                      isSelectedType ? 'bg-blue-50/40 -mx-3 px-3 rounded-lg' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500">
                          0{idx + 1}. {item.requiredFor} · {item.acceptedFormats}
                        </p>
                        <p className="font-semibold text-sm text-slate-950 mt-1">
                          {item.title}
                        </p>
                      </div>

                      {matchedSubmission ? (
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            matchedSubmission.status === 'Verified'
                              ? 'text-emerald-700'
                              : matchedSubmission.status === 'Needs Attention'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {matchedSubmission.status}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSelectChecklistItem(item.title)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Upload
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                      {item.indianSpecificRule}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Free Initial Evaluation Upload Form */}
          <div className="lg:col-span-7 space-y-6">
            <form
              onSubmit={handleSubmit}
              className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-950">
                    Upload Required Document for Free Evaluation
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Complimentary ₹0 initial compliance review · Instant discrepancy & legibility feedback
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCreateSampleSheet}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Load Sample Transcript Image
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="doc-student-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Student Full Name (as on Passport)
                  </label>
                  <input
                    id="doc-student-name"
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="e.g., Ananya Deshmukh"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="doc-student-email"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Email for Evaluation Report
                  </label>
                  <input
                    id="doc-student-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ananya@example.in"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="doc-type"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Required Document to Evaluate ({activeCountry})
                </label>
                <select
                  id="doc-type"
                  value={documentType}
                  onChange={(e) => setDocumentType(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-2 focus:outline-[#1D4ED8]"
                >
                  {checklist.map((item) => (
                    <option key={item.id} value={item.title}>
                      {item.title}
                    </option>
                  ))}
                  <option value="Education Loan Sanction / Bank Statement">
                    Education Loan Sanction / Bank Statement
                  </option>
                  <option value="Statement of Purpose (SOP)">
                    Statement of Purpose (SOP)
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="doc-file-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Attach Required Document (PDF, JPG, PNG, WEBP · Max 5 MB)
                </label>
                <label
                  htmlFor="doc-file-input"
                  className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/70 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <FileUp className="w-5 h-5 text-[#1D4ED8] shrink-0" />
                    <div>
                      <p className="text-sm font-medium text-slate-800">
                        {selectedFile ? selectedFile.name : 'Drop or browse required document'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {selectedFile
                          ? `${selectedFile.mimeType} · ${selectedFile.sizeKb} KB ready for free evaluation`
                          : 'Passport bio page, marksheets, IELTS/MOI, APS, CAS, or bank proof'}
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-md whitespace-nowrap shrink-0">
                    Choose File
                  </span>
                </label>
                <input
                  id="doc-file-input"
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </div>

              <div>
                <label
                  htmlFor="doc-notes"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Intake & University Context (Optional)
                </label>
                <input
                  id="doc-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Conditional offer from TU Munich for October 2027 intake"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <FileCheck2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Initial document evaluation is completely free (₹0).</span>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[42px] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Evaluating Document...' : 'Submit for Free Evaluation'}
                </button>
              </div>
            </form>

            {/* Evaluation Report Output */}
            {latestResult && (
              <div className="bg-white rounded-xl border border-slate-200 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <p className="text-xs font-mono text-slate-500">
                      Free Evaluation {latestResult.id} · {latestResult.targetCountry}
                    </p>
                    <h4 className="font-display text-base font-bold text-slate-950 mt-0.5">
                      {latestResult.documentType}
                    </h4>
                  </div>

                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    {latestResult.status === 'Verified' ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span className="text-emerald-700">Verified</span>
                      </>
                    ) : latestResult.status === 'Needs Attention' ? (
                      <>
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        <span className="text-amber-700">Needs Attention</span>
                      </>
                    ) : (
                      <>
                        <Clock className="w-4 h-4 text-slate-600" />
                        <span className="text-slate-700">Pending Manual Review</span>
                      </>
                    )}
                  </div>
                </div>

                <p className="mt-4 text-sm text-slate-800 leading-relaxed">
                  {latestResult.summary}
                </p>

                {latestResult.findings.length > 0 && (
                  <ul className="mt-4 space-y-2 text-xs text-slate-700">
                    {latestResult.findings.map((finding, i) => (
                      <li
                        key={i}
                        className="p-2.5 rounded-lg bg-slate-50 border border-slate-200"
                      >
                        {finding}
                      </li>
                    ))}
                  </ul>
                )}

                {onProceedToStepFee && (
                  <div className="mt-4 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-slate-600">
                      Ready for formal line-by-line pre-audit or post-verification filing?
                    </span>
                    <button
                      type="button"
                      onClick={onProceedToStepFee}
                      className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Pay Individual Step Fee
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Session Log */}
            {submissions.length > 0 && (
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <h4 className="font-display text-sm font-bold text-slate-950 mb-3">
                  Evaluated Documents ({submissions.length})
                </h4>
                <div className="divide-y divide-slate-200 text-xs">
                  {submissions.slice(0, 6).map((sub) => (
                    <div
                      key={sub.id}
                      className="py-2.5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {sub.documentType}
                        </p>
                        <p className="text-slate-500 truncate">
                          {sub.id} · {sub.targetCountry} · {sub.fileName}
                        </p>
                      </div>
                      <span
                        className={`font-semibold whitespace-nowrap shrink-0 ${
                          sub.status === 'Verified'
                            ? 'text-emerald-700'
                            : sub.status === 'Needs Attention'
                            ? 'text-amber-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {sub.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
