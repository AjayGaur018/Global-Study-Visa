import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Database,
  FileCheck2,
  Inbox,
  LogOut,
  Mail,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  deriveOverallStatusFromSteps,
  handleFirestoreError,
  logEmailNotificationAsAdmin,
  markEventSyncedAsAdmin,
  signInWithGoogle,
  signOutFirebase,
  toApplicantKey,
  upsertApplicantAsAdmin,
} from '../firebase.ts';
import type {
  ApplicantEventRecord,
  ApplicantRecord,
  ApplicantStepStatus,
  CountryId,
  EmailNotificationRecord,
} from '../types/studyVisa.ts';
import { formatInr } from '../utils/formatters.ts';
import { BrandLogo } from './BrandLogo.tsx';

interface AdminDashboardPageProps {
  onNavigateHome: () => void;
  onNotify?: (toast: {
    title: string;
    description: string;
    referenceId?: string;
  }) => void;
}

type DashboardSection = 'overview' | 'applicants' | 'events' | 'emails';

const STEP_DEFINITIONS: Array<{
  stepNumber: 1 | 2 | 3 | 4;
  field: 'step1Status' | 'step2Status' | 'step3Status' | 'step4Status';
  name: string;
}> = [
  { stepNumber: 1, field: 'step1Status', name: 'Document Pre-Audit' },
  { stepNumber: 2, field: 'step2Status', name: 'Admission & SOP Filing' },
  { stepNumber: 3, field: 'step3Status', name: 'Visa Portal & Interview Prep' },
  { stepNumber: 4, field: 'step4Status', name: 'Statutory Embassy & Visa Decision' },
];

const STEP_STATUS_OPTIONS: ApplicantStepStatus[] = [
  'Pending',
  'In Review',
  'Verified',
  'Action Required',
  'Completed',
];

const COUNTRIES: Array<CountryId | 'Multiple'> = [
  'UK',
  'Germany',
  'Malaysia',
  'Dubai',
  'Multiple',
];

function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'string') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? ts : d.toLocaleString('en-IN');
  }
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
    const fn = (ts as { toDate?: () => Date }).toDate;
    if (typeof fn === 'function') {
      return fn.call(ts).toLocaleString('en-IN');
    }
  }
  return 'Synced';
}

function stepStatusColorClass(status: ApplicantStepStatus): string {
  if (status === 'Verified' || status === 'Completed') return 'text-emerald-700';
  if (status === 'Action Required') return 'text-red-700';
  if (status === 'In Review') return 'text-[#1E40AF]';
  return 'text-[#54637D]';
}

