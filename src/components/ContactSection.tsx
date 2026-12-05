import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  Phone,
  Send,
} from 'lucide-react';
import { recordApplicantEvent } from '../firebase.ts';
import type { ContactQueryTicket, CountryId } from '../types/studyVisa.ts';

interface ContactSectionProps {
  activeCountry: CountryId;
  onNotify?: (toast: {
    title: string;
    description: string;
    referenceId?: string;
  }) => void;
}

const QUERY_TOPICS = [
  'Free Document Evaluation & Checklist',
  'Public University Admissions & Shortlisting',
  'Germany APS & Blocked Account Query',
  'UKVI 28-Day Funds & Education Loan',
  'Malaysia EMGS / Dubai Student Visa',
  'Individual Step Fee & Payment Help',
];

export function ContactSection({ activeCountry, onNotify }: ContactSectionProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [targetCountry, setTargetCountry] = useState<CountryId | 'Multiple'>(
    activeCountry
  );
  const [queryTopic, setQueryTopic] = useState(QUERY_TOPICS[0]);
  const [message, setMessage] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] =
    useState<ContactQueryTicket | null>(null);
  const [recentTickets, setRecentTickets] = useState<ContactQueryTicket[]>([]);

  useEffect(() => {
    setTargetCountry(activeCountry);
  }, [activeCountry]);

  useEffect(() => {
    fetch('/api/contact')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.tickets)) {
          setRecentTickets(data.tickets);
        }
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          targetCountry,
          queryTopic,
          message,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to submit your query.');
      }

      const ticket = data.ticket as ContactQueryTicket;
      setSubmittedTicket(ticket);
      setRecentTickets((prev) => [ticket, ...prev]);
      setMessage('');
      recordApplicantEvent({
        eventType: 'contact_query',
        fullName: ticket.fullName,
        email: ticket.email,
        phone: ticket.phone,
        targetCountry: ticket.targetCountry,
        referenceId: ticket.ticketId,
        title: `Contact Query: ${ticket.queryTopic}`,
        details: ticket.message,
      }).catch((syncErr) => {
        console.error('Firestore contact sync notice:', syncErr);
      });
      onNotify?.({
        title: 'Query Logged for Counselor Review',
        description: `Ticket ${ticket.ticketId} (${ticket.targetCountry}) saved to your inquiry record.`,
        referenceId: ticket.ticketId,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to send your message right now.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      id="contact"
      className="py-14 sm:py-16 border-t border-[#E2E7F0] bg-[#F8F9FB]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div>
          <p className="text-xs font-semibold text-[#1E40AF] mb-1.5">
            Direct Counselor Response Within 4 Business Hours
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0D1628]">
            Contact Us & Student Query Desk
          </h2>
          <p className="mt-2 text-base text-[#42516B] max-w-2xl">
            Leave your study-abroad questions, intake timeline, or university shortlisting request for a dedicated India-based visa advisor.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left column: Advisory desk info & submitted tickets */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white rounded-xl border border-[#E2E7F0] p-6 space-y-5">
              <h3 className="font-display text-lg font-semibold text-[#0D1628]">
                India Admissions & Visa Desk
              </h3>

              <div className="space-y-4 text-sm">
                <div className="flex items-start gap-3">
                  <Mail className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-1" />
                  <div>
                    <p className="font-semibold text-slate-900">Email Desk</p>
                    <p className="text-slate-600">admissions@globalstudyvisa.in</p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Phone className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-1" />
                  <div>
                    <p className="font-semibold text-slate-900">Student Helpline</p>
                    <p className="text-slate-600 tabular-nums">+91 11 4089 7210</p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Clock className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-1" />
                  <div>
                    <p className="font-semibold text-slate-900">Counseling Hours</p>
                    <p className="text-slate-600">Monday – Saturday · 10:00 AM – 7:00 PM IST</p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-1" />
                  <div>
                    <p className="font-semibold text-slate-900">Corridor Coverage</p>
                    <p className="text-slate-600">
                      New Delhi · Mumbai · Bengaluru · Hyderabad (Remote & In-Person Filing)
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {recentTickets.length > 0 && (
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <h4 className="font-display text-sm font-bold text-slate-950 mb-3">
                  Your Submitted Queries ({recentTickets.length})
                </h4>
                <div className="divide-y divide-slate-200 text-xs">
                  {recentTickets.slice(0, 4).map((t) => (
                    <div key={t.ticketId} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#1D4ED8]">
                          {t.ticketId}
                        </span>
                        <span className="text-slate-500">{t.targetCountry}</span>
                      </div>
                      <p className="font-semibold text-slate-900">{t.queryTopic}</p>
                      <p className="text-slate-600 line-clamp-2">{t.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right column: Leave a message / query form */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6">
            {submittedTicket ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3 pb-4 border-b border-slate-200">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display text-lg font-bold text-slate-950">
                      Query Received
                    </h3>
                    <p className="text-xs font-mono text-slate-500 mt-0.5">
                      Ticket {submittedTicket.ticketId} · {submittedTicket.targetCountry}
                    </p>
                  </div>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">
                  Thank you, <strong className="text-slate-950">{submittedTicket.fullName}</strong>. Your message regarding{' '}
                  <strong className="text-slate-950">{submittedTicket.queryTopic}</strong> has been logged for our India counselor team. A reply will be sent to{' '}
                  <span className="font-mono text-slate-900">{submittedTicket.email}</span>.
                </p>

                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                  {submittedTicket.message}
                </div>

                <button
                  type="button"
                  onClick={() => setSubmittedTicket(null)}
                  className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  Send Another Query
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <h3 className="font-display text-lg font-bold text-slate-950">
                  Send a Message or Visa Query
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="contact-name"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Student / Parent Full Name
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Priya Nair"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="contact-phone"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Phone / WhatsApp Number
                    </label>
                    <input
                      id="contact-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98110 44220"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="contact-email"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="priya.nair@example.in"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="contact-country"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Preferred Destination
                    </label>
                    <select
                      id="contact-country"
                      value={targetCountry}
                      onChange={(e) =>
                        setTargetCountry(e.target.value as CountryId | 'Multiple')
                      }
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-2 focus:outline-[#1D4ED8]"
                    >
                      <option value="UK">United Kingdom</option>
                      <option value="Germany">Germany</option>
                      <option value="Malaysia">Malaysia</option>
                      <option value="Dubai">Dubai (UAE)</option>
                      <option value="Multiple">Comparing Multiple Corridors</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="contact-topic"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Query Topic
                  </label>
                  <select
                    id="contact-topic"
                    value={queryTopic}
                    onChange={(e) => setQueryTopic(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-2 focus:outline-[#1D4ED8]"
                  >
                    {QUERY_TOPICS.map((topic) => (
                      <option key={topic} value={topic}>
                        {topic}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="contact-message"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Your Message or Query
                  </label>
                  <textarea
                    id="contact-message"
                    rows={4}
                    required
                    minLength={10}
                    maxLength={1500}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share your highest qualification, percentage/CGPA, preferred intake, and specific visa or university questions..."
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8] resize-y"
                  />
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                  <span className="text-xs text-slate-500">
                    Your details are used solely to respond to your study visa query.
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors min-h-[44px] disabled:opacity-60 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    {submitting ? 'Submitting Query...' : 'Submit Message'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
