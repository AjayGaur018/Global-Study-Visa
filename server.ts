import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import nodemailer from 'nodemailer';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  BASELINE_UNIVERSITIES,
  BASELINE_VISA_UPDATES,
  DESTINATION_PROFILES,
  DOCUMENT_CHECKLISTS,
  EMBASSY_PORTAL_FEES_INR,
  PAYMENT_STEPS,
} from './src/data/destinations.ts';
import type {
  ContactQueryTicket,
  CountryId,
  DocumentVerificationRecord,
  GroundingSource,
  PaymentOrder,
  PaymentReceipt,
  PaymentStepId,
  UniversityRankingItem,
  VisaSuccessStory,
  VisaUpdateItem,
  ZoomMeetingBooking,
  ZoomMobileDispatch,
  ZoomSlot,
} from './src/types/studyVisa.ts';

const PORT = Number(process.env.PORT || 3000);
const VALID_COUNTRIES: CountryId[] = ['UK', 'Germany', 'Malaysia', 'Dubai'];
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

// Server-side signing secret with secure ephemeral fallback when unset
const PAYMENT_SIGNING_SECRET =
  process.env.PAYMENT_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isValidCountry(value: unknown): value is CountryId {
  return typeof value === 'string' && VALID_COUNTRIES.includes(value as CountryId);
}

const chatRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkChatRateLimit(ip: string): boolean {
  const now = Date.now();
  const key = ip || 'unknown';
  const bucket = chatRateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    chatRateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (bucket.count >= 25) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function parseGeminiError(error: unknown): {
  status: number;
  code: string;
  userMessage: string;
} {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (raw.includes('GEMINI_API_KEY is not configured')) {
    return {
      status: 503,
      code: 'API_KEY_MISSING',
      userMessage:
        'Live AI counselor is waiting for GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  let parsedCode = 0;
  let parsedStatus = '';
  try {
    const json = JSON.parse(raw) as {
      error?: { code?: number; status?: string; message?: string };
    };
    parsedCode = Number(json.error?.code ?? 0);
    parsedStatus = String(json.error?.status ?? '');
  } catch {
    // Non-JSON error text
  }

  if (
    parsedCode === 429 ||
    parsedStatus === 'RESOURCE_EXHAUSTED' ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('"code":429')
  ) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      userMessage:
        'Live AI counselor quota reached on the configured Gemini API key. Check quota or select a billing-enabled key in Settings > Secrets.',
    };
  }

  if (
    parsedCode === 400 && raw.includes('API_KEY_INVALID') ||
    parsedCode === 401 ||
    parsedCode === 403 ||
    parsedStatus === 'PERMISSION_DENIED' ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('PERMISSION_DENIED')
  ) {
    return {
      status: 503,
      code: 'API_KEY_INVALID',
      userMessage:
        'Gemini API key is invalid or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  if (parsedCode === 404 || parsedStatus === 'NOT_FOUND') {
    return {
      status: 502,
      code: 'MODEL_NOT_FOUND',
      userMessage: 'The configured AI model is temporarily unavailable.',
    };
  }

  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    userMessage: 'Live AI counselor could not respond right now. Please retry shortly.',
  };
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

async function generateStructuredJsonWithFallback<T>(params: {
  contents: string;
  schema: Record<string, unknown>;
  systemInstruction?: string;
}): Promise<{
  data: T;
  sources: GroundingSource[];
  modelUsed: string;
  grounded: boolean;
}> {
  const ai = getGeminiClient();
  const attempts: Array<{ model: string; useSearch: boolean }> = [
    { model: 'gemini-4-hydrogen', useSearch: true },
    { model: 'gemini-4-hydrogen', useSearch: false },
    { model: 'gemini-3.1-flash-lite', useSearch: false },
  ];

  let lastError: unknown = null;

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: params.contents,
        config: {
          ...(params.systemInstruction
            ? { systemInstruction: params.systemInstruction }
            : {}),
          ...(attempt.model === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          ...(attempt.useSearch ? { tools: [{ googleSearch: {} }] } : {}),
          responseMimeType: 'application/json',
          responseSchema: params.schema,
        },
      });

      const rawText = stripJsonFences(response.text ?? '');
      if (!rawText) {
        throw new Error('Model returned empty structured JSON.');
      }

      const data = JSON.parse(rawText) as T;
      const sources = attempt.useSearch ? extractGroundingSources(response) : [];
      return {
        data,
        sources,
        modelUsed: attempt.model,
        grounded: attempt.useSearch,
      };
    } catch (err) {
      lastError = err;
      const parsed = parseGeminiError(err);
      if (parsed.code === 'API_KEY_INVALID' || parsed.code === 'API_KEY_MISSING') {
        break;
      }
      if (i < attempts.length - 1) {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to generate live structured data.');
}

function buildVerifiedReferenceFallback(
  question: string,
  targetCountry?: string
): string {
  const q = question.toLowerCase();
  const focusCountry: CountryId = isValidCountry(targetCountry)
    ? targetCountry
    : q.includes('germany') || q.includes('aps') || q.includes('blocked')
    ? 'Germany'
    : q.includes('malaysia') || q.includes('emgs')
    ? 'Malaysia'
    : q.includes('dubai') || q.includes('uae') || q.includes('gdrfa')
    ? 'Dubai'
    : 'UK';

  const profile = DESTINATION_PROFILES.find((p) => p.id === focusCountry)!;
  const checklist = DOCUMENT_CHECKLISTS[focusCountry];
  const updates = BASELINE_VISA_UPDATES.filter((u) => u.country === focusCountry);

  const lines: string[] = [
    `Verified ${profile.name} Reference Guide (${profile.visaProgram}):`,
    `• Processing & Fee: ${profile.processingDays} · Visa Fee ${profile.visaFeeLocal} (~₹${profile.visaFeeInr.toLocaleString('en-IN')})`,
    `• Financial Proof: ${profile.financialProofSummary}`,
    `• Stay-Back & Work: ${profile.postStudyWork} · ${profile.partTimeRights}`,
    `• English / IELTS Waiver: ${profile.ieltsWaiverNote}`,
  ];

  if (q.includes('sop') || q.includes('admission') || q.includes('fee') || q.includes('cost')) {
    lines.push(
      `• Admissions & SOP Filing: Free (₹0 / No fee) year-round for up to 4 campuses; Document Pre-Audit is ₹4,999 + 18% GST and initial document evaluation is ₹0.`
    );
  }

  if (q.includes('doc') || q.includes('checklist') || q.includes('aps') || q.includes('passport') || q.includes('loan')) {
    lines.push(
      `• Key Required Documents (${focusCountry}): ${checklist.map((c) => c.title).join('; ')}.`
    );
  } else if (updates[0]) {
    lines.push(`• Latest Action Note: ${updates[0].actionForIndians}`);
  }

  lines.push(
    'You can upload documents for free evaluation in Document Verification or book a 15-minute Zoom call in Schedule 15-Minute Zoom Discussion.'
  );
  return lines.join('\n');
}

function extractGroundingSources(response: unknown): GroundingSource[] {
  const candidate = (response as { candidates?: Array<{ groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } }> })?.candidates?.[0];
  const chunks = candidate?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    if (!uri || seen.has(uri)) continue;
    try {
      const parsed = new URL(uri);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      seen.add(uri);
      sources.push({
        title: chunk.web?.title || parsed.hostname,
        uri,
      });
    } catch {
      // Ignore malformed URIs
    }
  }
  return sources.slice(0, 6);
}

function signOrderPayload(payload: string): string {
  return crypto
    .createHmac('sha256', PAYMENT_SIGNING_SECRET)
    .update(payload)
    .digest('hex');
}

