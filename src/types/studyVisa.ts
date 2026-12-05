export type CountryId = 'UK' | 'Germany' | 'Malaysia' | 'Dubai';

export type DegreeLevel = 'bachelors' | 'masters';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface DestinationProfile {
  id: CountryId;
  name: string;
  regionLabel: string;
  imagePath: string;
  visaProgram: string;
  visaFeeLocal: string;
  visaFeeInr: number;
  tuitionRangeInr: {
    bachelors: [number, number];
    masters: [number, number];
  };
  livingCostAnnualInr: number;
  financialProofSummary: string;
  processingDays: string;
  partTimeRights: string;
  postStudyWork: string;
  indianStudentHighlights: string[];
  ieltsWaiverNote: string;
  mandatoryCheck: string;
}

export interface VisaUpdateItem {
  id: string;
  country: CountryId;
  title: string;
  effectiveWindow: string;
  category: 'Financial Proof' | 'Processing & Portals' | 'Post-Study Work' | 'Mandatory Screening';
  summary: string;
  actionForIndians: string;
  sourceName: string;
  sourceUrl?: string;
}

export interface UniversityRankingItem {
  id: string;
  country: CountryId;
  name: string;
  city: string;
  institutionType: 'Public' | 'Private' | 'Branch Campus';
  qsWorldRank: number;
  annualTuitionInr: number;
  localTuitionLabel: string;
  popularPrograms: string[];
  indianIeltsWaiver: boolean;
  intakes: string;
  scholarshipMax: string;
}

export interface DocumentChecklistItem {
  id: string;
  title: string;
  requiredFor: string;
  acceptedFormats: string;
  indianSpecificRule: string;
}

export interface DocumentVerificationRecord {
  id: string;
  studentName: string;
  email: string;
  targetCountry: CountryId;
  documentType: string;
  fileName: string;
  mimeType: string;
  status: 'Verified' | 'Needs Attention' | 'Pending Manual Review';
  summary: string;
  findings: string[];
  checkedAt: string;
}

export type PaymentStepId =
  | 'pre_audit'
  | 'university_filing'
  | 'visa_filing'
  | 'embassy_remittance';

export interface PaymentStep {
  id: PaymentStepId;
  stepNumber: number;
  name: string;
  stageLabel: string;
  requiresVerificationRecommended: boolean;
  feeInr: number;
  gstApplicable: boolean;
  turnaround: string;
  description: string;
}

export interface PaymentOrder {
  orderId: string;
  signature: string;
  country: CountryId;
  stepIds: PaymentStepId[];
  stepNames: string[];
  fullName: string;
  email: string;
  phone: string;
  governmentFeeInr: number;
  advisoryFeeInr: number;
  gstInr: number;
  totalAmountInr: number;
  createdAt: string;
}

export interface PaymentReceipt {
  receiptId: string;
  orderId: string;
  paymentMethod: 'UPI' | 'Card' | 'NetBanking';
  maskedInstrument: string;
  country: CountryId;
  stepIds: PaymentStepId[];
  stepNames: string[];
  fullName: string;
  email: string;
  governmentFeeInr: number;
  advisoryFeeInr: number;
  gstInr: number;
  totalAmountInr: number;
  paidAt: string;
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  sources?: GroundingSource[];
  timestamp?: string;
  isFallback?: boolean;
  apiNotice?: string;
}

export interface ContactQueryTicket {
  ticketId: string;
  fullName: string;
  email: string;
  phone: string;
  targetCountry: CountryId | 'Multiple';
  queryTopic: string;
  message: string;
  submittedAt: string;
}

export interface ToastMessage {
  id: string;
  title: string;
  description: string;
  referenceId?: string;
}

export interface ZoomSlot {
  time: string;
  label: string;
  booked: boolean;
}

export interface ZoomMobileDispatch {
  phoneE164: string;
  digits: string;
  status: 'sent' | 'provider_unconfigured' | 'failed';
  channel: 'sms' | 'whatsapp' | 'whatsapp_link';
  providerMessageId?: string;
  dispatchedAt?: string;
  messagePreview: string;
  error?: string;
}

export interface ZoomMeetingBooking {
  bookingId: string;
  zoomMeetingId: string;
  topic: string;
  country: CountryId;
  studentName: string;
  email: string;
  phone: string;
  date: string;
  timeSlot: string;
  startTimeIso: string;
  durationMinutes: 15;
  timezone: string;
  joinUrl: string;
  passcode?: string;
  createdAt: string;
  mobileDispatch?: ZoomMobileDispatch;
}

export interface VisaSuccessStory {
  id: string;
  studentName: string;
  cityIndia: string;
  country: CountryId;
  university: string;
  program: string;
  intake: string;
  approvalDays: number;
  storyQuote: string;
  photoDataUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
}

export type ApplicantStepStatus =
  | 'Pending'
  | 'In Review'
  | 'Verified'
  | 'Action Required'
  | 'Completed';

export type ApplicantOverallStatus =
  | 'New Inquiry'
  | 'Document Evaluation'
  | 'Admission Filing'
  | 'Visa Processing'
  | 'Visa Approved'
  | 'On Hold';

export type ApplicantEventType =
  | 'document_eval'
  | 'payment_receipt'
  | 'zoom_booking'
  | 'contact_query';

export interface ApplicantRecord {
  applicantId: string;
  fullName: string;
  email: string;
  phone: string;
  targetCountry: CountryId | 'Multiple';
  degreeLevel: 'bachelors' | 'masters' | 'undecided';
  intake: string;
  universityChoice: string;
  currentStep: 1 | 2 | 3 | 4;
  step1Status: ApplicantStepStatus;
  step2Status: ApplicantStepStatus;
  step3Status: ApplicantStepStatus;
  step4Status: ApplicantStepStatus;
  overallStatus: ApplicantOverallStatus;
  totalPaidInr: number;
  docsCheckedCount: number;
  zoomBookingsCount: number;
  queriesCount: number;
  lastActivityType: string;
  lastActivitySummary: string;
  counselorNotes: string;
  ownerUid: string;
  lastNotifiedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ApplicantEventRecord {
  eventId: string;
  applicantKey: string;
  eventType: ApplicantEventType;
  fullName: string;
  email: string;
  phone: string;
  targetCountry: CountryId | 'Multiple';
  referenceId: string;
  title: string;
  details: string;
  amountInr: number;
  syncedToApplicant: boolean;
  ownerUid: string;
  createdAt?: unknown;
}

export interface EmailNotificationRecord {
  notificationId: string;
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
  createdAt?: unknown;
}

