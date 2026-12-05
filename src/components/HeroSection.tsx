import { useState } from 'react';
import { ArrowRight, GraduationCap } from 'lucide-react';

interface HeroSectionProps {
  onCompareClick: () => void;
  onVerifyClick: () => void;
}

export function HeroSection({ onCompareClick, onVerifyClick }: HeroSectionProps) {
  const [heroImageError, setHeroImageError] = useState(false);

  return (
    <section
      id="top"
      className="bg-gradient-to-b from-[#091224] via-[#0E1A33] to-[#132240] text-white border-b border-slate-800/80"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-14 lg:pt-16 lg:pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          {/* Left column: Value proposition & single dominant CTA */}
          <div className="lg:col-span-6 flex flex-col justify-center py-2">
            <p className="text-xs font-medium tracking-wide text-amber-300 mb-4">
              Indian Student Admissions · United Kingdom · Germany · Malaysia · Dubai
            </p>
            <h1
              className="font-display font-semibold tracking-tight text-white leading-[1.08] max-w-xl"
              style={{ fontSize: 'clamp(2.25rem, 4.1vw, 3.65rem)', textWrap: 'balance' }}
            >
              Your Global Education Journey Starts Here
            </h1>
            <p className="mt-5 text-base sm:text-[17px] text-slate-200/90 leading-relaxed max-w-[58ch]">
              Built for Indian CBSE, ISC, and university graduates. Compare real tuition and living proof, upload required documents for a free initial evaluation, and track live university rankings on one unified page.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onVerifyClick}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 cursor-pointer"
              >
                Upload Docs for Free Evaluation
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onCompareClick}
                className="inline-flex items-center px-5 py-3 text-sm font-semibold text-slate-100 bg-white/10 hover:bg-white/15 border border-white/20 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400 cursor-pointer"
              >
                Compare 4 Corridors
              </button>
            </div>

            <p className="mt-6 text-xs tracking-wide text-slate-300/80">
              globalstudyvisa.in · Free initial document evaluation · Live QS ranking & visa feed
            </p>
          </div>

          {/* Right column: Full-height 16:9 student-focused campus photography with measured contrast scrim */}
          <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-white/15 bg-[#0A1324] min-h-[300px] lg:min-h-[450px]">
            {!heroImageError ? (
              <img
                src="/src/assets/images/hero_students_campus_1795892663543.jpg"
                alt="Three joyful Indian university students with backpacks walking together under golden-hour stone university arches"
                referrerPolicy="no-referrer"
                onError={() => setHeroImageError(true)}
                className="w-full h-full lg:h-full object-cover"
              />
            ) : (
              <div className="w-full h-full min-h-[300px] flex flex-col items-center justify-center bg-gradient-to-br from-[#0A1324] via-[#12203B] to-[#1E3A8A] p-8 text-center">
                <GraduationCap className="w-10 h-10 text-amber-300 mb-3" />
                <p className="font-display text-lg font-semibold text-white">
                  Global Study Visa Corridors
                </p>
                <p className="text-sm text-slate-300 mt-1">
                  UK · Germany · Malaysia · Dubai
                </p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#091224]/90 via-[#091224]/25 to-transparent pointer-events-none" />
            <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
              <p className="text-xs font-medium text-amber-300">
                2026–2027 Student Cohorts · Fall & Spring Intakes
              </p>
              <p className="font-display text-lg font-semibold mt-1 leading-snug">
                Guiding Indian scholars from APS New Delhi & UKVI CAS to EMGS eVAL & Dubai Knowledge Park
              </p>
            </div>
          </div>
        </div>

        {/* Full-width 4-column benchmark strip below the hero split */}
        <div className="mt-10 pt-8 border-t border-white/15 grid grid-cols-2 lg:grid-cols-4 gap-6">
          <div>
            <p className="text-xs text-slate-300/80">Initial Document Check</p>
            <p className="font-display text-2xl font-semibold text-white tabular-nums mt-1">
              ₹0 (Free)
            </p>
            <p className="text-xs text-slate-300 mt-0.5">No charge for initial evaluation</p>
          </div>
          <div>
            <p className="text-xs text-slate-300/80">Fastest Visa Turnaround</p>
            <p className="font-display text-2xl font-semibold text-white tabular-nums mt-1">
              10–15 Days
            </p>
            <p className="text-xs text-slate-300 mt-0.5">Dubai university-sponsored route</p>
          </div>
          <div>
            <p className="text-xs text-slate-300/80">Year-1 Total Cost Range</p>
            <p className="font-display text-2xl font-semibold text-white tabular-nums mt-1">
              ₹8.7L – ₹53.2L
            </p>
            <p className="text-xs text-slate-300 mt-0.5">Tuition + living proof in INR</p>
          </div>
          <div>
            <p className="text-xs text-slate-300/80">Post-Study Stay Back</p>
            <p className="font-display text-2xl font-semibold text-white tabular-nums mt-1">
              12–36 Months
            </p>
            <p className="text-xs text-slate-300 mt-0.5">Graduate Route & EU Blue Card paths</p>
          </div>
        </div>
      </div>
    </section>
  );
}
