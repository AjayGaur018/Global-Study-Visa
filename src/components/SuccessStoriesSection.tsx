import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clock,
  Lock,
  LogOut,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { CountryId, VisaSuccessStory } from '../types/studyVisa.ts';

export type StoryTab = 'gallery' | 'submit' | 'admin';

interface SuccessStoriesSectionProps {
  activeCountry: CountryId;
  requestedTab?: { tab: StoryTab; seq: number } | null;
  onNotify?: (toast: {
    title: string;
    description: string;
    referenceId?: string;
  }) => void;
}

export function SuccessStoriesSection({
  activeCountry,
  requestedTab,
  onNotify,
}: SuccessStoriesSectionProps) {
  const [tab, setTab] = useState<StoryTab>('gallery');
  const [countryFilter, setCountryFilter] = useState<'all' | CountryId>('all');
  const [approvedStories, setApprovedStories] = useState<VisaSuccessStory[]>([]);
  const [loadingStories, setLoadingStories] = useState(true);
  const [brokenStoryPhotos, setBrokenStoryPhotos] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab.tab);
    }
  }, [requestedTab]);

  // Student submission state
  const [studentName, setStudentName] = useState('');
  const [cityIndia, setCityIndia] = useState('');
  const [country, setCountry] = useState<CountryId>(activeCountry);
  const [university, setUniversity] = useState('');
  const [program, setProgram] = useState('');
  const [intake, setIntake] = useState('September 2026');
  const [approvalDays, setApprovalDays] = useState('18');
  const [storyQuote, setStoryQuote] = useState('');
  const [photo, setPhoto] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    previewUrl: string;
  } | null>(null);
  const [submittingStory, setSubmittingStory] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  // Admin moderation state (Bearer token kept strictly in React memory)
  const [adminStatus, setAdminStatus] = useState<{
    envConfigured: boolean;
    claimed: boolean;
  } | null>(null);
  const [adminPasscode, setAdminPasscode] = useState('');
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminStories, setAdminStories] = useState<VisaSuccessStory[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  useEffect(() => {
    setCountry(activeCountry);
  }, [activeCountry]);

  const loadApprovedStories = useCallback(async () => {
    setLoadingStories(true);
    try {
      const res = await fetch('/api/success-stories');
      if (res.ok) {
        const data = await res.json();
        setApprovedStories(data.stories ?? []);
      }
    } catch {
      // Retain existing list
    } finally {
      setLoadingStories(false);
    }
  }, []);

  useEffect(() => {
    void loadApprovedStories();
  }, [loadApprovedStories]);

  const loadAdminStatusAndQueue = useCallback(
    async (token: string | null) => {
      try {
        const statusRes = await fetch('/api/admin/status');
        if (statusRes.ok) {
          setAdminStatus(await statusRes.json());
        }
        if (token) {
          setAdminLoading(true);
          const listRes = await fetch('/api/success-stories/admin', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (listRes.status === 401) {
            setAdminToken(null);
            setAdminStories([]);
            return;
          }
          if (listRes.ok) {
            const data = await listRes.json();
            setAdminStories(data.stories ?? []);
          }
        }
      } catch {
        // Handled cleanly
      } finally {
        setAdminLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (tab === 'admin') {
      void loadAdminStatusAndQueue(adminToken);
    }
  }, [tab, adminToken, loadAdminStatusAndQueue]);

  function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    setSubmitError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (!allowed.has(file.type)) {
      setSubmitError('Please upload a JPG, PNG, or WEBP photo.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setSubmitError('Photo must be 4 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      setPhoto({
        name: file.name,
        mimeType: file.type,
        base64,
        previewUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmitStory(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    if (!photo) {
      setSubmitError('Please upload your student or visa approval photo.');
      return;
    }

    setSubmittingStory(true);
    try {
      const res = await fetch('/api/success-stories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName,
          cityIndia,
          country,
          university,
          program,
          intake,
          approvalDays: Number(approvalDays),
          storyQuote,
          photoMimeType: photo.mimeType,
          photoBase64: photo.base64,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not submit success story.');
      }

      setSubmittedRef(data.storyId);
      setStudentName('');
      setCityIndia('');
      setUniversity('');
      setProgram('');
      setStoryQuote('');
      setPhoto(null);

      onNotify?.({
        title: 'Success Story Queued for Admin Verification',
        description:
          'Your story and photo will appear in the public gallery after admin review.',
        referenceId: data.storyId,
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to submit success story.'
      );
    } finally {
      setSubmittingStory(false);
    }
  }

  async function handleAdminAuth(e: FormEvent) {
    e.preventDefault();
    setAdminError(null);
    setAdminLoading(true);

    const needsBootstrap =
      adminStatus && !adminStatus.envConfigured && !adminStatus.claimed;
    const endpoint = needsBootstrap
      ? '/api/admin/bootstrap'
      : '/api/admin/login';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: adminPasscode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Admin authentication failed.');
      }

      setAdminToken(data.token);
      setAdminPasscode('');
      await loadAdminStatusAndQueue(data.token);
    } catch (err) {
      setAdminError(
        err instanceof Error ? err.message : 'Authentication error.'
      );
    } finally {
      setAdminLoading(false);
    }
  }

  async function handleModerateStory(
    storyId: string,
    action: 'approve' | 'reject'
  ) {
    if (!adminToken) return;
    setAdminError(null);

    try {
      const res = await fetch(
        `/api/success-stories/${encodeURIComponent(storyId)}/verify`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ action }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Verification update failed.');
      }

      await Promise.all([
        loadApprovedStories(),
        loadAdminStatusAndQueue(adminToken),
      ]);

      onNotify?.({
        title:
          action === 'approve'
            ? 'Success Story Approved & Published'
            : 'Submission Marked Rejected',
        description: `${data.story.studentName} (${data.story.country}) updated by admin.`,
        referenceId: storyId,
      });
    } catch (err) {
      setAdminError(
        err instanceof Error ? err.message : 'Could not update story status.'
      );
    }
  }

  const visibleStories = approvedStories.filter((s) =>
    countryFilter === 'all' ? true : s.country === countryFilter
  );
  const pendingCount = adminStories.filter((s) => s.status === 'pending').length;

  return (
    <section
      id="stories"
      className="py-14 sm:py-16 border-t border-[#E2E7F0] bg-white"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-emerald-700 mb-1.5">
              Admin-Verified Student Approvals · Photo Gallery Unlocked Upon Review
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0D1628]">
              Visa Success Stories
            </h2>
            <p className="mt-2 text-base text-[#42516B] max-w-2xl">
              Explore verified Indian student visa approvals across the UK, Germany, Malaysia, and Dubai, or share your own approval photo for admin review and publication.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Success stories views"
            className="inline-flex items-center p-1 bg-[#E9EDF4] rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'gallery'}
              onClick={() => setTab('gallery')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'gallery'
                  ? 'bg-white text-[#0D1628] shadow-xs'
                  : 'text-[#42516B] hover:text-[#0D1628]'
              }`}
            >
              Verified Stories ({approvedStories.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'submit'}
              onClick={() => setTab('submit')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'submit'
                  ? 'bg-white text-[#0D1628] shadow-xs'
                  : 'text-[#42516B] hover:text-[#0D1628]'
              }`}
            >
              Submit Story + Photo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'admin'}
              onClick={() => setTab('admin')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'admin'
                  ? 'bg-white text-[#0D1628] shadow-xs'
                  : 'text-[#42516B] hover:text-[#0D1628]'
              }`}
            >
              Admin Verification
            </button>
          </div>
        </div>

        {/* TAB 1: Public Admin-Verified Stories */}
        {tab === 'gallery' && (
          <div className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
              <div
                role="group"
                aria-label="Filter stories by country"
                className="inline-flex items-center p-1 bg-slate-100 rounded-lg"
              >
                {(['all', 'UK', 'Germany', 'Malaysia', 'Dubai'] as const).map(
                  (c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCountryFilter(c)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        countryFilter === c
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      {c === 'all' ? 'All Corridors' : c}
                    </button>
                  )
                )}
              </div>

              <button
                type="button"
                onClick={() => setTab('submit')}
                className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Got your visa? Share your photo & story
              </button>
            </div>

            {loadingStories ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-72 rounded-xl border border-slate-200 bg-slate-50 animate-pulse"
                  />
                ))}
              </div>
            ) : visibleStories.length === 0 ? (
              <div className="p-10 rounded-xl border border-slate-200 bg-[#F8FAFC] text-center">
                <p className="text-sm text-slate-600">
                  No verified stories for {countryFilter} yet. Submit yours for admin verification.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {visibleStories.map((story) => {
                  const initials = story.studentName
                    .split(' ')
                    .map((p) => p[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase();

                  const showPhoto = Boolean(story.photoDataUrl) && !brokenStoryPhotos[story.id];

                  return (
                    <article
                      key={story.id}
                      className="group rounded-xl border border-[#E2E7F0] bg-[#F8F9FB] overflow-hidden flex flex-col hover:border-slate-300 transition-colors"
                    >
                      {showPhoto ? (
                        <div className="aspect-[4/3] bg-[#0A1324] overflow-hidden border-b border-[#E2E7F0] relative">
                          <img
                            src={story.photoDataUrl}
                            alt={`${story.studentName} — ${story.country} student visa approval`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenStoryPhotos((prev) => ({
                                ...prev,
                                [story.id]: true,
                              }))
                            }
                            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#091224]/75 via-transparent to-transparent pointer-events-none" />
                          <div className="absolute bottom-3 left-4 right-4 text-white">
                            <h3 className="font-display text-base font-semibold">
                              {story.studentName}
                            </h3>
                            <p className="text-xs text-slate-200">
                              {story.cityIndia}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="px-6 pt-6 flex items-center gap-3.5">
                          <div className="w-12 h-12 rounded-lg bg-[#0A1324] text-amber-300 font-display font-semibold text-base flex items-center justify-center shrink-0">
                            {initials}
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-display text-base font-semibold text-[#0D1628] truncate">
                              {story.studentName}
                            </h3>
                            <p className="text-xs text-[#54637D] truncate">
                              {story.cityIndia}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="p-6 flex-1 flex flex-col justify-between">
                        <div>
                          <p className="text-xs text-[#54637D] tabular-nums">
                            {story.country} · {story.intake} · Approved in{' '}
                            {story.approvalDays} days
                          </p>
                          <p className="font-semibold text-sm text-[#0D1628] mt-1.5">
                            {story.university}
                          </p>
                          <p className="text-xs text-[#42516B]">{story.program}</p>

                          <p className="mt-3 text-sm text-[#334155] leading-relaxed">
                            “{story.storyQuote}”
                          </p>
                        </div>

                        <div className="mt-5 pt-3 border-t border-[#E2E7F0] flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <UserCheck className="w-3.5 h-3.5" />
                            Admin Verified
                          </span>
                          <span className="font-mono text-[#54637D]">
                            {story.id}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Student Submission + Photo Upload */}
        {tab === 'submit' && (
          <div className="mt-8 max-w-3xl bg-[#F8FAFC] rounded-xl border border-slate-200 p-6 sm:p-8">
            {submittedRef ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3 pb-4 border-b border-slate-200">
                  <Clock className="w-6 h-6 text-[#1D4ED8] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display text-lg font-bold text-slate-950">
                      Success Story Submitted for Admin Verification
                    </h3>
                    <p className="text-xs font-mono text-slate-500 mt-0.5">
                      Reference {submittedRef} · Status: Pending Admin Review
                    </p>
                  </div>
                </div>
                <p className="text-sm text-slate-700 leading-relaxed">
                  Thank you for sharing your approval story and photo. It will appear publicly in the Verified Stories gallery once reviewed and approved in the{' '}
                  <button
                    type="button"
                    onClick={() => setTab('admin')}
                    className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    Admin Verification Desk
                  </button>
                  .
                </p>
                <button
                  type="button"
                  onClick={() => setSubmittedRef(null)}
                  className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  Submit Another Story
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitStory} className="space-y-5">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-950">
                    Share Your Visa Success Story & Photo
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    All submissions and uploaded photos are moderated by an admin prior to publication.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="story-name"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Student Full Name
                    </label>
                    <input
                      id="story-name"
                      type="text"
                      required
                      value={studentName}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="Neha Kapoor"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="story-city"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Home City in India
                    </label>
                    <input
                      id="story-city"
                      type="text"
                      required
                      value={cityIndia}
                      onChange={(e) => setCityIndia(e.target.value)}
                      placeholder="Jaipur, Rajasthan"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="story-country"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Approved Destination
                    </label>
                    <select
                      id="story-country"
                      value={country}
                      onChange={(e) => setCountry(e.target.value as CountryId)}
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    >
                      <option value="UK">UK</option>
                      <option value="Germany">Germany</option>
                      <option value="Malaysia">Malaysia</option>
                      <option value="Dubai">Dubai</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="story-intake"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Intake Term
                    </label>
                    <input
                      id="story-intake"
                      type="text"
                      required
                      value={intake}
                      onChange={(e) => setIntake(e.target.value)}
                      placeholder="September 2026"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="story-days"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Visa Approval Days
                    </label>
                    <input
                      id="story-days"
                      type="number"
                      min={1}
                      max={180}
                      required
                      value={approvalDays}
                      onChange={(e) => setApprovalDays(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="story-uni"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      University Name
                    </label>
                    <input
                      id="story-uni"
                      type="text"
                      required
                      value={university}
                      onChange={(e) => setUniversity(e.target.value)}
                      placeholder="University of Manchester"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="story-program"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Admitted Program
                    </label>
                    <input
                      id="story-program"
                      type="text"
                      required
                      value={program}
                      onChange={(e) => setProgram(e.target.value)}
                      placeholder="MSc Business Analytics"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="story-photo"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Upload Student / Visa Approval Photo (JPG, PNG, WEBP · Max 4 MB)
                  </label>
                  <label
                    htmlFor="story-photo"
                    className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 border border-dashed border-slate-300 rounded-lg bg-white hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      {photo ? (
                        <img
                          src={photo.previewUrl}
                          alt="Uploaded preview"
                          className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <Camera className="w-5 h-5 text-[#1D4ED8] shrink-0" />
                      )}
                      <div>
                        <p className="text-sm font-medium text-slate-800">
                          {photo ? photo.name : 'Choose a photo to upload'}
                        </p>
                        <p className="text-xs text-slate-500">
                          Published only after admin verification
                        </p>
                      </div>
                    </div>
                    <span className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap shrink-0">
                      Browse Photo
                    </span>
                  </label>
                  <input
                    id="story-photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoUpload}
                    className="sr-only"
                  />
                </div>

                <div>
                  <label
                    htmlFor="story-quote"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Your Visa & Admission Experience (20–600 characters)
                  </label>
                  <textarea
                    id="story-quote"
                    rows={3}
                    required
                    minLength={20}
                    maxLength={600}
                    value={storyQuote}
                    onChange={(e) => setStoryQuote(e.target.value)}
                    placeholder="Share how document evaluation, university shortlisting, or milestone filing helped your approval..."
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                  />
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submittingStory}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors min-h-[44px] disabled:opacity-60 cursor-pointer"
                >
                  {submittingStory
                    ? 'Submitting for Review...'
                    : 'Submit Story for Admin Verification'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* TAB 3: Admin Verification Desk */}
        {tab === 'admin' && (
          <div className="mt-8 bg-[#F8FAFC] rounded-xl border border-slate-200 p-6 sm:p-8">
            {!adminToken ? (
              <form
                onSubmit={handleAdminAuth}
                className="max-w-md space-y-4"
              >
                <div className="flex items-center gap-2.5">
                  <Lock className="w-5 h-5 text-[#1D4ED8]" />
                  <h3 className="font-display text-lg font-bold text-slate-950">
                    {adminStatus &&
                    !adminStatus.envConfigured &&
                    !adminStatus.claimed
                      ? 'First-Run Admin Setup'
                      : 'Admin Verification Sign-In'}
                  </h3>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {adminStatus &&
                  !adminStatus.envConfigured &&
                  !adminStatus.claimed
                    ? 'No ADMIN_PASSCODE secret is set yet. Create an admin passcode (minimum 8 characters) to claim moderation access and verify pending student photos.'
                    : 'Enter your admin passcode to inspect pending student success story submissions and approve photos for public display.'}
                </p>

                <div>
                  <label
                    htmlFor="admin-passcode"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    {adminStatus &&
                    !adminStatus.envConfigured &&
                    !adminStatus.claimed
                      ? 'Create Admin Passcode (min 8 chars)'
                      : 'Admin Passcode'}
                  </label>
                  <input
                    id="admin-passcode"
                    type="password"
                    required
                    minLength={
                      adminStatus &&
                      !adminStatus.envConfigured &&
                      !adminStatus.claimed
                        ? 8
                        : 1
                    }
                    value={adminPasscode}
                    onChange={(e) => setAdminPasscode(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                  />
                </div>

                {adminError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                    <span>{adminError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={adminLoading}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors min-h-[42px] disabled:opacity-60 cursor-pointer"
                >
                  {adminLoading
                    ? 'Authenticating...'
                    : adminStatus &&
                      !adminStatus.envConfigured &&
                      !adminStatus.claimed
                    ? 'Claim Admin Access'
                    : 'Sign In as Admin'}
                </button>
              </form>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-emerald-700" />
                    <div>
                      <h3 className="font-display text-lg font-bold text-slate-950">
                        Admin Moderation Queue
                      </h3>
                      <p className="text-xs text-slate-500">
                        {pendingCount} pending verification · {adminStories.length}{' '}
                        total stories
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAdminToken(null);
                      setAdminStories([]);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>

                {adminError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                    <span>{adminError}</span>
                  </div>
                )}

                <div className="space-y-4">
                  {adminStories.map((story) => (
                    <div
                      key={story.id}
                      className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col md:flex-row gap-5 items-start"
                    >
                      {story.photoDataUrl ? (
                        <img
                          src={story.photoDataUrl}
                          alt={story.studentName}
                          className="w-full md:w-44 aspect-[4/3] object-cover rounded-lg border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-full md:w-44 aspect-[4/3] rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs text-slate-500 shrink-0">
                          No photo attached
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-mono text-slate-500">
                            {story.id} · {story.country} · {story.intake}
                          </p>
                          <span
                            className={`text-xs font-semibold ${
                              story.status === 'approved'
                                ? 'text-emerald-700'
                                : story.status === 'rejected'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {story.status === 'approved'
                              ? 'Approved & Public'
                              : story.status === 'rejected'
                              ? 'Rejected'
                              : 'Pending Verification'}
                          </span>
                        </div>
                        <h4 className="font-display text-base font-bold text-slate-950 mt-1">
                          {story.studentName} — {story.cityIndia}
                        </h4>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {story.university} ({story.program}) · Approved in{' '}
                          {story.approvalDays} days
                        </p>
                        <p className="mt-2.5 text-sm text-slate-700 leading-relaxed">
                          “{story.storyQuote}”
                        </p>

                        <div className="mt-4 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={story.status === 'approved'}
                            onClick={() =>
                              void handleModerateStory(story.id, 'approve')
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-45 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve & Publish Photo
                          </button>
                          <button
                            type="button"
                            disabled={story.status === 'rejected'}
                            onClick={() =>
                              void handleModerateStory(story.id, 'reject')
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg disabled:opacity-45 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
