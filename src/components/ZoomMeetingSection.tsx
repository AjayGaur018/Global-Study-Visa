import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  MessageSquare,
  Send,
  Smartphone,
  Video,
} from 'lucide-react';
import { recordApplicantEvent } from '../firebase.ts';
import type {
  CountryId,
  ZoomMeetingBooking,
  ZoomSlot,
} from '../types/studyVisa.ts';
import { parseJsonResponse, sanitizeExternalUrl } from '../utils/formatters.ts';

interface ZoomMeetingSectionProps {
  activeCountry: CountryId;
  onChangeCountry: (country: CountryId) => void;
  onNotify?: (toast: {
    title: string;
    description: string;
    referenceId?: string;
  }) => void;
}

const COUNTRIES: CountryId[] = ['UK', 'Germany', 'Malaysia', 'Dubai'];
const DISCUSSION_TOPICS = [
  '15-Min Profile & Corridor Assessment',
  'Free Document Evaluation Follow-up',
  'Germany APS & Blocked Account Review',
  'UKVI 28-Day Funds & CAS Timeline',
  'Malaysia EMGS / Dubai Admission Discussion',
];

function getDefaultMeetingDate(): string {
  const tomorrow = new Date(Date.now() + 86400000);
  return tomorrow.toISOString().slice(0, 10);
}