export function AdminDashboardPage({
  onNavigateHome,
  onNotify,
}: AdminDashboardPageProps) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<DashboardSection>('overview');
  const [applicants, setApplicants] = useState<ApplicantRecord[]>([]);
  const [events, setEvents] = useState<ApplicantEventRecord[]>([]);
  const [notifications, setNotifications] = useState<EmailNotificationRecord[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [smtpStatus, setSmtpStatus] = useState<{
    smtpConfigured: boolean;
    fromEmail: string;
  }>({ smtpConfigured: false, fromEmail: 'admissions@globalstudyvisa.in' });

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState<'ALL' | CountryId | 'Multiple'>('ALL');
  const [stepFilter, setStepFilter] = useState<'ALL' | 1 | 2 | 3 | 4>('ALL');

  // Selected applicant drawer state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    fullName: string;
    phone: string;
    targetCountry: CountryId | 'Multiple';
    degreeLevel: 'bachelors' | 'masters' | 'undecided';
    intake: string;
    universityChoice: string;
    step1Status: ApplicantStepStatus;
    step2Status: ApplicantStepStatus;
    step3Status: ApplicantStepStatus;
    step4Status: ApplicantStepStatus;
    counselorNotes: string;
  } | null>(null);
  const [notifyStepNumber, setNotifyStepNumber] = useState<1 | 2 | 3 | 4>(1);
  const [notifyCustomNote, setNotifyCustomNote] = useState('');
  const [savingApplicant, setSavingApplicant] = useState(false);
  const [lastMailtoFallback, setLastMailtoFallback] = useState<{
    href: string;
    recipient: string;
    subject: string;
  } | null>(null);

  // Add Applicant Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCountry, setNewCountry] = useState<CountryId | 'Multiple'>('UK');
  const [newDegree, setNewDegree] = useState<'bachelors' | 'masters' | 'undecided'>('masters');
  const [newIntake, setNewIntake] = useState('Sep 2027');
  const [newUniversity, setNewUniversity] = useState('');
  const [creatingNew, setCreatingNew] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const syncingEventIdsRef = useRef<Set<string>>(new Set());

  const isAuthorizedAdmin = Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    fetch('/api/notifications/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.smtpConfigured === 'boolean') {
          setSmtpStatus({
            smtpConfigured: data.smtpConfigured,
            fromEmail: data.fromEmail || 'admissions@globalstudyvisa.in',
          });
        }
      })
      .catch(() => {});
  }, []);

  // Live Firestore subscriptions (only when authenticated as authorized admin)
  useEffect(() => {
    if (!authReady || !isAuthorizedAdmin) {
      setLoadingData(false);
      return;
    }

    setLoadingData(true);
    setFirestoreError(null);

    const applicantsQuery = query(
      collection(db, 'applicants'),
      orderBy('updatedAt', 'desc'),
      limit(150)
    );
    const eventsQuery = query(
      collection(db, 'applicantEvents'),
      orderBy('createdAt', 'desc'),
      limit(150)
    );
    const notifsQuery = query(
      collection(db, 'emailNotifications'),
      orderBy('createdAt', 'desc'),
      limit(100)
    );

    const unsubApplicants = onSnapshot(
      applicantsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ApplicantRecord);
        setApplicants(list);
        setLoadingData(false);
      },
      (err) => {
        setLoadingData(false);
        try {
          handleFirestoreError(err, OperationType.LIST, 'applicants');
        } catch (wrapped) {
          setFirestoreError(
            wrapped instanceof Error ? wrapped.message : 'Unable to read applicants.'
          );
        }
      }
    );

    const unsubEvents = onSnapshot(
      eventsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ApplicantEventRecord);
        setEvents(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'applicantEvents');
        } catch (wrapped) {
          setFirestoreError(
            wrapped instanceof Error ? wrapped.message : 'Unable to read intake events.'
          );
        }
      }
    );

    const unsubNotifs = onSnapshot(
      notifsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as EmailNotificationRecord);
        setNotifications(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'emailNotifications');
        } catch (wrapped) {
          setFirestoreError(
            wrapped instanceof Error ? wrapped.message : 'Unable to read email audit log.'
          );
        }
      }
    );

    return () => {
      unsubApplicants();
      unsubEvents();
      unsubNotifs();
    };
  }, [authReady, isAuthorizedAdmin]);

  // Automatically reconcile unsynced student portal events into /applicants
  useEffect(() => {
    if (!isAuthorizedAdmin || events.length === 0) return;
    const unsynced = events.filter(
      (evt) => !evt.syncedToApplicant && !syncingEventIdsRef.current.has(evt.eventId)
    );
    if (unsynced.length === 0) return;

    const existingMap = new Map(applicants.map((a) => [a.applicantId, a]));

    void (async () => {
      for (const evt of unsynced) {
        syncingEventIdsRef.current.add(evt.eventId);
        try {
          const existing = existingMap.get(evt.applicantKey);
          const isNew = !existing;
          const nextStep1: ApplicantStepStatus =
            evt.eventType === 'document_eval'
              ? existing?.step1Status === 'Completed'
                ? 'Completed'
                : 'In Review'
              : evt.eventType === 'payment_receipt' && evt.amountInr > 0
              ? existing?.step1Status === 'Completed'
                ? 'Completed'
                : 'Verified'
              : existing?.step1Status || 'Pending';

          const step2: ApplicantStepStatus = existing?.step2Status || 'Pending';
          const step3: ApplicantStepStatus = existing?.step3Status || 'Pending';
          const step4: ApplicantStepStatus = existing?.step4Status || 'Pending';
          const derived = deriveOverallStatusFromSteps(nextStep1, step2, step3, step4);

          const merged: Omit<ApplicantRecord, 'createdAt' | 'updatedAt'> = {
            applicantId: evt.applicantKey,
            fullName: evt.fullName || existing?.fullName || 'Student Applicant',
            email: evt.email,
            phone: evt.phone || existing?.phone || '',
            targetCountry: evt.targetCountry || existing?.targetCountry || 'UK',
            degreeLevel: existing?.degreeLevel || 'masters',
            intake: existing?.intake || 'Sep 2027',
            universityChoice: existing?.universityChoice || '',
            currentStep: derived.currentStep,
            step1Status: nextStep1,
            step2Status: step2,
            step3Status: step3,
            step4Status: step4,
            overallStatus: derived.overallStatus,
            totalPaidInr: (existing?.totalPaidInr || 0) + (Number(evt.amountInr) || 0),
            docsCheckedCount:
              (existing?.docsCheckedCount || 0) +
              (evt.eventType === 'document_eval' ? 1 : 0),
            zoomBookingsCount:
              (existing?.zoomBookingsCount || 0) +
              (evt.eventType === 'zoom_booking' ? 1 : 0),
            queriesCount:
              (existing?.queriesCount || 0) +
              (evt.eventType === 'contact_query' ? 1 : 0),
            lastActivityType: evt.title,
            lastActivitySummary: `${evt.referenceId}: ${evt.details}`.slice(0, 290),
            counselorNotes: existing?.counselorNotes || '',
            ownerUid: existing?.ownerUid || evt.ownerUid || '',
            lastNotifiedAt: existing?.lastNotifiedAt || '',
          };

          existingMap.set(evt.applicantKey, merged as ApplicantRecord);
          await upsertApplicantAsAdmin(merged, isNew);
          await markEventSyncedAsAdmin(evt.eventId);
        } catch (err) {
          console.error('Auto-reconcile event failed:', err);
          syncingEventIdsRef.current.delete(evt.eventId);
        }
      }
    })();
  }, [events, applicants, isAuthorizedAdmin]);

  const selectedApplicant = useMemo(
    () => applicants.find((a) => a.applicantId === selectedId) ?? null,
    [applicants, selectedId]
  );

  useEffect(() => {
    if (!selectedApplicant) {
      setEditForm(null);
      return;
    }
    setEditForm({
      fullName: selectedApplicant.fullName,
      phone: selectedApplicant.phone,
      targetCountry: selectedApplicant.targetCountry,
      degreeLevel: selectedApplicant.degreeLevel,
      intake: selectedApplicant.intake,
      universityChoice: selectedApplicant.universityChoice,
      step1Status: selectedApplicant.step1Status,
      step2Status: selectedApplicant.step2Status,
      step3Status: selectedApplicant.step3Status,
      step4Status: selectedApplicant.step4Status,
      counselorNotes: selectedApplicant.counselorNotes,
    });
    setNotifyStepNumber(selectedApplicant.currentStep);
    setNotifyCustomNote('');
    setLastMailtoFallback(null);
  }, [selectedApplicant]);

  const filteredApplicants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applicants.filter((a) => {
      if (countryFilter !== 'ALL' && a.targetCountry !== countryFilter) return false;
      if (stepFilter !== 'ALL' && a.currentStep !== stepFilter) return false;
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.applicantId.toLowerCase().includes(q) ||
        a.universityChoice.toLowerCase().includes(q)
      );
    });
  }, [applicants, searchQuery, countryFilter, stepFilter]);

  const metrics = useMemo(() => {
    const total = applicants.length;
    const totalRevenue = applicants.reduce((acc, a) => acc + (a.totalPaidInr || 0), 0);
    const totalDocs = applicants.reduce((acc, a) => acc + (a.docsCheckedCount || 0), 0);
    const totalZoom = applicants.reduce((acc, a) => acc + (a.zoomBookingsCount || 0), 0);
    const byCountry: Record<CountryId, number> = {
      UK: 0,
      Germany: 0,
      Malaysia: 0,
      Dubai: 0,
    };
    const byStep: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

    for (const a of applicants) {
      if (
        a.targetCountry === 'UK' ||
        a.targetCountry === 'Germany' ||
        a.targetCountry === 'Malaysia' ||
        a.targetCountry === 'Dubai'
      ) {
        byCountry[a.targetCountry] += 1;
      }
      byStep[a.currentStep] = (byStep[a.currentStep] || 0) + 1;
    }
    return { total, totalRevenue, totalDocs, totalZoom, byCountry, byStep };
  }, [applicants]);

  async function handleGoogleLogin() {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In did not complete.'
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSaveApplicantAndNotify(sendEmail: boolean) {
    if (!selectedApplicant || !editForm || !user) return;
    setSavingApplicant(true);
    setLastMailtoFallback(null);

    try {
      const derived = deriveOverallStatusFromSteps(
        editForm.step1Status,
        editForm.step2Status,
        editForm.step3Status,
        editForm.step4Status
      );
      const stepDef =
        STEP_DEFINITIONS.find((s) => s.stepNumber === notifyStepNumber) ||
        STEP_DEFINITIONS[0];
      const stepStatusLabel = editForm[stepDef.field];

      const nowIso = new Date().toISOString();
      await upsertApplicantAsAdmin(
        {
          ...selectedApplicant,
          fullName: editForm.fullName,
          phone: editForm.phone,
          targetCountry: editForm.targetCountry,
          degreeLevel: editForm.degreeLevel,
          intake: editForm.intake,
          universityChoice: editForm.universityChoice,
          currentStep: derived.currentStep,
          step1Status: editForm.step1Status,
          step2Status: editForm.step2Status,
          step3Status: editForm.step3Status,
          step4Status: editForm.step4Status,
          overallStatus: derived.overallStatus,
          counselorNotes: editForm.counselorNotes,
          lastActivityType: sendEmail
            ? `Step ${stepDef.stepNumber} Notified`
            : `Step ${stepDef.stepNumber} Updated`,
          lastActivitySummary: `${stepDef.name}: ${stepStatusLabel}`,
          lastNotifiedAt: sendEmail ? nowIso : selectedApplicant.lastNotifiedAt,
        },
        false
      );

      if (!sendEmail) {
        onNotify?.({
          title: 'Applicant Status Saved to Firestore',
          description: `${editForm.fullName} updated to Step ${derived.currentStep} (${derived.overallStatus}).`,
          referenceId: selectedApplicant.applicantId,
        });
        return;
      }

      const idToken = await user.getIdToken();
      const res = await fetch('/api/notifications/send-step-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          recipientEmail: selectedApplicant.email,
          studentName: editForm.fullName,
          country: editForm.targetCountry,
          stepNumber: stepDef.stepNumber,
          stepName: stepDef.name,
          statusLabel: stepStatusLabel,
          customNote: notifyCustomNote,
        }),
      });

      const emailData = await res.json();
      if (!res.ok) {
        throw new Error(emailData.error || 'Email dispatch request failed.');
      }

      const deliveryMethod: 'smtp' | 'logged' =
        emailData.delivered === true ? 'smtp' : 'logged';

      const notifId = await logEmailNotificationAsAdmin({
        applicantId: selectedApplicant.applicantId,
        recipientEmail: selectedApplicant.email,
        recipientOwnerUid: selectedApplicant.ownerUid || '',
        studentName: editForm.fullName,
        country: editForm.targetCountry,
        stepNumber: stepDef.stepNumber,
        stepName: stepDef.name,
        statusLabel: stepStatusLabel,
        subject:
          emailData.emailPreview?.subject ||
          `Step ${stepDef.stepNumber}: ${stepDef.name} — ${stepStatusLabel}`,
        message:
          emailData.emailPreview?.text ||
          `Updated Step ${stepDef.stepNumber} (${stepDef.name}) to ${stepStatusLabel}.`,
        deliveryMethod,
        sentByEmail: user.email || ADMIN_EMAIL,
      });

      if (emailData.delivered) {
        onNotify?.({
          title: 'Status Saved & Email Sent via SMTP',
          description: `Step ${stepDef.stepNumber} (${stepStatusLabel}) sent to ${selectedApplicant.email}.`,
          referenceId: notifId,
        });
      } else {
        setLastMailtoFallback({
          href: emailData.mailtoHref,
          recipient: selectedApplicant.email,
          subject: emailData.emailPreview?.subject || 'Application Status Update',
        });
        onNotify?.({
          title: 'Status Logged · Ready to Email Applicant',
          description: `Saved to Cloud Firestore. Add SMTP secrets or click "Open in Email App" to send to ${selectedApplicant.email}.`,
          referenceId: notifId,
        });
      }
      setNotifyCustomNote('');
    } catch (err) {
      setFirestoreError(
        err instanceof Error ? err.message : 'Unable to save applicant changes.'
      );
    } finally {
      setSavingApplicant(false);
    }
  }

  async function handleCreateApplicant(e: FormEvent) {
    e.preventDefault();
    setAddError(null);
    const cleanEmail = newEmail.trim().toLowerCase();
    if (newFullName.trim().length < 2) {
      setAddError('Enter applicant full name (min 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAddError('Enter a valid applicant email address.');
      return;
    }

    setCreatingNew(true);
    try {
      const applicantId = toApplicantKey(cleanEmail);
      const existsAlready = applicants.some((a) => a.applicantId === applicantId);
      await upsertApplicantAsAdmin(
        {
          applicantId,
          fullName: newFullName.trim(),
          email: cleanEmail,
          phone: newPhone.trim(),
          targetCountry: newCountry,
          degreeLevel: newDegree,
          intake: newIntake.trim() || 'Sep 2027',
          universityChoice: newUniversity.trim(),
          currentStep: 1,
          step1Status: 'Pending',
          step2Status: 'Pending',
          step3Status: 'Pending',
          step4Status: 'Pending',
          overallStatus: 'New Inquiry',
          totalPaidInr: 0,
          docsCheckedCount: 0,
          zoomBookingsCount: 0,
          queriesCount: 0,
          lastActivityType: 'Admin Created Profile',
          lastActivitySummary: `Registered in Cloud Firestore for ${newCountry} corridor.`,
          counselorNotes: '',
          ownerUid: '',
          lastNotifiedAt: '',
        },
        !existsAlready
      );

      setShowAddModal(false);
      setNewFullName('');
      setNewEmail('');
      setNewPhone('');
      setNewUniversity('');
      setSelectedId(applicantId);
      setActiveTab('applicants');
      onNotify?.({
        title: 'Applicant Added to Cloud Firestore',
        description: `${newFullName.trim()} (${cleanEmail}) is now tracked in the 4-step pipeline.`,
        referenceId: applicantId,
      });
    } catch (err) {
      setAddError(
        err instanceof Error ? err.message : 'Unable to create applicant profile.'
      );
    } finally {
      setCreatingNew(false);
    }
  }

  // Auth Loading / Sign-In Gate
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8F9FB] text-[#0D1628] flex items-center justify-center p-6">
        <p className="text-sm font-medium text-[#54637D]">
          Checking admin session...
        </p>
      </div>
    );
  }

  if (!user || !isAuthorizedAdmin) {
    return (
      <div className="min-h-screen bg-[#F8F9FB] text-[#0D1628] flex flex-col">
        <header className="bg-white border-b border-[#E2E7F0] h-16 px-4 sm:px-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandLogo className="w-8 h-8" />
            <span className="font-display text-base font-bold text-[#0D1628]">
              Global Study Visa / Admin Console
            </span>
          </div>
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E40AF] hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Public Portal
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-xl border border-[#E2E7F0] p-8 space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#091224] text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold text-[#0D1628]">
                  Applicant Operations Dashboard
                </h1>
                <p className="text-xs text-[#54637D] mt-0.5">
                  Cloud Firestore Storage & Registered-Email Status Dispatch
                </p>
              </div>
            </div>

            {user && !isAuthorizedAdmin && (
              <div
                role="alert"
                className="p-4 rounded-lg border border-amber-200 bg-amber-50 text-amber-950 text-xs space-y-2"
              >
                <p className="font-semibold">
                  Signed in as {user.email || 'unknown user'}, which is not authorized for Admin access.
                </p>
                <p>
                  Sign in with the configured administrator Google account ({ADMIN_EMAIL}) to view and manage applicant records.
                </p>
                <button
                  type="button"
                  onClick={() => void signOutFirebase()}
                  className="inline-flex items-center gap-1.5 font-semibold text-amber-900 underline cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out & Switch Account
                </button>
              </div>
            )}

            <p className="text-sm text-[#42516B] leading-relaxed">
              Sign in with Google to inspect live applicant filings stored in Google Cloud Firestore, advance candidates across Steps 1–4, and notify applicants at their registered email addresses.
            </p>

            {authError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs"
              >
                {authError}
              </div>
            )}

            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleGoogleLogin()}
              className="w-full inline-flex items-center justify-center gap-3 px-4 py-3 text-sm font-semibold text-[#0D1628] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              {authBusy ? 'Opening Google Sign-In...' : 'Sign in with Google'}
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#0D1628] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#E2E7F0] h-16 px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo className="w-7 h-7 shrink-0" />
          <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
            <span className="font-display font-bold text-[#0D1628] truncate">
              Global Study Visa
            </span>
            <span className="text-slate-400">/</span>
            <span className="font-semibold text-[#1E40AF] truncate">
              Admin Dashboard
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E40AF] hover:bg-[#17328B] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Applicant
          </button>
          <button
            type="button"
            onClick={onNavigateHome}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#42516B] bg-[#F8F9FB] border border-[#E2E7F0] hover:text-[#0D1628] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Public Portal
          </button>
          <button
            type="button"
            onClick={() => void signOutFirebase()}
            title={`Signed in as ${user.email}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#42516B] hover:text-[#0D1628] border border-[#E2E7F0] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Sign Out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Sidebar Navigation */}
        <aside className="lg:w-64 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E2E7F0] p-4 flex lg:flex-col gap-2 overflow-x-auto">
          {(
            [
              { id: 'overview', label: 'Overview & Funnel', icon: Database },
              {
                id: 'applicants',
                label: `Applicant Registry (${applicants.length})`,
                icon: Users,
              },
              {
                id: 'events',
                label: `Portal Intake Events (${events.length})`,
                icon: Inbox,
              },
              {
                id: 'emails',
                label: `Email Audit Log (${notifications.length})`,
                icon: Mail,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer text-left ${
                  active
                    ? 'bg-[#091224] text-white'
                    : 'text-[#42516B] hover:bg-[#F8F9FB] hover:text-[#0D1628]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="hidden lg:block mt-auto pt-4 border-t border-[#E2E7F0] text-[11px] text-[#54637D] space-y-1.5">
            <p className="font-semibold text-[#0D1628]">Signed-in Admin</p>
            <p className="font-mono break-all">{user.email}</p>
            <p className="pt-2">
              Email Mode:{' '}
              <strong
                className={
                  smtpStatus.smtpConfigured
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }
              >
                {smtpStatus.smtpConfigured
                  ? 'SMTP Live'
                  : 'Log + Mailto Fallback'}
              </strong>
            </p>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6 min-w-0">
          {!smtpStatus.smtpConfigured && (
            <div className="bg-white rounded-xl border border-amber-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#42516B]">
              <div className="flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#0D1628]">
                    Automated SMTP credentials not yet configured:
                  </strong>{' '}
                  Step status updates save directly to Cloud Firestore and log every notification. Add{' '}
                  <code className="font-mono text-[#0D1628]">SMTP_HOST</code>,{' '}
                  <code className="font-mono text-[#0D1628]">SMTP_USER</code>, and{' '}
                  <code className="font-mono text-[#0D1628]">SMTP_PASS</code> in{' '}
                  <strong>Settings &gt; Secrets</strong> for automatic server email dispatch, or click the 1-click Email Client link after updating a step.
                </span>
              </div>
            </div>
          )}

          {firestoreError && (
            <div
              role="alert"
              className="bg-white rounded-xl border border-red-200 p-4 flex items-start justify-between gap-3 text-xs text-red-900"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <span className="font-mono break-all">{firestoreError}</span>
              </div>
              <button
                type="button"
                onClick={() => setFirestoreError(null)}
                className="text-red-700 hover:text-red-950 cursor-pointer"
                aria-label="Dismiss error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* OVERVIEW TAB */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#0D1628]">
                  Pipeline & Applicant Analytics
                </h1>
                <p className="text-xs text-[#54637D] mt-1">
                  Real-time view synced with Google Cloud Firestore · Database ID:{' '}
                  <span className="font-mono">ai-studio-globalstudyvisa</span>
                </p>
              </div>

              {/* Metric Row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-xl border border-[#E2E7F0] p-5">
                  <p className="text-xs font-medium text-[#54637D]">
                    Tracked Applicants
                  </p>
                  <p className="font-display text-3xl font-bold text-[#0D1628] tabular-nums mt-2">
                    {metrics.total}
                  </p>
                </div>
                <div className="bg-white rounded-xl border border-[#E2E7F0] p-5">
                  <p className="text-xs font-medium text-[#54637D]">
                    Milestone Fees Settled
                  </p>
                  <p className="font-display text-3xl font-bold text-[#0D1628] tabular-nums mt-2">
                    {formatInr(metrics.totalRevenue)}
                  </p>
                </div>
                <div className="bg-white rounded-xl border border-[#E2E7F0] p-5">
                  <p className="text-xs font-medium text-[#54637D]">
                    Docs & Zoom Calls
                  </p>
                  <p className="font-display text-3xl font-bold text-[#0D1628] tabular-nums mt-2">
                    {metrics.totalDocs} / {metrics.totalZoom}
                  </p>
                </div>
                <div className="bg-white rounded-xl border border-[#E2E7F0] p-5">
                  <p className="text-xs font-medium text-[#54637D]">
                    Step Emails Dispatched
                  </p>
                  <p className="font-display text-3xl font-bold text-[#0D1628] tabular-nums mt-2">
                    {notifications.length}
                  </p>
                </div>
              </div>

              {/* Funnel & Corridor Distribution */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white rounded-xl border border-[#E2E7F0] p-6 space-y-4">
                  <h2 className="font-display text-base font-bold text-[#0D1628]">
                    4-Step Visa Application Funnel
                  </h2>
                  <div className="space-y-3">
                    {STEP_DEFINITIONS.map((step) => {
                      const count = metrics.byStep[step.stepNumber] || 0;
                      const pct =
                        metrics.total > 0
                          ? Math.round((count / metrics.total) * 100)
                          : 0;
                      return (
                        <div key={step.stepNumber} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#0D1628]">
                              Step 0{step.stepNumber} · {step.name}
                            </span>
                            <span className="font-mono text-[#54637D] tabular-nums">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#E9EDF4] overflow-hidden">
                            <div
                              className="h-full bg-[#1E40AF] rounded-full transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-[#E2E7F0] p-6 space-y-4">
                  <h2 className="font-display text-base font-bold text-[#0D1628]">
                    Applicants by Study Corridor
                  </h2>
                  <div className="space-y-3">
                    {(['UK', 'Germany', 'Malaysia', 'Dubai'] as CountryId[]).map(
                      (c) => {
                        const count = metrics.byCountry[c];
                        const pct =
                          metrics.total > 0
                            ? Math.round((count / metrics.total) * 100)
                            : 0;
                        return (
                          <div key={c} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-[#0D1628]">
                                {c} Corridor
                              </span>
                              <span className="font-mono text-[#54637D] tabular-nums">
                                {count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-[#E9EDF4] overflow-hidden">
                              <div
                                className="h-full bg-[#0D1628] rounded-full transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* APPLICANTS TAB (and split detail panel) */}
          {(activeTab === 'applicants' || activeTab === 'overview') && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <div
                className={`${
                  selectedApplicant && editForm ? 'xl:col-span-7' : 'xl:col-span-12'
                } bg-white rounded-xl border border-[#E2E7F0] overflow-hidden`}
              >
                <div className="p-4 sm:p-5 border-b border-[#E2E7F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-[#54637D] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search name, registered email, university..."
                      className="w-full pl-9 pr-3 py-2 text-xs border border-[#E2E7F0] rounded-lg focus:outline-2 focus:outline-[#1E40AF]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filter by corridor"
                      value={countryFilter}
                      onChange={(e) =>
                        setCountryFilter(
                          e.target.value as 'ALL' | CountryId | 'Multiple'
                        )
                      }
                      className="px-3 py-2 text-xs font-medium border border-[#E2E7F0] rounded-lg bg-white"
                    >
                      <option value="ALL">All Corridors</option>
                      {COUNTRIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Filter by step"
                      value={stepFilter}
                      onChange={(e) =>
                        setStepFilter(
                          e.target.value === 'ALL'
                            ? 'ALL'
                            : (Number(e.target.value) as 1 | 2 | 3 | 4)
                        )
                      }
                      className="px-3 py-2 text-xs font-medium border border-[#E2E7F0] rounded-lg bg-white"
                    >
                      <option value="ALL">All Steps (1–4)</option>
                      <option value={1}>Step 1 · Pre-Audit</option>
                      <option value={2}>Step 2 · Admission</option>
                      <option value={3}>Step 3 · Visa Filing</option>
                      <option value={4}>Step 4 · Decision</option>
                    </select>
                  </div>
                </div>

                {loadingData ? (
                  <div className="p-6 space-y-3">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-11 rounded bg-slate-100 animate-pulse"
                      />
                    ))}
                  </div>
                ) : filteredApplicants.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <p className="text-sm font-semibold text-[#0D1628]">
                      No applicant records match your filter yet
                    </p>
                    <p className="text-xs text-[#54637D] max-w-md mx-auto">
                      When students submit documents, pay step fees, schedule Zoom calls, or leave contact queries on the portal, they automatically appear here—or add a candidate manually.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowAddModal(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1E40AF] hover:bg-[#17328B] rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add First Applicant
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E7F0] bg-[#F8F9FB] text-[#54637D]">
                          <th className="py-3 px-4 font-semibold">Applicant</th>
                          <th className="py-3 px-4 font-semibold">Corridor</th>
                          <th className="py-3 px-4 font-semibold">Current Step</th>
                          <th className="py-3 px-4 font-semibold text-right">
                            Paid (INR)
                          </th>
                          <th className="py-3 px-4 font-semibold">Last Activity</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E7F0]">
                        {filteredApplicants.map((app) => {
                          const isSelected = app.applicantId === selectedId;
                          return (
                            <tr
                              key={app.applicantId}
                              onClick={() => setSelectedId(app.applicantId)}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#1E40AF]/[0.06]'
                                  : 'hover:bg-[#F8F9FB]'
                              }`}
                            >
                              <td className="py-3 px-4">
                                <p className="font-semibold text-[#0D1628]">
                                  {app.fullName}
                                </p>
                                <p className="font-mono text-[11px] text-[#54637D]">
                                  {app.email}
                                </p>
                              </td>
                              <td className="py-3 px-4 font-medium text-[#0D1628]">
                                {app.targetCountry}
                              </td>
                              <td className="py-3 px-4">
                                <p className="font-mono font-semibold text-[#1E40AF] tabular-nums">
                                  Step 0{app.currentStep}/04
                                </p>
                                <p className="text-[11px] text-[#54637D]">
                                  {app.overallStatus}
                                </p>
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-semibold text-[#0D1628] tabular-nums">
                                {formatInr(app.totalPaidInr || 0)}
                              </td>
                              <td className="py-3 px-4 max-w-[200px]">
                                <p className="font-medium text-[#0D1628] truncate">
                                  {app.lastActivityType}
                                </p>
                                <p className="text-[11px] text-[#54637D] truncate">
                                  {app.lastActivitySummary}
                                </p>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Applicant Detail & Step-Wise Notification Editor */}
              {selectedApplicant && editForm && (
                <div className="xl:col-span-5 bg-white rounded-xl border border-[#E2E7F0] p-6 space-y-5">
                  <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E2E7F0]">
                    <div className="min-w-0">
                      <p className="text-[11px] font-mono text-[#54637D]">
                        {selectedApplicant.applicantId}
                      </p>
                      <h3 className="font-display text-lg font-bold text-[#0D1628] truncate">
                        {selectedApplicant.fullName}
                      </h3>
                      <p className="text-xs font-mono text-[#1E40AF] truncate">
                        {selectedApplicant.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      className="p-1.5 text-[#54637D] hover:text-[#0D1628] rounded-lg cursor-pointer"
                      aria-label="Close applicant details"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Activity Counters */}
                  <div className="grid grid-cols-4 gap-2 text-center text-xs bg-[#F8F9FB] rounded-lg p-3 border border-[#E2E7F0]">
                    <div>
                      <p className="text-[11px] text-[#54637D]">Docs</p>
                      <p className="font-mono font-bold text-[#0D1628] tabular-nums">
                        {selectedApplicant.docsCheckedCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#54637D]">Zoom</p>
                      <p className="font-mono font-bold text-[#0D1628] tabular-nums">
                        {selectedApplicant.zoomBookingsCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#54637D]">Queries</p>
                      <p className="font-mono font-bold text-[#0D1628] tabular-nums">
                        {selectedApplicant.queriesCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#54637D]">Paid</p>
                      <p className="font-mono font-bold text-[#0D1628] tabular-nums">
                        {formatInr(selectedApplicant.totalPaidInr)}
                      </p>
                    </div>
                  </div>

                  {/* Profile Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold text-[#42516B] mb-1">
                        Phone / WhatsApp
                      </label>
                      <input
                        type="text"
                        value={editForm.phone}
                        onChange={(e) =>
                          setEditForm({ ...editForm, phone: e.target.value })
                        }
                        className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#42516B] mb-1">
                        Target Corridor
                      </label>
                      <select
                        value={editForm.targetCountry}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            targetCountry: e.target.value as CountryId | 'Multiple',
                          })
                        }
                        className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg bg-white"
                      >
                        {COUNTRIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-[#42516B] mb-1">
                        University Shortlist
                      </label>
                      <input
                        type="text"
                        value={editForm.universityChoice}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            universityChoice: e.target.value,
                          })
                        }
                        placeholder="e.g., TU Munich / Univ. of Edinburgh"
                        className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#42516B] mb-1">
                        Target Intake
                      </label>
                      <input
                        type="text"
                        value={editForm.intake}
                        onChange={(e) =>
                          setEditForm({ ...editForm, intake: e.target.value })
                        }
                        className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg"
                      />
                    </div>
                  </div>

                  {/* 4-Step Pipeline Status Editor */}
                  <div className="space-y-2.5 pt-2 border-t border-[#E2E7F0]">
                    <p className="text-xs font-bold text-[#0D1628]">
                      Step-Wise Visa Application Status
                    </p>
                    {STEP_DEFINITIONS.map((step) => {
                      const val = editForm[step.field];
                      return (
                        <div
                          key={step.stepNumber}
                          className="flex items-center justify-between gap-3 py-1.5"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#0D1628]">
                              Step 0{step.stepNumber} · {step.name}
                            </p>
                            <p
                              className={`text-[11px] font-medium ${stepStatusColorClass(
                                val
                              )}`}
                            >
                              {val}
                            </p>
                          </div>
                          <select
                            aria-label={`Status for ${step.name}`}
                            value={val}
                            onChange={(e) => {
                              const nextVal = e.target.value as ApplicantStepStatus;
                              setEditForm({
                                ...editForm,
                                [step.field]: nextVal,
                              });
                              setNotifyStepNumber(step.stepNumber);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium border border-[#E2E7F0] rounded-lg bg-white shrink-0"
                          >
                            {STEP_STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>

                  {/* Registered Email Notification Controls */}
                  <div className="space-y-3 pt-3 border-t border-[#E2E7F0]">
                    <p className="text-xs font-bold text-[#0D1628]">
                      Notify Registered Email ({selectedApplicant.email})
                    </p>

                    <div className="grid grid-cols-1 gap-2.5 text-xs">
                      <select
                        aria-label="Select step to highlight in email"
                        value={notifyStepNumber}
                        onChange={(e) =>
                          setNotifyStepNumber(
                            Number(e.target.value) as 1 | 2 | 3 | 4
                          )
                        }
                        className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg bg-white"
                      >
                        {STEP_DEFINITIONS.map((s) => (
                          <option key={s.stepNumber} value={s.stepNumber}>
                            Notify Step 0{s.stepNumber}: {s.name} (
                            {editForm[s.field]})
                          </option>
                        ))}
                      </select>

                      <textarea
                        rows={2}
                        value={notifyCustomNote}
                        onChange={(e) => setNotifyCustomNote(e.target.value)}
                        placeholder="Optional counselor remarks included in the email update..."
                        className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg resize-y"
                      />

                      <textarea
                        rows={2}
                        value={editForm.counselorNotes}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            counselorNotes: e.target.value,
                          })
                        }
                        placeholder="Internal counselor notes (stored in Firestore only)..."
                        className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg bg-[#F8F9FB] resize-y"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={savingApplicant}
                        onClick={() => void handleSaveApplicantAndNotify(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#1E40AF] hover:bg-[#17328B] rounded-lg disabled:opacity-60 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {savingApplicant
                          ? 'Saving & Dispatching...'
                          : 'Save & Notify Registered Email'}
                      </button>

                      <button
                        type="button"
                        disabled={savingApplicant}
                        onClick={() => void handleSaveApplicantAndNotify(false)}
                        className="px-3.5 py-2.5 text-xs font-semibold text-[#0D1628] bg-[#E9EDF4] hover:bg-slate-200 rounded-lg disabled:opacity-60 cursor-pointer"
                      >
                        Save Only
                      </button>
                    </div>

                    {lastMailtoFallback && (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs space-y-2">
                        <p className="text-amber-950 font-medium">
                          Logged in Cloud Firestore. Dispatch directly from your email client:
                        </p>
                        <a
                          href={lastMailtoFallback.href}
                          className="inline-flex items-center gap-1.5 font-semibold text-[#1E40AF] hover:underline"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          Open Email Draft for {lastMailtoFallback.recipient}
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* INTAKE EVENTS TAB */}
          {activeTab === 'events' && (
            <div className="bg-white rounded-xl border border-[#E2E7F0] overflow-hidden">
              <div className="p-5 border-b border-[#E2E7F0]">
                <h2 className="font-display text-lg font-bold text-[#0D1628]">
                  Live Portal Submission Events ({events.length})
                </h2>
                <p className="text-xs text-[#54637D] mt-0.5">
                  Every document evaluation, fee payment receipt, Zoom call, and contact query written directly from the portal into Cloud Firestore.
                </p>
              </div>
              {events.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#54637D]">
                  No portal events recorded in Cloud Firestore yet.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E7F0]">
                  {events.map((evt) => (
                    <div
                      key={evt.eventId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {evt.eventType === 'document_eval' ? (
                            <FileCheck2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          ) : evt.eventType === 'zoom_booking' ? (
                            <Video className="w-4 h-4 text-[#1E40AF] shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-[#0D1628] shrink-0" />
                          )}
                          <span className="font-semibold text-[#0D1628]">
                            {evt.title}
                          </span>
                          <span className="font-mono text-[#54637D]">
                            {evt.referenceId}
                          </span>
                          <span className="text-[#54637D]">
                            · {evt.targetCountry}
                          </span>
                        </div>
                        <p className="text-[#42516B]">
                          {evt.fullName} (<span className="font-mono">{evt.email}</span>) —{' '}
                          {evt.details}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {evt.amountInr > 0 && (
                          <span className="font-mono font-bold text-[#0D1628] tabular-nums">
                            {formatInr(evt.amountInr)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(evt.applicantKey);
                            setActiveTab('applicants');
                          }}
                          className="font-semibold text-[#1E40AF] hover:underline cursor-pointer"
                        >
                          Open Applicant
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* EMAIL AUDIT LOG TAB */}
          {activeTab === 'emails' && (
            <div className="bg-white rounded-xl border border-[#E2E7F0] overflow-hidden">
              <div className="p-5 border-b border-[#E2E7F0]">
                <h2 className="font-display text-lg font-bold text-[#0D1628]">
                  Registered-Email Notification Audit Log ({notifications.length})
                </h2>
                <p className="text-xs text-[#54637D] mt-0.5">
                  Immutable Firestore record of every step-wise application notification triggered for applicants.
                </p>
              </div>
              {notifications.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#54637D]">
                  No step-wise email notifications have been sent yet. Select an applicant and click &ldquo;Save &amp; Notify Registered Email&rdquo;.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E7F0]">
                  {notifications.map((n) => (
                    <div
                      key={n.notificationId}
                      className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="font-semibold text-[#0D1628]">
                          {n.subject}
                        </p>
                        <p className="text-[#42516B]">
                          To: <span className="font-mono">{n.recipientEmail}</span> ({n.studentName}) · Step 0{n.stepNumber} ({n.statusLabel})
                        </p>
                        <p className="text-[#54637D] line-clamp-2 whitespace-pre-line">
                          {n.message}
                        </p>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <span
                          className={`font-mono font-semibold ${
                            n.deliveryMethod === 'smtp'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {n.deliveryMethod === 'smtp'
                            ? 'SMTP Delivered'
                            : 'Logged / Mailto'}
                        </span>
                        <p className="text-[11px] text-[#54637D] tabular-nums">
                          {formatTimestamp(n.createdAt)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Add Applicant Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add new applicant"
          className="fixed inset-0 z-50 bg-[#091224]/60 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateApplicant}
            className="max-w-lg w-full bg-white rounded-xl border border-[#E2E7F0] p-6 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E7F0]">
              <h2 className="font-display text-lg font-bold text-[#0D1628]">
                Add Applicant to Cloud Firestore
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-[#54637D] hover:text-[#0D1628] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-[#42516B] mb-1">
                  Student Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="Riya Sharma"
                  className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#42516B] mb-1">
                  Registered Email *
                </label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="riya.sharma@example.in"
                  className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#42516B] mb-1">
                  Phone / WhatsApp
                </label>
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="+91 98110 11223"
                  className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#42516B] mb-1">
                  Destination Corridor
                </label>
                <select
                  value={newCountry}
                  onChange={(e) =>
                    setNewCountry(e.target.value as CountryId | 'Multiple')
                  }
                  className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg bg-white"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#42516B] mb-1">
                  Degree Level
                </label>
                <select
                  value={newDegree}
                  onChange={(e) =>
                    setNewDegree(
                      e.target.value as 'bachelors' | 'masters' | 'undecided'
                    )
                  }
                  className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg bg-white"
                >
                  <option value="masters">Master&apos;s</option>
                  <option value="bachelors">Bachelor&apos;s</option>
                  <option value="undecided">Undecided</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#42516B] mb-1">
                  Intake
                </label>
                <input
                  type="text"
                  value={newIntake}
                  onChange={(e) => setNewIntake(e.target.value)}
                  placeholder="Sep 2027"
                  className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-semibold text-[#42516B] mb-1">
                University Shortlist (Optional)
              </label>
              <input
                type="text"
                value={newUniversity}
                onChange={(e) => setNewUniversity(e.target.value)}
                placeholder="e.g., University of Edinburgh"
                className="w-full px-3 py-2 border border-[#E2E7F0] rounded-lg"
              />
            </div>

            {addError && (
              <p className="text-xs text-red-700 font-medium">{addError}</p>
            )}

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 text-xs font-semibold text-[#42516B] bg-[#F8F9FB] border border-[#E2E7F0] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingNew}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1E40AF] hover:bg-[#17328B] rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {creatingNew ? 'Saving...' : 'Create Applicant'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