function isValidLuhn(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

// In-memory session stores (stateless Cloud Run friendly; keyed cleanly)
const documentStore: DocumentVerificationRecord[] = [];
const orderStore = new Map<string, PaymentOrder>();
const receiptStore: PaymentReceipt[] = [];
const contactStore: ContactQueryTicket[] = [];
const zoomMeetingsStore: ZoomMeetingBooking[] = [];

const PHOTO_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ADMIN_SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
let claimedAdminHash: { salt: string; hash: string } | null = null;

function createAdminToken(): string {
  const exp = Date.now() + 8 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp })).toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(authHeader?: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (
    sig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))
  ) {
    return false;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as { role?: string; exp?: number };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function verifyAdminPasscode(passcode: string): boolean {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (envPasscode) {
    const a = crypto.createHash('sha256').update(passcode).digest();
    const b = crypto.createHash('sha256').update(envPasscode).digest();
    return crypto.timingSafeEqual(a, b);
  }
  if (!claimedAdminHash) return false;
  const derived = crypto.scryptSync(passcode, claimedAdminHash.salt, 64);
  const stored = Buffer.from(claimedAdminHash.hash, 'hex');
  return (
    derived.length === stored.length && crypto.timingSafeEqual(derived, stored)
  );
}

const successStoriesStore: VisaSuccessStory[] = [
  {
    id: 'GSV-STR-B204',
    studentName: 'Meera Krishnan',
    cityIndia: 'Chennai, Tamil Nadu',
    country: 'UK',
    university: 'University of Edinburgh',
    program: 'MSc Data Science',
    intake: 'September 2026',
    approvalDays: 14,
    storyQuote:
      'Used my SBI education loan sanction letter directly for UKVI financial proof and qualified for a CBSE English IELTS waiver. Visa vignette arrived in 14 working days.',
    photoDataUrl: '/src/assets/images/student_visa_celebration_1795892665552.jpg',
    status: 'approved',
    submittedAt: '2026-08-22T12:00:00.000Z',
    reviewedAt: '2026-08-23T09:10:00.000Z',
  },
  {
    id: 'GSV-STR-A101',
    studentName: 'Aarav Deshmukh',
    cityIndia: 'Pune, Maharashtra',
    country: 'Germany',
    university: 'Technical University of Munich (TUM)',
    program: 'MSc Informatics',
    intake: 'October 2026',
    approvalDays: 28,
    storyQuote:
      'Completed my APS verification in 7 weeks and opened my Expatrio blocked account with zero VFS objections. Pre-audit caught a semester transcript seal mismatch before submission.',
    photoDataUrl: '/src/assets/images/germany_students_campus_1795892664915.jpg',
    status: 'approved',
    submittedAt: '2026-09-14T10:15:00.000Z',
    reviewedAt: '2026-09-15T08:30:00.000Z',
  },
  {
    id: 'GSV-STR-C309',
    studentName: 'Kabir Malhotra',
    cityIndia: 'Bengaluru, Karnataka',
    country: 'Dubai',
    university: 'University of Birmingham Dubai',
    program: 'MSc Artificial Intelligence',
    intake: 'September 2026',
    approvalDays: 11,
    storyQuote:
      'Received my UAE entry permit in 11 days through university sponsorship without blocking ₹10L+ upfront. Smooth transition straight into Dubai Academic City.',
    photoDataUrl: '/src/assets/images/dubai_students_campus_1795892664472.jpg',
    status: 'approved',
    submittedAt: '2026-09-02T14:40:00.000Z',
    reviewedAt: '2026-09-03T11:00:00.000Z',
  },
];

const ZOOM_SLOT_TIMES = [
  { time: '10:00', label: '10:00 AM – 10:15 AM IST' },
  { time: '10:30', label: '10:30 AM – 10:45 AM IST' },
  { time: '11:00', label: '11:00 AM – 11:15 AM IST' },
  { time: '11:30', label: '11:30 AM – 11:45 AM IST' },
  { time: '12:00', label: '12:00 PM – 12:15 PM IST' },
  { time: '14:00', label: '02:00 PM – 02:15 PM IST' },
  { time: '14:30', label: '02:30 PM – 02:45 PM IST' },
  { time: '15:00', label: '03:00 PM – 03:15 PM IST' },
  { time: '15:30', label: '03:30 PM – 03:45 PM IST' },
  { time: '16:00', label: '04:00 PM – 04:15 PM IST' },
  { time: '16:30', label: '04:30 PM – 04:45 PM IST' },
  { time: '17:00', label: '05:00 PM – 05:15 PM IST' },
  { time: '17:30', label: '05:30 PM – 05:45 PM IST' },
  { time: '18:00', label: '06:00 PM – 06:15 PM IST' },
];

let cachedZoomToken: { token: string; expiresAt: number; credKey: string } | null = null;

function hasZoomCredentials(): boolean {
  return Boolean(
    process.env.ZOOM_ACCOUNT_ID?.trim() &&
      process.env.ZOOM_CLIENT_ID?.trim() &&
      process.env.ZOOM_CLIENT_SECRET?.trim()
  );
}

const ADMIN_ALLOWLIST_EMAIL = 'mailtoajaygaur@gmail.com';

function readFirebaseApiKey(): string | null {
  try {
    const raw = fs.readFileSync(
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      'utf8'
    );
    const parsed = JSON.parse(raw) as { apiKey?: string };
    return parsed.apiKey?.trim() || null;
  } catch {
    return null;
  }
}

async function verifyFirebaseAdminRequest(
  authHeader?: string
): Promise<{ ok: true; email: string; uid: string } | { ok: false; status: number; error: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Firebase admin authentication token is required.' };
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return { ok: false, status: 401, error: 'Empty authentication token.' };
  }
  const apiKey = readFirebaseApiKey();
  if (!apiKey) {
    return { ok: false, status: 500, error: 'Firebase configuration is unavailable on the server.' };
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!verifyRes.ok) {
      return { ok: false, status: 401, error: 'Invalid or expired Firebase session token.' };
    }
    const payload = (await verifyRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = payload.users?.[0];
    if (!user?.localId || !user?.email || user.emailVerified !== true) {
      return { ok: false, status: 403, error: 'A verified Google account is required.' };
    }
    if (user.email.toLowerCase() !== ADMIN_ALLOWLIST_EMAIL) {
      return {
        ok: false,
        status: 403,
        error: `Admin access restricted to ${ADMIN_ALLOWLIST_EMAIL}.`,
      };
    }
    return { ok: true, email: user.email, uid: user.localId };
  } catch {
    return { ok: false, status: 502, error: 'Unable to verify Firebase session token.' };
  }
}

function hasSmtpCredentials(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}

function normalizeMobileNumberE164(
  raw: string
): { e164: string; digits: string } | null {
  const cleaned = raw.replace(/[\s()-]/g, '').trim();
  if (!cleaned) return null;

  let digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (!/^\d{8,15}$/.test(digits)) return null;

  // Handle common Indian 10-digit or leading-0 mobile numbers
  if (!cleaned.startsWith('+')) {
    if (digits.length === 10 && /^[6-9]/.test(digits)) {
      digits = `91${digits}`;
    } else if (digits.length === 11 && digits.startsWith('0') && /^0[6-9]/.test(digits)) {
      digits = `91${digits.slice(1)}`;
    }
  }

  return {
    e164: `+${digits}`,
    digits,
  };
}

function hasTwilioCredentials(): boolean {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim() ?? '';
  const token = process.env.TWILIO_AUTH_TOKEN?.trim() ?? '';
  const fromSms = process.env.TWILIO_FROM_NUMBER?.trim() ?? '';
  const fromWa = process.env.TWILIO_WHATSAPP_FROM?.trim() ?? '';
  return Boolean(/^AC[a-f0-9]{32}$/i.test(sid) && token && (fromSms || fromWa));
}

function buildZoomMobileMessage(booking: ZoomMeetingBooking): string {
  const passcodeLine = booking.passcode ? ` | Passcode: ${booking.passcode}` : '';
  return `Global Study Visa: Hi ${booking.studentName}, your 15-min ${booking.country} Zoom discussion (${booking.topic}) is scheduled for ${booking.date} at ${booking.timeSlot} IST.${passcodeLine} Join link: ${booking.joinUrl} (Ref: ${booking.bookingId})`;
}