export function ZoomMeetingSection({
  activeCountry,
  onChangeCountry,
  onNotify,
}: ZoomMeetingSectionProps) {
  const [selectedDate, setSelectedDate] = useState(getDefaultMeetingDate);
  const [slots, setSlots] = useState<ZoomSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string>('10:00');
  const [zoomConfigured, setZoomConfigured] = useState<boolean | null>(null);
  const [mobileSmsConfigured, setMobileSmsConfigured] = useState<boolean>(false);
  const [loadingSlots, setLoadingSlots] = useState(true);

  const [studentName, setStudentName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [topic, setTopic] = useState(DISCUSSION_TOPICS[0]);
  const [notes, setNotes] = useState('');
  const [sendToMobile, setSendToMobile] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [resendingBookingId, setResendingBookingId] = useState<string | null>(null);
  const [copiedBookingId, setCopiedBookingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [latestMeeting, setLatestMeeting] = useState<ZoomMeetingBooking | null>(
    null
  );
  const [scheduledMeetings, setScheduledMeetings] = useState<
    ZoomMeetingBooking[]
  >([]);

  async function fetchSlots(dateStr: string) {
    setLoadingSlots(true);
    try {
      const res = await fetch(
        `/api/zoom/slots?date=${encodeURIComponent(dateStr)}`
      );
      if (res.ok) {
        const data = await parseJsonResponse<{
          slots?: ZoomSlot[];
          zoomApiConfigured?: boolean;
          mobileSmsConfigured?: boolean;
        }>(res);
        const loadedSlots = data.slots ?? [];
        setSlots(loadedSlots);
        setZoomConfigured(Boolean(data.zoomApiConfigured));
        setMobileSmsConfigured(Boolean(data.mobileSmsConfigured));
        const firstAvailable = loadedSlots.find((s) => !s.booked);
        if (
          firstAvailable &&
          !loadedSlots.some((s) => s.time === selectedSlot && !s.booked)
        ) {
          setSelectedSlot(firstAvailable.time);
        }
      }
    } catch {
      // Keep UI interactive
    } finally {
      setLoadingSlots(false);
    }
  }

  useEffect(() => {
    void fetchSlots(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    fetch('/api/zoom/meetings')
      .then((res) =>
        res.ok
          ? parseJsonResponse<{
              meetings?: ZoomMeetingBooking[];
              zoomApiConfigured?: boolean;
              mobileSmsConfigured?: boolean;
            }>(res)
          : null
      )
      .then((data) => {
        if (Array.isArray(data?.meetings)) {
          setScheduledMeetings(data.meetings);
        }
        if (typeof data?.zoomApiConfigured === 'boolean') {
          setZoomConfigured(data.zoomApiConfigured);
        }
        if (typeof data?.mobileSmsConfigured === 'boolean') {
          setMobileSmsConfigured(data.mobileSmsConfigured);
        }
      })
      .catch(() => {});
  }, []);

  async function handleSchedule(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/zoom/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName,
          email,
          phone,
          country: activeCountry,
          topic,
          date: selectedDate,
          timeSlot: selectedSlot,
          notes,
          sendToMobile,
        }),
      });
      const data = await parseJsonResponse<{
        meeting?: ZoomMeetingBooking;
        error?: string;
      }>(res);
      if (!res.ok || !data.meeting) {
        throw new Error(data.error || 'Could not schedule Zoom meeting.');
      }

      const meeting = data.meeting;
      setLatestMeeting(meeting);
      setScheduledMeetings((prev) => [meeting, ...prev]);
      setNotes('');
      await fetchSlots(selectedDate);

      recordApplicantEvent({
        eventType: 'zoom_booking',
        fullName: meeting.studentName,
        email: meeting.email,
        phone: meeting.phone,
        targetCountry: meeting.country,
        referenceId: meeting.bookingId,
        title: `15m Zoom Call: ${meeting.topic}`,
        details: `${meeting.date} at ${meeting.timeSlot} IST · Zoom ID ${meeting.zoomMeetingId}`,
      }).catch((syncErr) => {
        console.error('Firestore Zoom sync notice:', syncErr);
      });

      const mobileToastNote =
        meeting.mobileDispatch?.status === 'sent'
          ? ` Zoom link sent to ${meeting.mobileDispatch.phoneE164}.`
          : sendToMobile
          ? ` Ready to send to ${meeting.phone}.`
          : '';

      onNotify?.({
        title: '15-Minute Zoom Discussion Scheduled',
        description: `${meeting.date} at ${meeting.timeSlot} IST (${meeting.country}) — Zoom ID ${meeting.zoomMeetingId}.${mobileToastNote}`,
        referenceId: meeting.bookingId,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to schedule Zoom meeting right now.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendToRegisteredMobile(bookingId: string) {
    setResendingBookingId(bookingId);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/zoom/meetings/${encodeURIComponent(bookingId)}/send-mobile`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }
      );
      const data = await parseJsonResponse<{
        meeting?: ZoomMeetingBooking;
        error?: string;
      }>(res);
      if (!res.ok || !data.meeting) {
        throw new Error(
          data.error || 'Could not send Zoom link to registered mobile.'
        );
      }

      const updated = data.meeting;
      setScheduledMeetings((prev) =>
        prev.map((m) => (m.bookingId === updated.bookingId ? updated : m))
      );
      setLatestMeeting((prev) =>
        prev?.bookingId === updated.bookingId ? updated : prev
      );

      onNotify?.({
        title:
          updated.mobileDispatch?.status === 'sent'
            ? 'Zoom Link Dispatched to Mobile'
            : 'Mobile Invite Link Ready',
        description:
          updated.mobileDispatch?.status === 'sent'
            ? `Sent via ${updated.mobileDispatch.channel.toUpperCase()} to ${updated.mobileDispatch.phoneE164}.`
            : `Use WhatsApp or SMS below to send the Zoom link to ${updated.phone}.`,
        referenceId: updated.bookingId,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to send link to registered mobile.'
      );
    } finally {
      setResendingBookingId(null);
    }
  }

  function buildInviteText(meeting: ZoomMeetingBooking): string {
    if (meeting.mobileDispatch?.messagePreview) {
      return meeting.mobileDispatch.messagePreview;
    }
    const passcodePart = meeting.passcode ? ` | Passcode: ${meeting.passcode}` : '';
    return `Global Study Visa: Hi ${meeting.studentName}, your 15-min ${meeting.country} Zoom discussion (${meeting.topic}) is scheduled for ${meeting.date} at ${meeting.timeSlot} IST.${passcodePart} Join link: ${meeting.joinUrl} (Ref: ${meeting.bookingId})`;
  }

  function buildWhatsAppHref(meeting: ZoomMeetingBooking): string | null {
    const digits = (
      meeting.mobileDispatch?.digits || meeting.phone.replace(/\D/g, '')
    ).replace(/\D/g, '');
    if (digits.length < 8) return null;
    const raw = `https://wa.me/${digits}?text=${encodeURIComponent(
      buildInviteText(meeting)
    )}`;
    return sanitizeExternalUrl(raw);
  }

  function buildSmsHref(meeting: ZoomMeetingBooking): string | null {
    const e164 = meeting.mobileDispatch?.phoneE164 || meeting.phone.replace(/[\s()-]/g, '');
    if (!/^\+?\d{8,15}$/.test(e164)) return null;
    return `sms:${e164}?body=${encodeURIComponent(buildInviteText(meeting))}`;
  }

  async function handleCopyMobileInvite(meeting: ZoomMeetingBooking) {
    try {
      await navigator.clipboard.writeText(buildInviteText(meeting));
      setCopiedBookingId(meeting.bookingId);
      setTimeout(() => {
        setCopiedBookingId((curr) =>
          curr === meeting.bookingId ? null : curr
        );
      }, 2500);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  }

  function handleDownloadIcs(meeting: ZoomMeetingBooking) {
    const startUtc = new Date(meeting.startTimeIso)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');
    const endUtc = new Date(
      new Date(meeting.startTimeIso).getTime() + 15 * 60 * 1000
    )
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Global Study Visa//Zoom Scheduler//EN',
      'BEGIN:VEVENT',
      `UID:${meeting.bookingId}@globalstudyvisa.in`,
      `DTSTAMP:${startUtc}`,
      `DTSTART:${startUtc}`,
      `DTEND:${endUtc}`,
      `SUMMARY:Global Study Visa (15m): ${meeting.topic} (${meeting.country})`,
      `DESCRIPTION:Zoom Join URL: ${meeting.joinUrl}${meeting.passcode ? `\\nPasscode: ${meeting.passcode}` : ''}`,
      `LOCATION:${meeting.joinUrl}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meeting.bookingId}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <section
      id="zoom-meetings"
      className="py-14 sm:py-16 border-t border-[#E2E7F0] bg-[#F8F9FB]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-[#1E40AF] mb-1.5">
              15-Minute Counselor Video Discussion · Zoom API Integration · Asia/Kolkata (IST)
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0D1628]">
              Schedule 15-Minute Zoom Discussion
            </h2>
            <p className="mt-2 text-base text-[#42516B] max-w-2xl">
              Reserve a dedicated 15-minute one-on-one Zoom video session with an advisor to review your study corridor, document evaluation, or visa timeline.
            </p>
          </div>

          <div
            role="group"
            aria-label="Select destination for Zoom discussion"
            className="inline-flex items-center p-1 bg-[#E9EDF4] rounded-lg"
          >
            {COUNTRIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onChangeCountry(c)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeCountry === c
                    ? 'bg-white text-[#0D1628] shadow-xs'
                    : 'text-[#42516B] hover:text-[#0D1628]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-[#42516B]">
          <span>
            Zoom Server-to-Server API:{' '}
            <strong
              className={
                zoomConfigured ? 'text-emerald-700' : 'text-amber-800'
              }
            >
              {zoomConfigured === null
                ? 'Checking connection...'
                : zoomConfigured
                ? 'Connected (Live Meeting Provisioning Active)'
                : 'Awaiting ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID & ZOOM_CLIENT_SECRET in Settings > Secrets'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Mobile Dispatch:{' '}
            <strong className={mobileSmsConfigured ? 'text-emerald-700' : 'text-[#0D1628]'}>
              {mobileSmsConfigured
                ? 'Auto-SMS / WhatsApp Gateway Active'
                : 'WhatsApp & SMS Link Dispatch Ready (Optional Twilio Auto-SMS in Secrets)'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>Duration: 15 minutes fixed per slot</span>
        </div>

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Date & 15-Min IST Slot Selector */}
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#1D4ED8]" />
                <h3 className="font-display text-base font-bold text-slate-950">
                  Choose Date & 15-Min Slot (IST)
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-500">15 min</span>
            </div>

            <div>
              <label
                htmlFor="zoom-date"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Discussion Date
              </label>
              <input
                id="zoom-date"
                type="date"
                min={todayIso}
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">
                Available 15-Minute Slots
              </p>
              {loadingSlots ? (
                <div className="grid grid-cols-2 gap-2">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-10 rounded-lg bg-slate-100 animate-pulse"
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {slots.map((slot) => {
                    const active = selectedSlot === slot.time && !slot.booked;
                    return (
                      <button
                        key={slot.time}
                        type="button"
                        disabled={slot.booked}
                        onClick={() => setSelectedSlot(slot.time)}
                        className={`px-3 py-2.5 text-xs font-medium rounded-lg border text-left transition-colors tabular-nums cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          active
                            ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white font-semibold'
                            : slot.booked
                            ? 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                            : 'bg-[#F8FAFC] border-slate-200 text-slate-800 hover:border-slate-300'
                        }`}
                      >
                        {slot.label.replace(' IST', '')}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200 flex items-center gap-2 text-xs text-slate-500">
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                Each session includes waiting room security and a 15-minute video link generated via Zoom API.
              </span>
            </div>
          </div>

          {/* Right: Booking Form or Scheduled Meeting Confirmation */}
          <div className="lg:col-span-7 space-y-6">
            {latestMeeting && (
              <div className="bg-white rounded-xl border border-emerald-200 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                    <div>
                      <h3 className="font-display text-lg font-bold text-slate-950">
                        Zoom Meeting Scheduled (15 Minutes)
                      </h3>
                      <p className="text-xs font-mono text-slate-500">
                        {latestMeeting.bookingId} · Zoom ID {latestMeeting.zoomMeetingId}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadIcs(latestMeeting)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Add to Calendar (.ics)
                  </button>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Date & Time (IST)</dt>
                    <dd className="font-semibold text-slate-950 tabular-nums">
                      {latestMeeting.date} · {latestMeeting.timeSlot} IST (15 min)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Discussion Topic</dt>
                    <dd className="font-semibold text-slate-950">
                      {latestMeeting.topic} ({latestMeeting.country})
                    </dd>
                  </div>
                  {latestMeeting.passcode && (
                    <div>
                      <dt className="text-xs text-slate-500">Meeting Passcode</dt>
                      <dd className="font-mono font-semibold text-slate-950">
                        {latestMeeting.passcode}
                      </dd>
                    </div>
                  )}
                </dl>

                {/* Mobile Link Delivery Box */}
                <div className="rounded-lg border border-[#E2E7F0] bg-[#F8FAFC] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Smartphone className="w-4 h-4 text-[#1E40AF]" />
                      <span className="text-xs font-bold text-[#0D1628]">
                        Registered Mobile Link Delivery ({latestMeeting.mobileDispatch?.phoneE164 || latestMeeting.phone})
                      </span>
                    </div>
                    {latestMeeting.mobileDispatch?.status === 'sent' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Sent via {latestMeeting.mobileDispatch.channel.toUpperCase()}
                      </span>
                    ) : latestMeeting.mobileDispatch?.status === 'failed' ? (
                      <span className="text-xs font-semibold text-amber-800">
                        Gateway retry needed · Quick links ready below
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-[#1E40AF]">
                        Ready for instant WhatsApp / SMS send
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[#42516B] bg-white border border-slate-200 rounded-md p-2.5 leading-relaxed break-words">
                    {buildInviteText(latestMeeting)}
                  </p>

                  {latestMeeting.mobileDispatch?.error && (
                    <p className="text-xs text-amber-800">
                      {latestMeeting.mobileDispatch.error}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    {buildWhatsAppHref(latestMeeting) && (
                      <a
                        href={buildWhatsAppHref(latestMeeting)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Send via WhatsApp
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {buildSmsHref(latestMeeting) && (
                      <a
                        href={buildSmsHref(latestMeeting)!}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0D1628] bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        Send via SMS App
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCopyMobileInvite(latestMeeting)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0D1628] bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    >
                      {copiedBookingId === latestMeeting.bookingId ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                          Copied Message
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy Invite Message
                        </>
                      )}
                    </button>
                    {mobileSmsConfigured && (
                      <button
                        type="button"
                        disabled={resendingBookingId === latestMeeting.bookingId}
                        onClick={() =>
                          void handleSendToRegisteredMobile(latestMeeting.bookingId)
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E40AF] hover:bg-[#17328B] rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {resendingBookingId === latestMeeting.bookingId
                          ? 'Sending SMS...'
                          : 'Resend Auto-SMS'}
                      </button>
                    )}
                  </div>
                </div>

                {sanitizeExternalUrl(latestMeeting.joinUrl) && (
                  <div className="pt-2 flex flex-wrap items-center gap-4">
                    <a
                      href={sanitizeExternalUrl(latestMeeting.joinUrl)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors"
                    >
                      <Video className="w-4 h-4" />
                      Join Zoom Meeting
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setLatestMeeting(null)}
                      className="text-xs font-semibold text-slate-600 hover:text-slate-950 cursor-pointer"
                    >
                      Book Another Slot
                    </button>
                  </div>
                )}
              </div>
            )}

            <form
              onSubmit={handleSchedule}
              className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <h3 className="font-display text-lg font-bold text-slate-950">
                  Applicant Details for Zoom Invite
                </h3>
                <span className="text-xs font-mono text-[#1D4ED8] tabular-nums">
                  {selectedDate} · {selectedSlot} IST (15m)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="zoom-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Student Full Name
                  </label>
                  <input
                    id="zoom-name"
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Siddharth Verma"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="zoom-phone"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Registered Mobile / WhatsApp Number
                  </label>
                  <input
                    id="zoom-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Zoom join link & passcode are sent to this number upon booking.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="zoom-email"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Email for Zoom Link
                  </label>
                  <input
                    id="zoom-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="siddharth@example.in"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="zoom-topic"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    15-Minute Discussion Topic
                  </label>
                  <select
                    id="zoom-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-2 focus:outline-[#1D4ED8]"
                  >
                    {DISCUSSION_TOPICS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="zoom-notes"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Discussion Agenda (Optional)
                </label>
                <input
                  id="zoom-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., BTech 8.2 CGPA targeting TU Munich & RWTH Aachen Winter 2027"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={sendToMobile}
                  onChange={(e) => setSendToMobile(e.target.checked)}
                  className="rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                />
                <span>
                  Automatically send the Zoom meeting link to my registered mobile number after scheduling
                </span>
              </label>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-xs flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <span className="text-xs text-slate-500">
                  Creates a live 15-minute Zoom meeting via Zoom REST API v2.
                </span>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors min-h-[44px] disabled:opacity-60 cursor-pointer"
                >
                  <Video className="w-4 h-4" />
                  {submitting
                    ? 'Creating Zoom Meeting...'
                    : 'Schedule 15-Min Zoom Call'}
                </button>
              </div>
            </form>

            {scheduledMeetings.length > 0 && (
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <h4 className="font-display text-sm font-bold text-slate-950 mb-3">
                  Scheduled 15-Minute Zoom Sessions ({scheduledMeetings.length})
                </h4>
                <div className="divide-y divide-slate-200 text-xs">
                  {scheduledMeetings.slice(0, 5).map((m) => {
                    const safeJoin = sanitizeExternalUrl(m.joinUrl);
                    const waHref = buildWhatsAppHref(m);
                    return (
                      <div
                        key={m.bookingId}
                        className="py-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900">
                            {m.topic} ({m.country})
                          </p>
                          <p className="text-slate-500 tabular-nums">
                            {m.date} · {m.timeSlot} IST · Zoom ID {m.zoomMeetingId} · Mobile {m.phone}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                          {m.mobileDispatch?.status === 'sent' && (
                            <span className="text-[11px] font-semibold text-emerald-700">
                              Sent to Mobile
                            </span>
                          )}
                          {waHref && (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1"
                            >
                              <MessageSquare className="w-3 h-3" />
                              Send to Mobile
                            </a>
                          )}
                          {mobileSmsConfigured && (
                            <button
                              type="button"
                              disabled={resendingBookingId === m.bookingId}
                              onClick={() =>
                                void handleSendToRegisteredMobile(m.bookingId)
                              }
                              className="font-semibold text-[#0D1628] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Send className="w-3 h-3" />
                              {resendingBookingId === m.bookingId
                                ? 'Sending...'
                                : 'SMS Link'}
                            </button>
                          )}
                          {safeJoin && (
                            <a
                              href={safeJoin}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-[#1D4ED8] hover:underline inline-flex items-center gap-1"
                            >
                              Join Zoom
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
