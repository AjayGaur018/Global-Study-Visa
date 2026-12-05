import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';
import type {
  CountryId,
  GroundingSource,
  UniversityRankingItem,
  VisaUpdateItem,
} from '../types/studyVisa.ts';
import { formatInr, parseJsonResponse, sanitizeExternalUrl } from '../utils/formatters.ts';

export type InstitutionFilter = 'all' | 'Public' | 'PrivateOrBranch';

interface LiveUpdatesAndRankingsProps {
  onApplyCountry: (country: CountryId) => void;
  requestedInstitutionFilter?: { filter: InstitutionFilter; seq: number } | null;
}

type CountryFilter = 'all' | CountryId;
type SortField = 'qsWorldRank' | 'annualTuitionInr';

export function LiveUpdatesAndRankings({
  onApplyCountry,
  requestedInstitutionFilter,
}: LiveUpdatesAndRankingsProps) {
  const [countryFilter, setCountryFilter] = useState<CountryFilter>('all');
  const [institutionFilter, setInstitutionFilter] =
    useState<InstitutionFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [waiverOnly, setWaiverOnly] = useState(false);
  const [sortField, setSortField] = useState<SortField>('qsWorldRank');
  const [sortAsc, setSortAsc] = useState(true);

  useEffect(() => {
    if (requestedInstitutionFilter) {
      setInstitutionFilter(requestedInstitutionFilter.filter);
    }
  }, [requestedInstitutionFilter]);

  const [updates, setUpdates] = useState<VisaUpdateItem[]>([]);
  const [universities, setUniversities] = useState<UniversityRankingItem[]>([]);
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [modeLabel, setModeLabel] = useState<
    'curated-reference' | 'live-grounded' | 'ai-refreshed'
  >('curated-reference');
  const [updatedAt, setUpdatedAt] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadData(filter: CountryFilter, refresh: boolean) {
    if (refresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMsg(null);

    try {
      const qs = `country=${encodeURIComponent(filter)}&refresh=${refresh ? 'true' : 'false'}`;
      const [updRes, uniRes] = await Promise.all([
        fetch(`/api/visa-updates?${qs}`, {
          headers: { Accept: 'application/json' },
        }),
        fetch(`/api/university-rankings?${qs}`, {
          headers: { Accept: 'application/json' },
        }),
      ]);

      const [updResult, uniResult] = await Promise.allSettled([
        parseJsonResponse<{
          mode?: string;
          updatedAt?: string;
          updates?: VisaUpdateItem[];
          sources?: GroundingSource[];
          error?: string;
        }>(updRes),
        parseJsonResponse<{
          mode?: string;
          updatedAt?: string;
          universities?: UniversityRankingItem[];
          sources?: GroundingSource[];
          error?: string;
        }>(uniRes),
      ]);

      const updData = updResult.status === 'fulfilled' ? updResult.value : null;
      const uniData = uniResult.status === 'fulfilled' ? uniResult.value : null;

      if (Array.isArray(updData?.updates)) setUpdates(updData.updates);
      if (Array.isArray(uniData?.universities)) setUniversities(uniData.universities);

      const parseErr =
        updResult.status === 'rejected'
          ? updResult.reason instanceof Error
            ? updResult.reason.message
            : 'Unable to parse visa updates.'
          : uniResult.status === 'rejected'
          ? uniResult.reason instanceof Error
            ? uniResult.reason.message
            : 'Unable to parse university rankings.'
          : null;

      if (parseErr || !updRes.ok || !uniRes.ok) {
        throw new Error(
          updData?.error ||
            uniData?.error ||
            parseErr ||
            'Live API refresh returned an error.'
        );
      }

      setSources(
        [...(updData?.sources ?? []), ...(uniData?.sources ?? [])].slice(0, 6)
      );
      setModeLabel(
        updData?.mode === 'live-grounded'
          ? 'live-grounded'
          : updData?.mode === 'ai-refreshed'
          ? 'ai-refreshed'
          : 'curated-reference'
      );
      setUpdatedAt(updData?.updatedAt || new Date().toISOString());
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not reach visa updates API.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void loadData(countryFilter, false);
  }, [countryFilter]);

  const filteredUniversities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return universities
      .filter((u) => {
        if (countryFilter !== 'all' && u.country !== countryFilter) return false;
        if (institutionFilter === 'Public' && u.institutionType !== 'Public') {
          return false;
        }
        if (
          institutionFilter === 'PrivateOrBranch' &&
          u.institutionType === 'Public'
        ) {
          return false;
        }
        if (waiverOnly && !u.indianIeltsWaiver) return false;
        if (!q) return true;
        return (
          u.name.toLowerCase().includes(q) ||
          u.city.toLowerCase().includes(q) ||
          u.institutionType.toLowerCase().includes(q) ||
          u.popularPrograms.some((p) => p.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const diff = a[sortField] - b[sortField];
        return sortAsc ? diff : -diff;
      });
  }, [
    universities,
    countryFilter,
    institutionFilter,
    waiverOnly,
    searchQuery,
    sortField,
    sortAsc,
  ]);

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  }

  return (
    <section id="updates" className="py-14 sm:py-16 border-b border-[#E2E7F0] bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0D1628]">
              Real-Time Visa Updates & University Rankings
            </h2>
            <p className="mt-2 text-base text-[#42516B] max-w-2xl">
              Retrieve grounded immigration policy updates and QS World University Ranking benchmarks across UK, Germany, Malaysia, and Dubai.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Filter updates and rankings by country"
              className="inline-flex items-center p-1 bg-[#E9EDF4] rounded-lg"
            >
              {(['all', 'UK', 'Germany', 'Malaysia', 'Dubai'] as CountryFilter[]).map(
                (item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCountryFilter(item)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      countryFilter === item
                        ? 'bg-white text-[#0D1628] shadow-xs'
                        : 'text-[#42516B] hover:text-[#0D1628]'
                    }`}
                  >
                    {item === 'all' ? 'All Corridors' : item}
                  </button>
                )
              )}
            </div>

            <button
              type="button"
              onClick={() => void loadData(countryFilter, true)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0A1324] hover:bg-[#132240] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[40px] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              {refreshing ? 'Fetching Live Data...' : 'Fetch Live Web Updates'}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-[#54637D]">
          <span>
            Source mode:{' '}
            <strong className="font-semibold text-[#0D1628]">
              {modeLabel === 'live-grounded'
                ? 'Live Web-Grounded API'
                : modeLabel === 'ai-refreshed'
                ? 'Live AI Refresh (Gemini)'
                : 'Curated Baseline Schedule'}
            </strong>
          </span>
          {updatedAt && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Synced {new Date(updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} IST
              </span>
            </>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-5 p-4 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-sm flex items-start gap-3"
          >
            <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Live search refresh returned an issue</p>
              <p className="text-xs text-amber-900 mt-0.5">
                {errorMsg} Showing verified baseline reference records below.
              </p>
            </div>
          </div>
        )}

        {/* Visa Policy Alerts Grid */}
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
          {loading
            ? Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="p-6 rounded-xl border border-[#E2E7F0] bg-[#F8F9FB] animate-pulse space-y-3"
                >
                  <div className="h-3 w-40 bg-slate-200 rounded" />
                  <div className="h-5 w-3/4 bg-slate-200 rounded" />
                  <div className="h-12 w-full bg-slate-200 rounded" />
                </div>
              ))
            : updates.map((upd) => {
                const safeHref = sanitizeExternalUrl(upd.sourceUrl);
                return (
                  <article
                    key={upd.id}
                    className="p-6 rounded-xl border border-[#E2E7F0] bg-[#F8F9FB] flex flex-col justify-between"
                  >
                    <div>
                      <p className="text-xs text-[#54637D]">
                        {upd.country} · {upd.category} · {upd.effectiveWindow}
                      </p>
                      <h3 className="font-display text-lg font-semibold text-[#0D1628] mt-2">
                        {upd.title}
                      </h3>
                      <p className="mt-2.5 text-sm text-[#334155] leading-relaxed">
                        {upd.summary}
                      </p>
                      <p className="mt-3 text-xs text-[#0D1628] bg-white border border-[#E2E7F0] rounded-lg p-3 leading-relaxed">
                        <span className="font-semibold">Action for Indian Applicants: </span>
                        {upd.actionForIndians}
                      </p>
                    </div>

                    <div className="mt-4 pt-3 border-t border-[#E2E7F0] flex items-center justify-between text-xs text-[#54637D]">
                      <span>Source: {upd.sourceName}</span>
                      {safeHref && (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8] hover:underline"
                        >
                          Official Reference
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
        </div>

        {/* Grounded Web Citations when live refresh is run */}
        {sources.length > 0 && (
          <div className="mt-6 p-4 rounded-xl border border-slate-200 bg-slate-50">
            <p className="text-xs font-semibold text-slate-700 mb-2">
              Live Grounded Web Citations
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {sources.map((src) => {
                const safe = sanitizeExternalUrl(src.uri);
                if (!safe) return null;
                return (
                  <a
                    key={safe}
                    href={safe}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#1D4ED8] hover:underline"
                  >
                    {src.title}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                );
              })}
            </div>
          </div>
        )}

        {/* University Rankings Table */}
        <div
          id="university-directory"
          className="mt-12 scroll-mt-20 rounded-xl border border-[#E2E7F0] bg-white overflow-hidden"
        >
          <div className="p-5 border-b border-[#E2E7F0] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#0D1628]">
                Public & International University Ranking Directory
              </h3>
              <p className="text-xs text-[#54637D] mt-0.5">
                QS World Rankings paired with Public / Private / Branch status, annual INR tuition, and CBSE/ISC IELTS waivers.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                role="group"
                aria-label="Filter by institution type"
                className="inline-flex items-center p-1 bg-[#E9EDF4] rounded-lg"
              >
                {(
                  [
                    { id: 'all', label: 'All Types' },
                    { id: 'Public', label: 'Public Universities' },
                    { id: 'PrivateOrBranch', label: 'Private & Branch' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setInstitutionFilter(opt.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      institutionFilter === opt.id
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search university, city, course..."
                  aria-label="Search universities"
                  className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-2 focus:outline-[#1D4ED8] w-60 min-h-[40px]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 min-h-[40px]">
                <input
                  type="checkbox"
                  checked={waiverOnly}
                  onChange={(e) => setWaiverOnly(e.target.checked)}
                  className="rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                />
                IELTS Waiver Eligible
              </label>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5">
                    <button
                      type="button"
                      onClick={() => handleSort('qsWorldRank')}
                      className="inline-flex items-center gap-1 hover:text-slate-950 cursor-pointer"
                    >
                      QS Rank
                      <ArrowUpDown className="w-3.5 h-3.5" />
                    </button>
                  </th>
                  <th className="py-3 px-5">University & City</th>
                  <th className="py-3 px-5">Popular Programs</th>
                  <th className="py-3 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('annualTuitionInr')}
                      className="inline-flex items-center gap-1 hover:text-slate-950 cursor-pointer ml-auto"
                    >
                      Annual Tuition
                      <ArrowUpDown className="w-3.5 h-3.5" />
                    </button>
                  </th>
                  <th className="py-3 px-5">CBSE/ISC Waiver</th>
                  <th className="py-3 px-5">Intakes</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {loading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td className="py-4 px-5" colSpan={7}>
                        <div className="h-4 bg-slate-100 rounded w-full" />
                      </td>
                    </tr>
                  ))
                ) : filteredUniversities.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 px-6 text-center text-sm text-slate-500">
                      No universities match your current search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredUniversities.map((uni) => (
                    <tr key={uni.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5 font-mono font-semibold text-slate-950 tabular-nums">
                        #{uni.qsWorldRank}
                      </td>
                      <td className="py-3.5 px-5">
                        <p className="font-semibold text-slate-950">{uni.name}</p>
                        <p className="text-xs text-slate-500">
                          {uni.city} · {uni.country} ·{' '}
                          <span
                            className={
                              uni.institutionType === 'Public'
                                ? 'font-semibold text-emerald-700'
                                : 'text-slate-600'
                            }
                          >
                            {uni.institutionType}
                          </span>
                        </p>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-slate-700">
                        <p>{uni.popularPrograms.join(' · ')}</p>
                        <p className="text-slate-500 mt-0.5">{uni.scholarshipMax}</p>
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <p className="font-semibold text-slate-950 tabular-nums">
                          {formatInr(uni.annualTuitionInr)}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {uni.localTuitionLabel}
                        </p>
                      </td>
                      <td className="py-3.5 px-5 text-xs">
                        {uni.indianIeltsWaiver ? (
                          <span className="font-medium text-emerald-700">
                            Eligible (70%+ Eng)
                          </span>
                        ) : (
                          <span className="text-slate-600">IELTS / TOEFL req.</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-xs text-slate-700 whitespace-nowrap">
                        {uni.intakes}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => onApplyCountry(uni.country)}
                          className="text-xs font-semibold text-[#1D4ED8] hover:underline whitespace-nowrap cursor-pointer"
                        >
                          Proceed to Fee
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
