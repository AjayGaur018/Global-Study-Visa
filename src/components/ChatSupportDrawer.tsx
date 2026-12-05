import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ExternalLink,
  MessageSquare,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import type { ChatMessage, CountryId } from '../types/studyVisa.ts';
import { sanitizeExternalUrl } from '../utils/formatters.ts';

interface ChatSupportDrawerProps {
  activeCountry: CountryId;
}

const STARTER_PROMPTS = [
  'How long does Germany APS take for Indian students?',
  'Explain UKVI 28-day bank statement vs education loan',
  'Is Admission & SOP Filing free year-round?',
  'Can Indian CBSE students get IELTS waiver in Dubai?',
];

function createWelcomeMessage(): ChatMessage {
  return {
    role: 'model',
    text: 'Hello! Ask any question about student visas, APS, UKVI funds, EMGS, Dubai Knowledge Park, SOPs, or document checklists for Indian applicants.',
  };
}

export function ChatSupportDrawer({ activeCountry }: ChatSupportDrawerProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([createWelcomeMessage()]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, sending, open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  async function sendMessage(text: string, isRetry = false) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const baseHistory = isRetry ? messages : [...messages, { role: 'user' as const, text: trimmed }];
    if (!isRetry) {
      setMessages(baseHistory);
      setInput('');
    }
    setErrorMsg(null);
    setLastFailedPrompt(null);
    setSending(true);

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 25_000);

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          targetCountry: activeCountry,
          messages: baseHistory
            .filter((m) => !m.isFallback)
            .map((m) => ({
              role: m.role,
              text: m.text,
            })),
        }),
      });
      clearTimeout(timeoutId);

      const rawText = await res.text();
      let data: {
        reply?: string;
        sources?: Array<{ title: string; uri: string }>;
        error?: string;
        fallbackGuidance?: string;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error('Received an unexpected response from the chat service. Please retry.');
      }

      if (!res.ok) {
        if (data.fallbackGuidance) {
          setMessages((prev) => [
            ...prev,
            {
              role: 'model',
              text: data.fallbackGuidance!,
              isFallback: true,
              apiNotice: data.error || 'Live AI counselor unavailable.',
            },
          ]);
        }
        setLastFailedPrompt(trimmed);
        throw new Error(data.error || 'Counselor chat could not respond.');
      }

      if (!data.reply) {
        throw new Error('Counselor returned an empty message. Please try again.');
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: data.reply!,
          sources: data.sources ?? [],
        },
      ]);
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      setLastFailedPrompt(trimmed);
      setErrorMsg(
        isAbort
          ? 'The request timed out. Please retry or check your connection.'
          : err instanceof Error
          ? err.message
          : 'Unable to reach support counselor.'
      );
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  function handleResetChat() {
    setMessages([createWelcomeMessage()]);
    setErrorMsg(null);
    setLastFailedPrompt(null);
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open Visa Support Chat"
          className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40 inline-flex items-center gap-2 px-4 h-11 rounded-lg bg-[#0A1324] hover:bg-[#132240] text-white text-sm font-semibold shadow-lg transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF]"
        >
          <MessageSquare className="w-4 h-4 text-amber-300" />
          <span>Visa Chat Support</span>
        </button>
      )}

      {open && (
        <aside
          role="dialog"
          aria-modal="false"
          aria-label="Visa Support Chat"
          className="fixed inset-x-3 bottom-3 sm:inset-auto sm:bottom-5 sm:right-5 z-50 sm:w-[420px] h-[min(580px,84dvh)] bg-white rounded-xl border border-[#E2E7F0] shadow-xl flex flex-col overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 bg-[#0A1324] text-white flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold truncate">
                Global Study Visa Support
              </h2>
              <p className="text-xs text-slate-300 truncate">
                India Admissions Desk · Focus: {activeCountry}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleResetChat}
                aria-label="Reset conversation"
                title="Reset conversation"
                className="p-2 rounded-md text-slate-300 hover:text-white hover:bg-[#132240] cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close Visa Support Chat"
                className="p-2 rounded-md text-slate-300 hover:text-white hover:bg-[#132240] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8FAFC]">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                    msg.role === 'user'
                      ? 'bg-[#1D4ED8] text-white'
                      : msg.isFallback
                      ? 'bg-amber-50/70 border border-amber-200 text-[#0D1628]'
                      : 'bg-white border border-slate-200 text-slate-800'
                  }`}
                >
                  {msg.isFallback && (
                    <p className="text-[11px] font-semibold text-amber-800 mb-1.5">
                      Offline Verified Reference Fallback
                    </p>
                  )}
                  {msg.text}
                </div>
                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-2 max-w-[90%]">
                    {msg.sources.map((src) => {
                      const safe = sanitizeExternalUrl(src.uri);
                      if (!safe) return null;
                      return (
                        <a
                          key={safe}
                          href={safe}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#1D4ED8] hover:underline"
                        >
                          {src.title}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="text-xs text-slate-500 px-2">
                Counselor is checking latest visa guidance...
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 pl-6">
                  {lastFailedPrompt && (
                    <button
                      type="button"
                      onClick={() => void sendMessage(lastFailedPrompt, true)}
                      className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Retry Message
                    </button>
                  )}
                  <a
                    href="#zoom-meetings"
                    onClick={() => setOpen(false)}
                    className="font-semibold text-red-900 hover:underline"
                  >
                    Book 15m Zoom Call
                  </a>
                  <a
                    href="#contact"
                    onClick={() => setOpen(false)}
                    className="font-semibold text-red-900 hover:underline"
                  >
                    Contact Counselor
                  </a>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Starter quick questions */}
          {messages.length <= 2 && (
            <div className="px-3.5 py-2.5 border-t border-slate-200 bg-white flex flex-wrap gap-1.5 shrink-0">
              {STARTER_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendMessage(q)}
                  className="text-[11px] text-left text-slate-700 bg-slate-100 hover:bg-slate-200 px-2.5 py-1.5 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-slate-200 bg-white flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about APS, CAS, IELTS waiver, SOPs..."
              aria-label="Ask a visa question"
              className="flex-1 min-w-0 px-3 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}
    </>
  );
}
