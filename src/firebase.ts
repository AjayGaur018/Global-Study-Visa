import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type {
  ApplicantEventType,
  ApplicantOverallStatus,
  ApplicantRecord,
  ApplicantStepStatus,
  CountryId,
} from './types/studyVisa.ts';

export const ADMIN_EMAIL = 'mailtoajaygaur@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutFirebase() {
  return signOut(auth);
}

function simpleHashHex(input: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0');
}

export function toApplicantKey(email: string): string {
  const normalized = email.trim().toLowerCase();
  const slug = normalized
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const hash = simpleHashHex(normalized);
  return `app_${slug || 'student'}_${hash}`;
}

function clampStr(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export async function recordApplicantEvent(input: {
  eventType: ApplicantEventType;
  fullName: string;
  email: string;
  phone?: string;
  targetCountry: CountryId | 'Multiple';
  referenceId: string;
  title: string;
  details: string;
  amountInr?: number;
}): Promise<string> {
  const cleanEmail = clampStr(input.email.toLowerCase(), 120);
  const cleanName = clampStr(input.fullName, 100);
  if (cleanName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Valid applicant name and email are required to sync to cloud database.');
  }

  const eventId = `evt_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)
    .replace(/[^a-z0-9]/g, 'x')}`;
  const applicantKey = toApplicantKey(cleanEmail);
  const currentUser = auth.currentUser;
  const ownerUid =
    currentUser && currentUser.emailVerified ? currentUser.uid : '';

  const payload = {
    eventId,
    applicantKey,
    eventType: input.eventType,
    fullName: cleanName,
    email: cleanEmail,
    phone: clampStr(input.phone ?? '', 24),
    targetCountry: input.targetCountry,
    referenceId: clampStr(input.referenceId, 64) || 'GSV-REF',
    title: clampStr(input.title, 140) || 'Portal Activity',
    details: clampStr(input.details, 1600) || 'Submitted via portal',
    amountInr: Math.max(0, Math.min(5000000, Number(input.amountInr) || 0)),
    syncedToApplicant: false,
    ownerUid,
    createdAt: serverTimestamp(),
  };

  const docPath = `applicantEvents/${eventId}`;
  try {
    await setDoc(doc(db, 'applicantEvents', eventId), payload);
    return eventId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }
}

export async function upsertApplicantAsAdmin(
  applicant: Omit<ApplicantRecord, 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const docPath = `applicants/${applicant.applicantId}`;
  const cleanPayload = {
    applicantId: clampStr(applicant.applicantId, 128),
    fullName: clampStr(applicant.fullName, 100),
    email: clampStr(applicant.email.toLowerCase(), 120),
    phone: clampStr(applicant.phone, 24),
    targetCountry: applicant.targetCountry,
    degreeLevel: applicant.degreeLevel,
    intake: clampStr(applicant.intake, 40),
    universityChoice: clampStr(applicant.universityChoice, 120),
    currentStep: Math.min(4, Math.max(1, Math.round(applicant.currentStep))) as
      | 1
      | 2
      | 3
      | 4,
    step1Status: applicant.step1Status,
    step2Status: applicant.step2Status,
    step3Status: applicant.step3Status,
    step4Status: applicant.step4Status,
    overallStatus: applicant.overallStatus,
    totalPaidInr: Math.max(0, Math.min(5000000, Number(applicant.totalPaidInr) || 0)),
    docsCheckedCount: Math.max(0, Math.min(100, Math.round(applicant.docsCheckedCount || 0))),
    zoomBookingsCount: Math.max(0, Math.min(50, Math.round(applicant.zoomBookingsCount || 0))),
    queriesCount: Math.max(0, Math.min(100, Math.round(applicant.queriesCount || 0))),
    lastActivityType: clampStr(applicant.lastActivityType, 60) || 'Admin Update',
    lastActivitySummary:
      clampStr(applicant.lastActivitySummary, 300) || 'Updated by counselor desk',
    counselorNotes: clampStr(applicant.counselorNotes, 1000),
    ownerUid: clampStr(applicant.ownerUid, 128),
    lastNotifiedAt: clampStr(applicant.lastNotifiedAt, 40),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'applicants', cleanPayload.applicantId), {
        ...cleanPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'applicants', cleanPayload.applicantId), {
        fullName: cleanPayload.fullName,
        email: cleanPayload.email,
        phone: cleanPayload.phone,
        targetCountry: cleanPayload.targetCountry,
        degreeLevel: cleanPayload.degreeLevel,
        intake: cleanPayload.intake,
        universityChoice: cleanPayload.universityChoice,
        currentStep: cleanPayload.currentStep,
        step1Status: cleanPayload.step1Status,
        step2Status: cleanPayload.step2Status,
        step3Status: cleanPayload.step3Status,
        step4Status: cleanPayload.step4Status,
        overallStatus: cleanPayload.overallStatus,
        totalPaidInr: cleanPayload.totalPaidInr,
        docsCheckedCount: cleanPayload.docsCheckedCount,
        zoomBookingsCount: cleanPayload.zoomBookingsCount,
        queriesCount: cleanPayload.queriesCount,
        lastActivityType: cleanPayload.lastActivityType,
        lastActivitySummary: cleanPayload.lastActivitySummary,
        counselorNotes: cleanPayload.counselorNotes,
        ownerUid: cleanPayload.ownerUid,
        lastNotifiedAt: cleanPayload.lastNotifiedAt,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(
      err,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      docPath
    );
  }
}

export async function markEventSyncedAsAdmin(eventId: string): Promise<void> {
  const docPath = `applicantEvents/${eventId}`;
  try {
    await updateDoc(doc(db, 'applicantEvents', eventId), {
      syncedToApplicant: true,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function logEmailNotificationAsAdmin(input: {
  applicantId: string;
  recipientEmail: string;
  recipientOwnerUid: string;
  studentName: string;
  country: CountryId | 'Multiple';
  stepNumber: 1 | 2 | 3 | 4;
  stepName: string;
  statusLabel: ApplicantStepStatus;
  subject: string;
  message: string;
  deliveryMethod: 'smtp' | 'manual_mailto' | 'logged';
  sentByEmail: string;
}): Promise<string> {
  const notificationId = `notif_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)
    .replace(/[^a-z0-9]/g, 'x')}`;
  const docPath = `emailNotifications/${notificationId}`;
  try {
    await setDoc(doc(db, 'emailNotifications', notificationId), {
      notificationId,
      applicantId: clampStr(input.applicantId, 128),
      recipientEmail: clampStr(input.recipientEmail.toLowerCase(), 120),
      recipientOwnerUid: clampStr(input.recipientOwnerUid, 128),
      studentName: clampStr(input.studentName, 100),
      country: input.country,
      stepNumber: Math.min(4, Math.max(1, Math.round(input.stepNumber))),
      stepName: clampStr(input.stepName, 100),
      statusLabel: input.statusLabel,
      subject: clampStr(input.subject, 180),
      message: clampStr(input.message, 2000),
      deliveryMethod: input.deliveryMethod,
      sentByEmail: clampStr(input.sentByEmail.toLowerCase(), 120),
      createdAt: serverTimestamp(),
    });
    return notificationId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }
}

export function deriveOverallStatusFromSteps(
  s1: ApplicantStepStatus,
  s2: ApplicantStepStatus,
  s3: ApplicantStepStatus,
  s4: ApplicantStepStatus
): { currentStep: 1 | 2 | 3 | 4; overallStatus: ApplicantOverallStatus } {
  if (s4 === 'Completed' || s4 === 'Verified') {
    return { currentStep: 4, overallStatus: 'Visa Approved' };
  }
  if (s4 === 'In Review' || s3 === 'Completed' || s3 === 'Verified') {
    return { currentStep: 4, overallStatus: 'Visa Processing' };
  }
  if (s3 === 'In Review' || s2 === 'Completed' || s2 === 'Verified') {
    return { currentStep: 3, overallStatus: 'Visa Processing' };
  }
  if (s2 === 'In Review' || s1 === 'Completed' || s1 === 'Verified') {
    return { currentStep: 2, overallStatus: 'Admission Filing' };
  }
  if (s1 === 'In Review' || s1 === 'Action Required') {
    return { currentStep: 1, overallStatus: 'Document Evaluation' };
  }
  return { currentStep: 1, overallStatus: 'New Inquiry' };
}
