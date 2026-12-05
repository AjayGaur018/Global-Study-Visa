import { useState } from 'react';
import { Check, FileCheck2, Landmark } from 'lucide-react';
import { DESTINATION_PROFILES } from '../data/destinations.ts';
import type { CountryId, DegreeLevel } from '../types/studyVisa.ts';
import { formatInr, formatInrLakhs } from '../utils/formatters.ts';

interface ComparisonSectionProps {
  selectedCountries: CountryId[];
  onToggleCountry: (id: CountryId) => void;
  onSelectForVerification: (id: CountryId) => void;
  onSelectForPayment: (id: CountryId) => void;
}

export function ComparisonSection({
  selectedCountries,
  onToggleCountry,
  onSelectForVerification,
  onSelectForPayment,
}: ComparisonSectionProps) {
  const [degreeLevel, setDegreeLevel] = useState<DegreeLevel>('masters');
  const [fundingMode, setFundingMode] = useState<'self' | 'loan'>('loan');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const comparedProfiles = DESTINATION_PROFILES.filter((d) =>
    selectedCountries.includes(d.id)
  );

  return (
    <section id="compare" className="py-14 sm:py-16 border-b border-[#E2E7F0] bg-[#F8F9FB]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0D1628]">
              Study Corridor Comparison
            </h2>
            <p className="mt-2 text-base text-[#42516B] max-w-2xl">
              Select two or more destinations to compare real Year-1 INR budgets, blocked-account or bank-holding rules, and post-study work rights for Indian applicants.
            </p>
          </div>

          {/* Interactive segmented controls */}
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Degree level"
              className="inline-flex items-center p-1 bg-[#E9EDF4] rounded-lg"
            >
              <button
                type="button"
                onClick={() => setDegreeLevel('bachelors')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  degreeLevel === 'bachelors'
                    ? 'bg-white text-[#0D1628] shadow-xs'
                    : 'text-[#42516B] hover:text-[#0D1628]'
                }`}
              >
                Bachelor’s
              </button>
              <button
                type="button"
                onClick={() => setDegreeLevel('masters')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  degreeLevel === 'masters'
                    ? 'bg-white text-[#0D1628] shadow-xs'
                    : 'text-[#42516B] hover:text-[#0D1628]'
                }`}
              >
                Master’s
              </button>
            </div>

            <div
              role="group"
              aria-label="Funding mode"
              className="inline-flex items-center p-1 bg-[#E9EDF4] rounded-lg"
            >
              <button
                type="button"
                onClick={() => setFundingMode('loan')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  fundingMode === 'loan'
                    ? 'bg-white text-[#0D1628] shadow-xs'
                    : 'text-[#42516B] hover:text-[#0D1628]'
                }`}
              >
                Education Loan
              </button>
              <button
                type="button"
                onClick={() => setFundingMode('self')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  fundingMode === 'self'
                    ? 'bg-white text-[#0D1628] shadow-xs'
                    : 'text-[#42516B] hover:text-[#0D1628]'
                }`}
              >
                Self-Funded
              </button>
            </div>
          </div>
        </div>

        {/* 4 Student-Focused Destination Cards */}
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
          {DESTINATION_PROFILES.map((dest) => {
            const isSelected = selectedCountries.includes(dest.id);
            const [minTuition, maxTuition] = dest.tuitionRangeInr[degreeLevel];
            const estTotalMin = minTuition + dest.livingCostAnnualInr + dest.visaFeeInr;

            return (
              <article
                key={dest.id}
                className={`group bg-white rounded-xl overflow-hidden border transition-colors flex flex-col ${
                  isSelected ? 'border-[#1E40AF]' : 'border-[#E2E7F0] hover:border-slate-300'
                }`}
              >
                <div className="relative aspect-[4/3] bg-[#0A1324] overflow-hidden">
                  {!brokenImages[dest.id] ? (
                    <img
                      src={dest.imagePath}
                      alt={`Indian and international students on campus in ${dest.name}`}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenImages((prev) => ({ ...prev, [dest.id]: true }))
                      }
                      className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#0E1A33] to-[#0A1324] p-4 text-center">
                      <Landmark className="w-8 h-8 text-amber-300 mb-2" />
                      <span className="font-display font-semibold text-white">
                        {dest.name}
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#091224]/85 via-[#091224]/25 to-transparent pointer-events-none" />
                  <div className="absolute bottom-3 left-4 right-4 text-white">
                    <p className="text-xs text-slate-200 truncate">{dest.regionLabel}</p>
                    <h3 className="font-display text-lg font-semibold mt-0.5">{dest.name}</h3>
                  </div>
                </div>

                <div className="p-5 flex-1 flex flex-col">
                  <p className="text-xs text-[#54637D]">
                    {dest.visaProgram} · {dest.processingDays}
                  </p>

                  <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-xs text-[#54637D]">Tuition / Yr</p>
                      <p className="font-semibold text-[#0D1628] tabular-nums mt-0.5">
                        {formatInrLakhs(minTuition)}–{formatInrLakhs(maxTuition)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#54637D]">Est. Year-1 Total</p>
                      <p className="font-semibold text-[#0D1628] tabular-nums mt-0.5">
                        From {formatInrLakhs(estTotalMin)}
                      </p>
                    </div>
                  </div>

                  <p className="mt-3 text-xs text-[#42516B] leading-relaxed flex-1">
                    {dest.indianStudentHighlights[0]}
                  </p>

                  <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleCountry(dest.id)}
                      disabled={isSelected && selectedCountries.length <= 2}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        isSelected
                          ? 'bg-[#1E40AF]/10 border-[#1E40AF] text-[#1E40AF]'
                          : 'bg-white border-[#E2E7F0] text-[#334155] hover:bg-[#F8F9FB]'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                      {isSelected ? 'In Matrix' : 'Add to Compare'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectForVerification(dest.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#334155] hover:text-[#1E40AF] py-2 px-2 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      Checklist
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Side-by-side comparison matrix */}
        <div className="mt-10 bg-white rounded-xl border border-[#E2E7F0] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E2E7F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-[#0D1628]">
                Side-by-Side Visa & Financial Matrix ({degreeLevel === 'masters' ? 'Master’s' : 'Bachelor’s'} ·{' '}
                {fundingMode === 'loan' ? 'Education Loan Path' : 'Self-Funded Path'})
              </h3>
              <p className="text-xs text-[#54637D] mt-0.5">
                All INR estimates reflect current RBI reference exchange rates for Indian applicants.
              </p>
            </div>
            <span className="text-xs font-mono text-[#54637D] tabular-nums">
              Showing {comparedProfiles.length} of 4 corridors
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70">
                  <th className="py-3.5 px-6 text-xs font-semibold text-slate-600 w-52">
                    Criterion
                  </th>
                  {comparedProfiles.map((d) => (
                    <th
                      key={d.id}
                      className="py-3.5 px-5 text-sm font-bold text-slate-950"
                    >
                      {d.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                <tr className="hover:bg-slate-50/50">
                  <td className="py-3.5 px-6 font-medium text-slate-600">
                    Annual Tuition (INR)
                  </td>
                  {comparedProfiles.map((d) => {
                    const [minT, maxT] = d.tuitionRangeInr[degreeLevel];
                    return (
                      <td key={d.id} className="py-3.5 px-5 font-semibold text-slate-950 tabular-nums">
                        {formatInr(minT)} – {formatInr(maxT)}
                      </td>
                    );
                  })}
                </tr>
                <tr className="hover:bg-slate-50/50">
                  <td className="py-3.5 px-6 font-medium text-slate-600">
                    Living Cost / Year
                  </td>
                  {comparedProfiles.map((d) => (
                    <td key={d.id} className="py-3.5 px-5 text-slate-800 tabular-nums">
                      {formatInr(d.livingCostAnnualInr)}
                    </td>
                  ))}
                </tr>
                <tr className="hover:bg-slate-50/50">
                  <td className="py-3.5 px-6 font-medium text-slate-600">
                    Visa & Mandatory Health Fee
                  </td>
                  {comparedProfiles.map((d) => (
                    <td key={d.id} className="py-3.5 px-5 text-slate-800">
                      <span className="font-semibold tabular-nums block">
                        {formatInr(d.visaFeeInr)}
                      </span>
                      <span className="text-xs text-slate-500">{d.visaFeeLocal}</span>
                    </td>
                  ))}
                </tr>
                <tr className="hover:bg-slate-50/50">
                  <td className="py-3.5 px-6 font-medium text-slate-600">
                    {fundingMode === 'loan' ? 'Loan / Proof Accepted' : 'Liquid Funds Proof'}
                  </td>
                  {comparedProfiles.map((d) => (
                    <td key={d.id} className="py-3.5 px-5 text-xs text-slate-700 leading-relaxed">
                      {d.id === 'Germany' && fundingMode === 'loan'
                        ? 'Education loan funds must still be transferred into an approved German Blocked Account (€11,904).'
                        : d.id === 'UK' && fundingMode === 'loan'
                        ? 'Sanction letters from SBI, HDFC Credila, Axis & nationalized Indian banks are accepted directly by UKVI.'
                        : d.financialProofSummary}
                    </td>
                  ))}
                </tr>
                <tr className="hover:bg-slate-50/50">
                  <td className="py-3.5 px-6 font-medium text-slate-600">
                    Processing Timeline
                  </td>
                  {comparedProfiles.map((d) => (
                    <td key={d.id} className="py-3.5 px-5 text-slate-800 tabular-nums">
                      {d.processingDays}
                    </td>
                  ))}
                </tr>
                <tr className="hover:bg-slate-50/50">
                  <td className="py-3.5 px-6 font-medium text-slate-600">
                    Part-Time Work Rights
                  </td>
                  {comparedProfiles.map((d) => (
                    <td key={d.id} className="py-3.5 px-5 text-xs text-slate-700">
                      {d.partTimeRights}
                    </td>
                  ))}
                </tr>
                <tr className="hover:bg-slate-50/50">
                  <td className="py-3.5 px-6 font-medium text-slate-600">
                    Post-Study Work Visa
                  </td>
                  {comparedProfiles.map((d) => (
                    <td key={d.id} className="py-3.5 px-5 text-xs font-medium text-slate-900">
                      {d.postStudyWork}
                    </td>
                  ))}
                </tr>
                <tr className="hover:bg-slate-50/50">
                  <td className="py-3.5 px-6 font-medium text-slate-600">
                    CBSE / ISC IELTS Waiver
                  </td>
                  {comparedProfiles.map((d) => (
                    <td key={d.id} className="py-3.5 px-5 text-xs text-slate-700">
                      {d.ieltsWaiverNote}
                    </td>
                  ))}
                </tr>
                <tr className="bg-slate-50/50">
                  <td className="py-3.5 px-6 font-medium text-slate-600">Next Step</td>
                  {comparedProfiles.map((d) => (
                    <td key={d.id} className="py-3.5 px-5">
                      <button
                        type="button"
                        onClick={() => onSelectForPayment(d.id)}
                        className="text-xs font-semibold text-[#1D4ED8] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Calculate {d.id} Visa Fee
                      </button>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