async function dispatchZoomLinkToMobile(
  booking: ZoomMeetingBooking,
  preferredChannel?: 'sms' | 'whatsapp'
): Promise<ZoomMobileDispatch> {
  const normalized = normalizeMobileNumberE164(booking.phone);
  const messagePreview = buildZoomMobileMessage(booking);

  if (!normalized) {
    return {
      phoneE164: booking.phone,
      digits: booking.phone.replace(/\D/g, ''),
      status: 'failed',
      channel: 'whatsapp_link',
      messagePreview,
      error: 'Registered mobile number could not be formatted to E.164.',
    };
  }

  const sid = process.env.TWILIO_ACCOUNT_SID?.trim() ?? '';
  const token = process.env.TWILIO_AUTH_TOKEN?.trim() ?? '';
  const fromSms = process.env.TWILIO_FROM_NUMBER?.trim() ?? '';
  const fromWa = process.env.TWILIO_WHATSAPP_FROM?.trim() ?? '';

  if (!/^AC[a-f0-9]{32}$/i.test(sid) || !token || (!fromSms && !fromWa)) {
    return {
      phoneE164: normalized.e164,
      digits: normalized.digits,
      status: 'provider_unconfigured',
      channel: 'whatsapp_link',
      messagePreview,
    };
  }

  const useWhatsApp =
    preferredChannel === 'whatsapp'
      ? Boolean(fromWa)
      : preferredChannel === 'sms'
      ? !fromSms && Boolean(fromWa)
      : Boolean(!fromSms && fromWa);

  const channel: 'sms' | 'whatsapp' = useWhatsApp ? 'whatsapp' : 'sms';
  const fromValue = useWhatsApp
    ? fromWa.startsWith('whatsapp:')
      ? fromWa
      : `whatsapp:${fromWa}`
    : fromSms;
  const toValue = useWhatsApp ? `whatsapp:${normalized.e164}` : normalized.e164;

  try {
    const authHeader = Buffer.from(`${sid}:${token}`).toString('base64');
    const formBody = new URLSearchParams({
      From: fromValue,
      To: toValue,
      Body: messagePreview,
    });

    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
    const res = await fetch(twilioUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody.toString(),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[twilio-dispatch] Delivery failed (${res.status}): ${errText.slice(0, 250)}`);
      return {
        phoneE164: normalized.e164,
        digits: normalized.digits,
        status: 'failed',
        channel,
        messagePreview,
        error: `Mobile gateway returned HTTP ${res.status}. Verify Twilio sender credentials in Settings > Secrets.`,
      };
    }

    const data = (await res.json()) as { sid?: string };
    return {
      phoneE164: normalized.e164,
      digits: normalized.digits,
      status: 'sent',
      channel,
      providerMessageId: data.sid,
      dispatchedAt: new Date().toISOString(),
      messagePreview,
    };
  } catch (err) {
    console.error('[twilio-dispatch] Network error:', err);
    return {
      phoneE164: normalized.e164,
      digits: normalized.digits,
      status: 'failed',
      channel,
      messagePreview,
      error: 'Unable to reach mobile SMS/WhatsApp gateway right now.',
    };
  }
}

const mobileDispatchCounts = new Map<string, number>();

async function getZoomAccessToken(forceRefresh = false): Promise<string> {
  const accountId = process.env.ZOOM_ACCOUNT_ID?.trim();
  const clientId = process.env.ZOOM_CLIENT_ID?.trim();
  const clientSecret = process.env.ZOOM_CLIENT_SECRET?.trim();

  if (!accountId || !clientId || !clientSecret) {
    throw new Error(
      'Zoom API credentials (ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET) are not configured in Settings > Secrets.'
    );
  }

  const credKey = crypto
    .createHash('sha256')
    .update(`${accountId}:${clientId}:${clientSecret}`)
    .digest('hex');

  if (
    !forceRefresh &&
    cachedZoomToken &&
    cachedZoomToken.credKey === credKey &&
    Date.now() < cachedZoomToken.expiresAt
  ) {
    return cachedZoomToken.token;
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'account_credentials',
    account_id: accountId,
  });

  const res = await fetch('https://zoom.us/oauth/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    cachedZoomToken = null;
    const errText = await res.text().catch(() => '');
    console.error(`[zoom-oauth] Token exchange failed (${res.status}): ${errText.slice(0, 300)}`);
    throw new Error(
      `Zoom OAuth authentication failed (${res.status}). Verify ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, and ZOOM_CLIENT_SECRET in Settings > Secrets.`
    );
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    cachedZoomToken = null;
    throw new Error('Zoom OAuth response did not include an access_token.');
  }

  const ttlMs = Math.max(60, (data.expires_in ?? 3600) - 60) * 1000;
  cachedZoomToken = {
    token: data.access_token,
    expiresAt: Date.now() + ttlMs,
    credKey,
  };
  return data.access_token;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  // Health probe for Cloud Run & Load Balancer
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'globalstudyvisa-api',
      domain: 'www.globalstudyvisa.in',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/robots.txt', (_req: Request, res: Response) => {
    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /api/',
        'Sitemap: https://www.globalstudyvisa.in/sitemap.xml',
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (_req: Request, res: Response) => {
    const lastmod = new Date().toISOString().slice(0, 10);
    res.type('application/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>https://www.globalstudyvisa.in/</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`
    );
  });

  // 1. Real-time Visa Requirement Updates API (with optional live Google Search grounding)
  app.get('/api/visa-updates', async (req: Request, res: Response) => {
    const countryParam = typeof req.query.country === 'string' ? req.query.country : 'all';
    const refresh = req.query.refresh === 'true';

    const filteredBaseline =
      countryParam !== 'all' && isValidCountry(countryParam)
        ? BASELINE_VISA_UPDATES.filter((item) => item.country === countryParam)
        : BASELINE_VISA_UPDATES;

    if (!refresh) {
      return res.json({
        mode: 'curated-reference',
        updatedAt: new Date().toISOString(),
        updates: filteredBaseline,
        sources: [],
      });
    }

    try {
      const targetScope =
        countryParam !== 'all' && isValidCountry(countryParam)
          ? countryParam
          : 'United Kingdom, Germany, Malaysia, and Dubai (UAE)';

      const result = await generateStructuredJsonWithFallback<{
        updates?: Array<Omit<VisaUpdateItem, 'id'>>;
      }>({
        contents: `Retrieve the latest official 2026/2027 student visa requirements, financial proof thresholds (GBP, EUR, MYR, AED), APS/CAS/EMGS/GDRFA processing rules, and post-study work updates for Indian students applying to ${targetScope}. Summarize each country clearly with concrete numbers and immediate action steps for Indian applicants.`,
        systemInstruction:
          'You are a study-abroad immigration data compiler for Indian students. Return verified, accurate 2026/2027 figures in strict JSON matching the requested schema.',
        schema: {
          type: Type.OBJECT,
          properties: {
            updates: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  country: { type: Type.STRING, description: 'One of UK, Germany, Malaysia, Dubai' },
                  title: { type: Type.STRING },
                  effectiveWindow: { type: Type.STRING },
                  category: {
                    type: Type.STRING,
                    description: 'One of Financial Proof, Processing & Portals, Post-Study Work, Mandatory Screening',
                  },
                  summary: { type: Type.STRING },
                  actionForIndians: { type: Type.STRING },
                  sourceName: { type: Type.STRING },
                },
                required: ['country', 'title', 'effectiveWindow', 'category', 'summary', 'actionForIndians', 'sourceName'],
              },
            },
          },
          required: ['updates'],
        },
      });

      const validUpdates: VisaUpdateItem[] = (result.data.updates ?? [])
        .filter(
          (u) =>
            isValidCountry(u.country) &&
            (countryParam === 'all' || !isValidCountry(countryParam) || u.country === countryParam)
        )
        .map((u, idx) => ({
          id: `live-upd-${Date.now()}-${idx}`,
          country: u.country,
          title: u.title,
          effectiveWindow: u.effectiveWindow,
          category:
            u.category === 'Financial Proof' ||
            u.category === 'Processing & Portals' ||
            u.category === 'Post-Study Work' ||
            u.category === 'Mandatory Screening'
              ? u.category
              : 'Processing & Portals',
          summary: u.summary,
          actionForIndians: u.actionForIndians,
          sourceName: u.sourceName,
          sourceUrl: result.sources[idx]?.uri ?? result.sources[0]?.uri,
        }));

      return res.json({
        mode: result.grounded ? 'live-grounded' : 'ai-refreshed',
        modelUsed: result.modelUsed,
        updatedAt: new Date().toISOString(),
        updates: validUpdates.length > 0 ? validUpdates : filteredBaseline,
        sources: result.sources,
      });
    } catch (error) {
      const parsedErr = parseGeminiError(error);
      const httpStatus = parsedErr.status === 502 ? 500 : parsedErr.status;
      return res.status(httpStatus).json({
        error: parsedErr.userMessage,
        code: parsedErr.code,
        updates: filteredBaseline,
        sources: [],
      });
    }
  });

  // 2. University Ranking Data API (with live QS Ranking refresh via Gemini Google Search)
  app.get('/api/university-rankings', async (req: Request, res: Response) => {
    const countryParam = typeof req.query.country === 'string' ? req.query.country : 'all';
    const refresh = req.query.refresh === 'true';

    const filteredBaseline =
      countryParam !== 'all' && isValidCountry(countryParam)
        ? BASELINE_UNIVERSITIES.filter((u) => u.country === countryParam)
        : BASELINE_UNIVERSITIES;

    if (!refresh) {
      return res.json({
        mode: 'curated-reference',
        updatedAt: new Date().toISOString(),
        universities: filteredBaseline,
        sources: [],
      });
    }

    try {
      const targetScope =
        countryParam !== 'all' && isValidCountry(countryParam)
          ? countryParam
          : 'UK, Germany, Malaysia, and Dubai (UAE)';

      const result = await generateStructuredJsonWithFallback<{
        universities?: Array<Omit<UniversityRankingItem, 'id'>>;
      }>({
        contents: `Fetch current QS World University Rankings, institution type (Public, Private, or Branch Campus — ensure Public universities are prominently included), realistic annual international tuition in INR (integer), local currency tuition label, popular STEM/Business programs, Indian CBSE/ISC IELTS waiver status, intake months, and key merit scholarships for top universities in ${targetScope}. Include 4 top universities per requested country.`,
        systemInstruction:
          'You are an international higher-education rankings analyst for Indian applicants. Return accurate QS ranking and tuition JSON matching the requested schema.',
        schema: {
          type: Type.OBJECT,
          properties: {
            universities: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  country: { type: Type.STRING, description: 'One of UK, Germany, Malaysia, Dubai' },
                  name: { type: Type.STRING },
                  city: { type: Type.STRING },
                  institutionType: {
                    type: Type.STRING,
                    description: 'Must be Public, Private, or Branch Campus',
                  },
                  qsWorldRank: { type: Type.INTEGER },
                  annualTuitionInr: { type: Type.INTEGER },
                  localTuitionLabel: { type: Type.STRING },
                  popularPrograms: { type: Type.ARRAY, items: { type: Type.STRING } },
                  indianIeltsWaiver: { type: Type.BOOLEAN },
                  intakes: { type: Type.STRING },
                  scholarshipMax: { type: Type.STRING },
                },
                required: [
                  'country',
                  'name',
                  'city',
                  'institutionType',
                  'qsWorldRank',
                  'annualTuitionInr',
                  'localTuitionLabel',
                  'popularPrograms',
                  'indianIeltsWaiver',
                  'intakes',
                  'scholarshipMax',
                ],
              },
            },
          },
          required: ['universities'],
        },
      });

      const liveUnis: UniversityRankingItem[] = (result.data.universities ?? [])
        .filter(
          (u) =>
            isValidCountry(u.country) &&
            (countryParam === 'all' || !isValidCountry(countryParam) || u.country === countryParam)
        )
        .map((u, idx) => ({
          id: `live-uni-${Date.now()}-${idx}`,
          country: u.country,
          name: u.name,
          city: u.city,
          institutionType:
            u.institutionType === 'Public' ||
            u.institutionType === 'Private' ||
            u.institutionType === 'Branch Campus'
              ? u.institutionType
              : 'Public',
          qsWorldRank: Number(u.qsWorldRank) || 100,
          annualTuitionInr: Number(u.annualTuitionInr) || 1200000,
          localTuitionLabel: u.localTuitionLabel,
          popularPrograms: Array.isArray(u.popularPrograms) ? u.popularPrograms.slice(0, 3) : [],
          indianIeltsWaiver: Boolean(u.indianIeltsWaiver),
          intakes: u.intakes,
          scholarshipMax: u.scholarshipMax,
        }));

      return res.json({
        mode: result.grounded ? 'live-grounded' : 'ai-refreshed',
        modelUsed: result.modelUsed,
        updatedAt: new Date().toISOString(),
        universities: liveUnis.length > 0 ? liveUnis : filteredBaseline,
        sources: result.sources,
      });
    } catch (error) {
      const parsedErr = parseGeminiError(error);
      const httpStatus = parsedErr.status === 502 ? 500 : parsedErr.status;
      return res.status(httpStatus).json({
        error: parsedErr.userMessage,
        code: parsedErr.code,
        universities: filteredBaseline,
        sources: [],
      });
    }
  });

  // 3. Document Verification Portal API
  app.get('/api/documents/checklist', (req: Request, res: Response) => {
    const country = req.query.country;
    if (!isValidCountry(country)) {
      return res.status(400).json({ error: 'Valid country query parameter is required (UK, Germany, Malaysia, Dubai).' });
    }
    return res.json({
      country,
      items: DOCUMENT_CHECKLISTS[country],
    });
  });

  app.get('/api/documents/submissions', (_req: Request, res: Response) => {
    return res.json({
      submissions: documentStore.slice(0, 20),
    });
  });

  app.post('/api/documents/verify', async (req: Request, res: Response) => {
    const body = req.body as {
      studentName?: string;
      email?: string;
      targetCountry?: string;
      documentType?: string;
      fileName?: string;
      mimeType?: string;
      fileBase64?: string;
      notes?: string;
    };

    const studentName = (body.studentName ?? '').trim();
    const email = (body.email ?? '').trim();
    const targetCountry = body.targetCountry;
    const documentType = (body.documentType ?? '').trim();
    const fileName = path.basename((body.fileName ?? '').trim());
    const mimeType = (body.mimeType ?? '').trim();
    const fileBase64 = (body.fileBase64 ?? '').trim();
    const notes = (body.notes ?? '').trim().slice(0, 600);

    if (!studentName || studentName.length < 2) {
      return res.status(400).json({ error: 'Please enter the student full name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!isValidCountry(targetCountry)) {
      return res.status(400).json({ error: 'Invalid target country selected.' });
    }
    if (!documentType) {
      return res.status(400).json({ error: 'Please select the document type.' });
    }
    if (!fileName || !ALLOWED_MIME_TYPES.has(mimeType)) {
      return res.status(400).json({ error: 'Upload a valid PDF, JPG, PNG, or WEBP file.' });
    }
    if (!fileBase64 || fileBase64.length > 7_500_000) {
      return res.status(400).json({ error: 'Document payload is missing or exceeds the 5 MB upload limit.' });
    }

    try {
      const ai = getGeminiClient();
      const prompt = `You are a strict Indian student visa compliance officer verifying a student's "${documentType}" for a ${targetCountry} student visa application.
File Name: ${fileName}
Applicant Name: ${studentName}
Applicant Notes: ${notes || 'None'}

Inspect the attached document thoroughly.
1. Confirm whether the file matches "${documentType}" and is legible.
2. Check for critical Indian applicant compliance issues (e.g., passport validity/blank pages, UKVI 28-day balance/bank stamp, Germany APS QR code or EUR 11,904 blocked account confirmation, Malaysia EMGS health/photo rules, Dubai attestation/deposit details).
3. Assign status strictly as one of: "Verified", "Needs Attention", or "Pending Manual Review".
4. Provide a concise 1-2 sentence summary and 3 concrete itemized findings.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: fileBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              status: {
                type: Type.STRING,
                description: 'Must be Verified, Needs Attention, or Pending Manual Review',
              },
              summary: { type: Type.STRING },
              findings: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['status', 'summary', 'findings'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        status?: string;
        summary?: string;
        findings?: string[];
      };

      const normalizedStatus: DocumentVerificationRecord['status'] =
        parsed.status === 'Verified' ||
        parsed.status === 'Needs Attention' ||
        parsed.status === 'Pending Manual Review'
          ? parsed.status
          : 'Pending Manual Review';

      const record: DocumentVerificationRecord = {
        id: `GSV-DOC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        studentName,
        email,
        targetCountry,
        documentType,
        fileName,
        mimeType,
        status: normalizedStatus,
        summary: parsed.summary || 'Document reviewed against country checklist.',
        findings: Array.isArray(parsed.findings) ? parsed.findings.slice(0, 5) : [],
        checkedAt: new Date().toISOString(),
      };

      documentStore.unshift(record);
      return res.status(201).json({ record });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Document verification service unavailable.';
      return res.status(502).json({
        error: `Document verification could not complete: ${message}`,
      });
    }
  });

  // 4. Secure Application Fee Payment Gateway API (Individual & Milestone Steps)
  app.get('/api/payments/fee-schedule', (_req: Request, res: Response) => {
    return res.json({
      steps: PAYMENT_STEPS,
      embassyFees: EMBASSY_PORTAL_FEES_INR,
      gstRatePercent: 18,
    });
  });

  app.get('/api/payments/receipts', (_req: Request, res: Response) => {
    return res.json({ receipts: receiptStore.slice(0, 20) });
  });

  app.post('/api/payments/create-order', (req: Request, res: Response) => {
    const body = req.body as {
      country?: string;
      stepIds?: unknown;
      fullName?: string;
      email?: string;
      phone?: string;
    };

    if (!isValidCountry(body.country)) {
      return res.status(400).json({ error: 'Please select a valid study destination.' });
    }

    const rawSteps = Array.isArray(body.stepIds) ? body.stepIds : [];
    const validStepMap = new Map(PAYMENT_STEPS.map((s) => [s.id, s]));
    const uniqueStepIds: PaymentStepId[] = [];
    for (const id of rawSteps) {
      if (typeof id === 'string' && validStepMap.has(id as PaymentStepId)) {
        const typedId = id as PaymentStepId;
        if (!uniqueStepIds.includes(typedId)) {
          uniqueStepIds.push(typedId);
        }
      }
    }

    if (uniqueStepIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one fee step to pay.' });
    }

    const fullName = (body.fullName ?? '').trim();
    const email = (body.email ?? '').trim();
    const phone = (body.phone ?? '').trim();
    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Applicant full name is required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid email address is required for receipt delivery.' });
    }
    if (!/^[+\d\s-]{8,16}$/.test(phone)) {
      return res.status(400).json({ error: 'Valid Indian or international phone number is required.' });
    }

    // Authoritative server-side step fee calculation (never trust client amounts)
    const FREE_YEAR_ROUND_STEP_IDS = new Set<PaymentStepId>(['university_filing']);
    let advisoryFeeInr = 0;
    let governmentFeeInr = 0;
    const stepNames: string[] = [];

    for (const stepId of uniqueStepIds) {
      const step = validStepMap.get(stepId)!;
      stepNames.push(`Step ${step.stepNumber}: ${step.name}`);
      if (FREE_YEAR_ROUND_STEP_IDS.has(stepId)) {
        // Year-round invariant: Admission & SOP Filing is strictly ₹0 (No fee)
        continue;
      }
      if (stepId === 'embassy_remittance') {
        governmentFeeInr += EMBASSY_PORTAL_FEES_INR[body.country].amountInr;
      } else {
        advisoryFeeInr += step.feeInr;
      }
    }

    const gstInr = Math.round(advisoryFeeInr * 0.18);
    const totalAmountInr = advisoryFeeInr + gstInr + governmentFeeInr;

    if (totalAmountInr <= 0) {
      return res.status(400).json({
        error:
          'Admission & SOP Filing is Free (No fee) year-round. No payment checkout is required for ₹0 steps—select a payable milestone step if needed.',
      });
    }

    const orderId = `order_GSV_${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const signature = signOrderPayload(
      `${orderId}|${totalAmountInr}|${email}|${uniqueStepIds.join(',')}`
    );

    const order: PaymentOrder = {
      orderId,
      signature,
      country: body.country,
      stepIds: uniqueStepIds,
      stepNames,
      fullName,
      email,
      phone,
      governmentFeeInr,
      advisoryFeeInr,
      gstInr,
      totalAmountInr,
      createdAt: new Date().toISOString(),
    };
    orderStore.set(orderId, order);

    return res.status(201).json({ order });
  });

  app.post('/api/payments/verify-payment', (req: Request, res: Response) => {
    const body = req.body as {
      orderId?: string;
      signature?: string;
      paymentMethod?: 'UPI' | 'Card' | 'NetBanking';
      upiId?: string;
      cardNumber?: string;
      cardExpiry?: string;
      bankName?: string;
    };

    const order = body.orderId ? orderStore.get(body.orderId) : undefined;
    if (!order) {
      return res.status(404).json({ error: 'Payment order not found or expired.' });
    }

    const expectedSignature = signOrderPayload(
      `${order.orderId}|${order.totalAmountInr}|${order.email}|${order.stepIds.join(',')}`
    );
    if (
      typeof body.signature !== 'string' ||
      body.signature.length !== expectedSignature.length ||
      !crypto.timingSafeEqual(Buffer.from(body.signature), Buffer.from(expectedSignature))
    ) {
      return res.status(403).json({ error: 'Order signature verification failed.' });
    }

    if (order.totalAmountInr <= 0) {
      return res.status(400).json({
        error: 'Zero-amount orders (including free Admission & SOP Filing) do not require payment authorization.',
      });
    }

    let maskedInstrument = '';
    if (body.paymentMethod === 'UPI') {
      const upiId = (body.upiId ?? '').trim();
      if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) {
        return res.status(400).json({ error: 'Enter a valid UPI ID (e.g., student@okicici).' });
      }
      const [handle, provider] = upiId.split('@');
      maskedInstrument = `${handle.slice(0, 2)}***@${provider}`;
    } else if (body.paymentMethod === 'Card') {
      const digits = (body.cardNumber ?? '').replace(/\s+/g, '');
      const expiry = (body.cardExpiry ?? '').trim();
      if (!isValidLuhn(digits)) {
        return res.status(400).json({ error: 'Card number failed validation check.' });
      }
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
        return res.status(400).json({ error: 'Enter card expiry as MM/YY.' });
      }
      maskedInstrument = `Card ending •••• ${digits.slice(-4)}`;
    } else if (body.paymentMethod === 'NetBanking') {
      const bank = (body.bankName ?? '').trim();
      if (!bank) {
        return res.status(400).json({ error: 'Select an Indian banking partner.' });
      }
      maskedInstrument = `${bank} NetBanking`;
    } else {
      return res.status(400).json({ error: 'Unsupported payment method.' });
    }

    const receipt: PaymentReceipt = {
      receiptId: `RCPT-GSV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      orderId: order.orderId,
      paymentMethod: body.paymentMethod,
      maskedInstrument,
      country: order.country,
      stepIds: order.stepIds,
      stepNames: order.stepNames,
      fullName: order.fullName,
      email: order.email,
      governmentFeeInr: order.governmentFeeInr,
      advisoryFeeInr: order.advisoryFeeInr,
      gstInr: order.gstInr,
      totalAmountInr: order.totalAmountInr,
      paidAt: new Date().toISOString(),
    };

    receiptStore.unshift(receipt);
    orderStore.delete(order.orderId);

    return res.status(201).json({ receipt });
  });

  // 5. Contact Us & Student Query Desk API
  app.get('/api/contact', (_req: Request, res: Response) => {
    return res.json({ tickets: contactStore.slice(0, 20) });
  });

  app.post('/api/contact', (req: Request, res: Response) => {
    const body = req.body as {
      fullName?: string;
      email?: string;
      phone?: string;
      targetCountry?: string;
      queryTopic?: string;
      message?: string;
    };

    const fullName = (body.fullName ?? '').trim();
    const email = (body.email ?? '').trim();
    const phone = (body.phone ?? '').trim();
    const queryTopic = (body.queryTopic ?? '').trim();
    const message = (body.message ?? '').trim();

    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!/^[+\d\s-]{8,16}$/.test(phone)) {
      return res.status(400).json({ error: 'Please enter a valid mobile or WhatsApp number.' });
    }
    const targetCountry: CountryId | 'Multiple' = isValidCountry(body.targetCountry)
      ? body.targetCountry
      : 'Multiple';
    if (!queryTopic) {
      return res.status(400).json({ error: 'Please select a query topic.' });
    }
    if (message.length < 10 || message.length > 1500) {
      return res.status(400).json({
        error: 'Please write a message between 10 and 1,500 characters.',
      });
    }

    const ticket: ContactQueryTicket = {
      ticketId: `GSV-QRY-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      fullName,
      email,
      phone,
      targetCountry,
      queryTopic,
      message,
      submittedAt: new Date().toISOString(),
    };

    contactStore.unshift(ticket);
    return res.status(201).json({ ticket });
  });

  // 6. Zoom 15-Minute Discussion Scheduling API (Server-to-Server OAuth)
  app.get('/api/zoom/slots', (req: Request, res: Response) => {
    const dateParam = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    const selectedDate = dateRegex.test(dateParam)
      ? dateParam
      : new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    const bookedTimes = new Set(
      zoomMeetingsStore
        .filter((m) => m.date === selectedDate)
        .map((m) => m.timeSlot)
    );

    const slots: ZoomSlot[] = ZOOM_SLOT_TIMES.map((s) => ({
      time: s.time,
      label: s.label,
      booked: bookedTimes.has(s.time),
    }));

    return res.json({
      date: selectedDate,
      durationMinutes: 15,
      timezone: 'Asia/Kolkata',
      zoomApiConfigured: hasZoomCredentials(),
      mobileSmsConfigured: hasTwilioCredentials(),
      slots,
    });
  });

  app.get('/api/zoom/meetings', (_req: Request, res: Response) => {
    return res.json({
      zoomApiConfigured: hasZoomCredentials(),
      mobileSmsConfigured: hasTwilioCredentials(),
      meetings: zoomMeetingsStore.slice(0, 20),
    });
  });

  app.post('/api/zoom/meetings', async (req: Request, res: Response) => {
    const body = req.body as {
      studentName?: string;
      email?: string;
      phone?: string;
      country?: string;
      topic?: string;
      date?: string;
      timeSlot?: string;
      notes?: string;
      sendToMobile?: boolean;
    };

    const studentName = (body.studentName ?? '').trim();
    const email = (body.email ?? '').trim();
    const phone = (body.phone ?? '').trim();
    const country = body.country;
    const topic = (body.topic ?? '').trim();
    const date = (body.date ?? '').trim();
    const timeSlot = (body.timeSlot ?? '').trim();
    const notes = (body.notes ?? '').trim().slice(0, 500);
    const sendToMobile = body.sendToMobile !== false;

    if (studentName.length < 2) {
      return res.status(400).json({ error: 'Student full name is required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid email address is required for the Zoom invite.' });
    }
    const normalizedPhone = normalizeMobileNumberE164(phone);
    if (!normalizedPhone) {
      return res.status(400).json({
        error: 'Valid registered mobile or WhatsApp number is required (e.g., +91 98765 43210).',
      });
    }
    if (!isValidCountry(country)) {
      return res.status(400).json({ error: 'Select a valid study destination.' });
    }
    if (!topic) {
      return res.status(400).json({ error: 'Select a discussion topic.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Select a valid meeting date (YYYY-MM-DD).' });
    }
    if (!ZOOM_SLOT_TIMES.some((s) => s.time === timeSlot)) {
      return res.status(400).json({ error: 'Select a valid 15-minute IST slot.' });
    }

    const alreadyBooked = zoomMeetingsStore.some(
      (m) => m.date === date && m.timeSlot === timeSlot
    );
    if (alreadyBooked) {
      return res.status(409).json({
        error: 'This 15-minute slot has already been booked. Choose another slot.',
      });
    }

    if (!hasZoomCredentials()) {
      return res.status(503).json({
        error:
          'Zoom API credentials (ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET) are not configured in Settings > Secrets.',
        missingCredentials: true,
      });
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    if (date < todayIso) {
      return res.status(400).json({ error: 'Select today or a future meeting date.' });
    }

    const startTimeIso = `${date}T${timeSlot}:00+05:30`;

    try {
      const createMeetingPayload = JSON.stringify({
        topic: `Global Study Visa (15m): ${topic} — ${studentName} (${country})`,
        type: 2,
        start_time: startTimeIso,
        duration: 15,
        timezone: 'Asia/Kolkata',
        agenda: `Applicant: ${studentName} (${email}, ${phone}) | Corridor: ${country}${notes ? ` | Notes: ${notes}` : ''}`,
        settings: {
          host_video: true,
          participant_video: true,
          join_before_host: false,
          mute_upon_entry: false,
          waiting_room: true,
          meeting_authentication: false,
        },
      });

      let accessToken = await getZoomAccessToken();
      let zoomRes = await fetch('https://api.zoom.us/v2/users/me/meetings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: createMeetingPayload,
        signal: AbortSignal.timeout(12000),
      });

      if (zoomRes.status === 401) {
        cachedZoomToken = null;
        accessToken = await getZoomAccessToken(true);
        zoomRes = await fetch('https://api.zoom.us/v2/users/me/meetings', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: createMeetingPayload,
          signal: AbortSignal.timeout(12000),
        });
      }

      if (!zoomRes.ok) {
        const errBody = await zoomRes.text().catch(() => '');
        console.error(`[zoom-meetings] Zoom API returned ${zoomRes.status}: ${errBody.slice(0, 300)}`);
        return res.status(502).json({
          error: `Unable to schedule Zoom meeting (upstream status ${zoomRes.status}). Verify your Zoom app scopes (meeting:write:meeting:admin or meeting:write:admin) and credentials.`,
        });
      }

      const zoomData = (await zoomRes.json()) as {
        id?: number | string;
        join_url?: string;
        password?: string;
        start_time?: string;
      };

      if (!zoomData.join_url || !zoomData.id) {
        return res.status(502).json({
          error: 'Zoom API did not return a valid meeting ID or join URL.',
        });
      }

      const booking: ZoomMeetingBooking = {
        bookingId: `GSV-ZM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        zoomMeetingId: String(zoomData.id),
        topic,
        country,
        studentName,
        email,
        phone: normalizedPhone.e164,
        date,
        timeSlot,
        startTimeIso: zoomData.start_time || startTimeIso,
        durationMinutes: 15,
        timezone: 'Asia/Kolkata',
        joinUrl: zoomData.join_url,
        passcode: zoomData.password,
        createdAt: new Date().toISOString(),
      };

      if (sendToMobile) {
        booking.mobileDispatch = await dispatchZoomLinkToMobile(booking);
      }

      zoomMeetingsStore.unshift(booking);
      return res.status(201).json({ meeting: booking });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create Zoom meeting.';
      return res.status(502).json({ error: msg });
    }
  });

  app.post('/api/zoom/meetings/:bookingId/send-mobile', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkChatRateLimit(`mobile:${clientIp}`)) {
      return res.status(429).json({
        error: 'Too many mobile dispatch attempts. Please wait a minute before retrying.',
      });
    }

    const bookingId = (req.params.bookingId ?? '').trim();
    const booking = zoomMeetingsStore.find((m) => m.bookingId === bookingId);
    if (!booking) {
      return res.status(404).json({ error: 'Scheduled Zoom meeting booking not found.' });
    }

    const count = mobileDispatchCounts.get(bookingId) ?? 0;
    if (count >= 5) {
      return res.status(429).json({
        error: 'Maximum resend limit reached for this booking. Use the WhatsApp or SMS link below.',
      });
    }

    const preferredChannel =
      req.body?.channel === 'whatsapp' || req.body?.channel === 'sms'
        ? req.body.channel
        : undefined;

    const dispatchResult = await dispatchZoomLinkToMobile(booking, preferredChannel);
    booking.mobileDispatch = dispatchResult;
    mobileDispatchCounts.set(bookingId, count + 1);

    return res.json({
      meeting: booking,
      mobileDispatch: dispatchResult,
    });
  });

  // 7. Admin Setup / Auth & Visa Success Stories Moderation API
  app.get('/api/admin/status', (_req: Request, res: Response) => {
    return res.json({
      envConfigured: Boolean(process.env.ADMIN_PASSCODE?.trim()),
      claimed: Boolean(claimedAdminHash),
    });
  });

  app.post('/api/admin/bootstrap', (req: Request, res: Response) => {
    if (process.env.ADMIN_PASSCODE?.trim() || claimedAdminHash) {
      return res.status(409).json({
        error: 'Admin passcode is already configured. Sign in with your admin passcode.',
      });
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 8) {
      return res.status(400).json({
        error: 'Choose an admin passcode with at least 8 characters.',
      });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
    claimedAdminHash = { salt, hash };
    return res.status(201).json({ token: createAdminToken() });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode) {
      return res.status(400).json({ error: 'Admin passcode is required.' });
    }
    if (!process.env.ADMIN_PASSCODE?.trim() && !claimedAdminHash) {
      return res.status(409).json({
        error: 'No admin passcode configured yet. Claim admin access first.',
      });
    }
    if (!verifyAdminPasscode(passcode)) {
      return res.status(401).json({ error: 'Invalid admin passcode.' });
    }
    return res.json({ token: createAdminToken() });
  });

  // Public endpoint: strictly returns admin-verified (approved) stories only
  app.get('/api/success-stories', (_req: Request, res: Response) => {
    const approved = successStoriesStore.filter((s) => s.status === 'approved');
    return res.json({ stories: approved });
  });

  // Student submission endpoint: stores as pending with uploaded photo until admin verifies
  app.post('/api/success-stories', (req: Request, res: Response) => {
    const body = req.body as {
      studentName?: string;
      cityIndia?: string;
      country?: string;
      university?: string;
      program?: string;
      intake?: string;
      approvalDays?: unknown;
      storyQuote?: string;
      photoMimeType?: string;
      photoBase64?: string;
    };

    const studentName = (body.studentName ?? '').trim();
    const cityIndia = (body.cityIndia ?? '').trim();
    const university = (body.university ?? '').trim();
    const program = (body.program ?? '').trim();
    const intake = (body.intake ?? '').trim();
    const storyQuote = (body.storyQuote ?? '').trim();
    const approvalDays = Number(body.approvalDays);
    const photoMimeType = (body.photoMimeType ?? '').trim();
    const photoBase64 = (body.photoBase64 ?? '').replace(/\s+/g, '');

    if (studentName.length < 2) {
      return res.status(400).json({ error: 'Student full name is required.' });
    }
    if (cityIndia.length < 2) {
      return res.status(400).json({ error: 'Home city in India is required.' });
    }
    if (!isValidCountry(body.country)) {
      return res.status(400).json({ error: 'Select a valid study destination.' });
    }
    if (university.length < 3 || program.length < 2) {
      return res.status(400).json({ error: 'University and program names are required.' });
    }
    if (!intake) {
      return res.status(400).json({ error: 'Intake term is required (e.g., Sep 2026).' });
    }
    if (!Number.isFinite(approvalDays) || approvalDays < 1 || approvalDays > 180) {
      return res.status(400).json({ error: 'Enter visa approval days between 1 and 180.' });
    }
    if (storyQuote.length < 20 || storyQuote.length > 600) {
      return res.status(400).json({
        error: 'Share a short story between 20 and 600 characters.',
      });
    }
    if (!PHOTO_MIME_TYPES.has(photoMimeType)) {
      return res.status(400).json({
        error: 'Upload a JPG, PNG, or WEBP student/visa photo.',
      });
    }
    if (!photoBase64 || photoBase64.length > 5_600_000 || !/^[A-Za-z0-9+/=]+$/.test(photoBase64)) {
      return res.status(400).json({
        error: 'Uploaded photo is invalid or exceeds the 4 MB size limit.',
      });
    }

    const newStory: VisaSuccessStory = {
      id: `GSV-STR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      studentName,
      cityIndia,
      country: body.country,
      university,
      program,
      intake,
      approvalDays: Math.round(approvalDays),
      storyQuote,
      photoDataUrl: `data:${photoMimeType};base64,${photoBase64}`,
      status: 'pending',
      submittedAt: new Date().toISOString(),
    };

    successStoriesStore.unshift(newStory);
    return res.status(201).json({
      storyId: newStory.id,
      status: newStory.status,
    });
  });

  // Admin moderation endpoints (strictly require valid Bearer token)
  app.get('/api/success-stories/admin', (req: Request, res: Response) => {
    if (!verifyAdminToken(req.headers.authorization)) {
      return res.status(401).json({ error: 'Admin sign-in required.' });
    }
    return res.json({ stories: successStoriesStore });
  });

  app.patch('/api/success-stories/:id/verify', (req: Request, res: Response) => {
    if (!verifyAdminToken(req.headers.authorization)) {
      return res.status(401).json({ error: 'Admin sign-in required.' });
    }
    const id = req.params.id;
    const action = req.body?.action;
    if (action !== 'approve' && action !== 'reject') {
      return res.status(400).json({ error: 'Action must be "approve" or "reject".' });
    }

    const story = successStoriesStore.find((s) => s.id === id);
    if (!story) {
      return res.status(404).json({ error: 'Success story submission not found.' });
    }

    story.status = action === 'approve' ? 'approved' : 'rejected';
    story.reviewedAt = new Date().toISOString();
    return res.json({ story });
  });

  // 8. Live Study Visa Counselor Chat Support API
  app.get('/api/chat/health', (_req: Request, res: Response) => {
    const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
    return res.json({
      configured,
      primaryModel: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.1-flash-lite',
    });
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkChatRateLimit(clientIp)) {
      return res.status(429).json({
        error: 'Too many chat requests in a short window. Please wait a minute before sending another message.',
        code: 'RATE_LIMITED',
      });
    }

    const body = req.body as {
      messages?: Array<{ role?: unknown; text?: unknown }>;
      targetCountry?: unknown;
    };

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const cleanedTurns = rawMessages
      .filter(
        (m): m is { role: 'user' | 'model'; text: string } =>
          (m?.role === 'user' || m?.role === 'model') &&
          typeof m?.text === 'string' &&
          m.text.trim().length > 0
      )
      .map((m) => ({
        role: m.role,
        text: m.text.trim().slice(0, 2000),
      }))
      .slice(-12);

    // Gemini multi-turn contents must begin with a 'user' turn
    const firstUserIdx = cleanedTurns.findIndex((m) => m.role === 'user');
    const normalizedTurns =
      firstUserIdx >= 0 ? cleanedTurns.slice(firstUserIdx) : [];

    // Merge consecutive turns of the same role to guarantee strict user/model alternation
    const alternatingTurns: Array<{ role: 'user' | 'model'; text: string }> = [];
    for (const turn of normalizedTurns) {
      const prev = alternatingTurns[alternatingTurns.length - 1];
      if (prev && prev.role === turn.role) {
        prev.text = `${prev.text}\n${turn.text}`.slice(0, 2000);
      } else {
        alternatingTurns.push({ ...turn });
      }
    }

    const lastUserMessage = [...alternatingTurns]
      .reverse()
      .find((m) => m.role === 'user')?.text;

    if (!lastUserMessage) {
      return res.status(400).json({ error: 'Message text is required.' });
    }

    const targetCountry = isValidCountry(body.targetCountry)
      ? body.targetCountry
      : undefined;
    const countryContext = targetCountry
      ? `The student is currently focused on ${targetCountry}.`
      : 'The student is comparing UK, Germany, Malaysia, and Dubai.';

    const referenceSummary = DESTINATION_PROFILES.map(
      (p) =>
        `${p.id}: ${p.visaProgram}, Visa fee ${p.visaFeeLocal} (₹${p.visaFeeInr}), Processing ${p.processingDays}, Financial proof: ${p.financialProofSummary}, IELTS waiver: ${p.ieltsWaiverNote}, Stay back: ${p.postStudyWork}`
    ).join(' | ');

    const systemInstruction = `You are a senior study-abroad visa counselor at Global Study Visa (globalstudyvisa.in), specializing exclusively in Indian students applying to the UK, Germany, Malaysia, and Dubai (UAE). ${countryContext} Verified portal policy: Initial Document Evaluation is ₹0 (Free), and Step 2 Admission & SOP Filing is Free (₹0 / No fee) year-round; Step 1 Document Pre-Audit is ₹4,999 + 18% GST; Step 3 Visa Portal & Interview Prep is ₹4,999 + 18% GST. Reference facts: ${referenceSummary}. Give crisp, accurate, actionable guidance in plain language with exact INR/local currency figures, timelines, and required Indian documents (APS New Delhi, UKVI 28-day rule, IOM TB test, EMGS eVAL, GDRFA sponsorship). Never fabricate embassy promises. Keep answers structured and concise (under 180 words unless asked for a detailed checklist).`;

    const conversationContents = alternatingTurns.map((m) => ({
      role: m.role,
      parts: [{ text: m.text }],
    }));

    const attempts: Array<{ model: string; useSearch: boolean }> = [
      { model: 'gemini-4-hydrogen', useSearch: true },
      { model: 'gemini-4-hydrogen', useSearch: false },
      { model: 'gemini-3.1-flash-lite', useSearch: false },
    ];

    let lastError: unknown = null;

    try {
      const ai = getGeminiClient();

      for (let i = 0; i < attempts.length; i += 1) {
        const attempt = attempts[i];
        try {
          const response = await ai.models.generateContent({
            model: attempt.model,
            contents: conversationContents,
            config: attempt.useSearch
              ? { systemInstruction, tools: [{ googleSearch: {} }] }
              : { systemInstruction },
          });

          const reply = response.text?.trim();
          if (!reply) {
            throw new Error('Model returned empty response text.');
          }

          const sources = attempt.useSearch ? extractGroundingSources(response) : [];
          return res.json({
            reply,
            sources,
            modelUsed: attempt.model,
            grounded: attempt.useSearch,
            timestamp: new Date().toISOString(),
          });
        } catch (attemptErr) {
          lastError = attemptErr;
          const info = parseGeminiError(attemptErr);
          if (info.code === 'API_KEY_INVALID' || info.code === 'API_KEY_MISSING') {
            break;
          }
          // Brief pause before trying fallback model/configuration
          if (i < attempts.length - 1) {
            await new Promise((r) => setTimeout(r, 250));
          }
        }
      }

      const parsed = parseGeminiError(lastError);
      return res.status(parsed.status).json({
        error: parsed.userMessage,
        code: parsed.code,
        fallbackGuidance: buildVerifiedReferenceFallback(
          lastUserMessage,
          targetCountry
        ),
      });
    } catch (outerErr) {
      const parsed = parseGeminiError(outerErr);
      return res.status(parsed.status).json({
        error: parsed.userMessage,
        code: parsed.code,
        fallbackGuidance: buildVerifiedReferenceFallback(
          lastUserMessage,
          targetCountry
        ),
      });
    }
  });

  // 9. Applicant Registered-Email Step Notification API (SMTP via Nodemailer, no Gmail OAuth)
  app.get('/api/notifications/status', (_req: Request, res: Response) => {
    const fromEmail =
      process.env.SMTP_FROM?.trim() ||
      process.env.SMTP_USER?.trim() ||
      'admissions@globalstudyvisa.in';
    return res.json({
      smtpConfigured: hasSmtpCredentials(),
      fromEmail,
    });
  });

  app.post('/api/notifications/send-step-email', async (req: Request, res: Response) => {
    const authCheck = await verifyFirebaseAdminRequest(req.headers.authorization);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({ error: authCheck.error });
    }

    const body = req.body as {
      recipientEmail?: string;
      studentName?: string;
      country?: string;
      stepNumber?: unknown;
      stepName?: string;
      statusLabel?: string;
      customNote?: string;
    };

    const recipientEmail = (body.recipientEmail ?? '').trim();
    const studentName = (body.studentName ?? '').trim();
    const country = (body.country ?? '').trim() || 'UK';
    const stepNumber = Number(body.stepNumber);
    const stepName = (body.stepName ?? '').trim();
    const statusLabel = (body.statusLabel ?? '').trim();
    const customNote = (body.customNote ?? '').trim().slice(0, 800);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      return res.status(400).json({ error: 'Valid registered applicant email is required.' });
    }
    if (studentName.length < 2 || studentName.length > 100) {
      return res.status(400).json({ error: 'Applicant name must be between 2 and 100 characters.' });
    }
    if (!Number.isInteger(stepNumber) || stepNumber < 1 || stepNumber > 4) {
      return res.status(400).json({ error: 'Step number must be between 1 and 4.' });
    }
    if (stepName.length < 2 || stepName.length > 100) {
      return res.status(400).json({ error: 'Step name is required.' });
    }
    if (
      !['Pending', 'In Review', 'Verified', 'Action Required', 'Completed'].includes(statusLabel)
    ) {
      return res.status(400).json({ error: 'Invalid step status label.' });
    }

    const subject = `Global Study Visa (${country}) · Step ${stepNumber}: ${stepName} — ${statusLabel}`;
    const textLines = [
      `Dear ${studentName},`,
      '',
      `Your Global Study Visa application (${country} corridor) has an updated milestone status:`,
      `• Step ${stepNumber}: ${stepName}`,
      `• Current Status: ${statusLabel}`,
      customNote ? `• Counselor Remarks: ${customNote}` : '',
      '',
      'You can reply to this email or schedule a 15-minute Zoom review session on globalstudyvisa.in if you have any questions.',
      '',
      'Warm regards,',
      'Global Study Visa Advisory Desk',
      'globalstudyvisa.in · admissions@globalstudyvisa.in',
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));
    const text = textLines.join('\n');

    const escapeHtml = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const html = `
      <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; color: #0D1628; max-width: 600px; margin: 0 auto; border: 1px solid #E2E7F0; border-radius: 10px; overflow: hidden;">
        <div style="background-color: #091224; color: #FFFFFF; padding: 18px 24px;">
          <div style="font-size: 16px; font-weight: 700;">Global Study Visa · Application Update</div>
          <div style="font-size: 12px; color: #CBD5E1; margin-top: 4px;">${escapeHtml(country)} Study Corridor</div>
        </div>
        <div style="padding: 24px;">
          <p style="margin: 0 0 14px 0; font-size: 14px;">Dear <strong>${escapeHtml(studentName)}</strong>,</p>
          <p style="margin: 0 0 16px 0; font-size: 14px; color: #42516B;">Your application milestone status has been updated by our counselor desk:</p>
          <div style="background-color: #F8F9FB; border: 1px solid #E2E7F0; border-radius: 8px; padding: 16px; margin-bottom: 16px;">
            <div style="font-size: 12px; color: #54637D;">Step 0${stepNumber}</div>
            <div style="font-size: 15px; font-weight: 700; margin-top: 2px;">${escapeHtml(stepName)}</div>
            <div style="font-size: 13px; font-weight: 600; color: #1E40AF; margin-top: 8px;">Status: ${escapeHtml(statusLabel)}</div>
            ${
              customNote
                ? `<div style="font-size: 13px; color: #334155; margin-top: 10px; padding-top: 10px; border-top: 1px solid #E2E7F0;"><strong>Counselor Note:</strong> ${escapeHtml(customNote)}</div>`
                : ''
            }
          </div>
          <p style="margin: 0; font-size: 12px; color: #54637D;">Global Study Visa · globalstudyvisa.in · admissions@globalstudyvisa.in</p>
        </div>
      </div>
    `;

    const mailtoHref = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(text)}`;

    if (!hasSmtpCredentials()) {
      return res.json({
        delivered: false,
        mode: 'smtp_unconfigured',
        emailPreview: {
          to: recipientEmail,
          subject,
          text,
        },
        mailtoHref,
      });
    }

    try {
      const host = process.env.SMTP_HOST!.trim();
      const port = Number(process.env.SMTP_PORT || 587);
      const user = process.env.SMTP_USER!.trim();
      const pass = process.env.SMTP_PASS!.trim();
      const from = process.env.SMTP_FROM?.trim() || user;

      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
      });

      const info = await transporter.sendMail({
        from,
        to: recipientEmail,
        subject,
        text,
        html,
      });

      return res.json({
        delivered: true,
        mode: 'smtp',
        messageId: info.messageId,
        emailPreview: {
          to: recipientEmail,
          subject,
          text,
        },
        mailtoHref,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'SMTP delivery failed.';
      return res.status(502).json({
        error: `SMTP dispatch failed: ${errMsg}`,
        mailtoHref,
        emailPreview: { to: recipientEmail, subject, text },
      });
    }
  });

  // Guarantee /api/* requests always return JSON rather than HTML SPA fallback
  app.use('/api', (_req: Request, res: Response) => {
    return res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: unknown,
      req: Request,
      res: Response,
      next: (err?: unknown) => void
    ) => {
      if (req.path.startsWith('/api')) {
        const message =
          err instanceof Error ? err.message : 'Unexpected server error.';
        return res.status(500).json({ error: message });
      }
      return next(err);
    }
  );

  // Vite dev middleware vs static production serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        return res.sendFile(indexFile);
      }
      return res.status(404).send('Build output not found. Run npm run build first.');
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Global Study Visa server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Global Study Visa server:', err);
  process.exit(1);
});
