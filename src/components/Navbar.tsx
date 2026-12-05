import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Menu, X } from 'lucide-react';
import type { CountryId } from '../types/studyVisa.ts';
import { BrandLogo } from './BrandLogo.tsx';
import type { InstitutionFilter } from './LiveUpdatesAndRankings.tsx';
import type { StoryTab } from './SuccessStoriesSection.tsx';

interface NavbarProps {
  onStartEvaluation: () => void;
  onSelectHub: (target: CountryId | 'compare') => void;
  onSelectUniversities: (filter: InstitutionFilter, anchorId: string) => void;
  onSelectSection: (sectionId: string) => void;
  onSelectStoriesTab: (tab: StoryTab) => void;
  onOpenAdminDashboard: () => void;
}

type DropdownId = 'hubs' | 'universities' | 'services' | 'stories';

interface DropdownItem {
  label: string;
  description: string;
  onSelect: () => void;
}

export function Navbar({
  onStartEvaluation,
  onSelectHub,
  onSelectUniversities,
  onSelectSection,
  onSelectStoriesTab,
  onOpenAdminDashboard,
}: NavbarProps) {
  const [openDropdown, setOpenDropdown] = useState<DropdownId | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState<DropdownId | null>('hubs');
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    function handlePointerDown(e: MouseEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpenDropdown(null);
        setMobileOpen(false);
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const dropdownTabs: Array<{
    id: DropdownId;
    label: string;
    items: DropdownItem[];
  }> = [
    {
      id: 'hubs',
      label: 'Study Hubs',
      items: [
        {
          label: 'Compare All 4 Corridors',
          description: 'Side-by-side INR tuition, living proof & stay-back matrix',
          onSelect: () => onSelectHub('compare'),
        },
        {
          label: 'United Kingdom (UKVI)',
          description: '1-year Master’s, 28-day funds & CBSE English waiver',
          onSelect: () => onSelectHub('UK'),
        },
        {
          label: 'Germany (APS & Public)',
          description: 'Zero-tuition public tech universities & Sperrkonto',
          onSelect: () => onSelectHub('Germany'),
        },
        {
          label: 'Malaysia (EMGS eVAL)',
          description: 'UK/Aus branch degrees & affordable KL tuition',
          onSelect: () => onSelectHub('Malaysia'),
        },
        {
          label: 'Dubai (UAE Fast-Track)',
          description: '10–15 day university-sponsored residence visas',
          onSelect: () => onSelectHub('Dubai'),
        },
      ],
    },
    {
      id: 'universities',
      label: 'Universities',
      items: [
        {
          label: 'Public Universities List',
          description: 'Filter QS-ranked public universities across all 4 hubs',
          onSelect: () => onSelectUniversities('Public', 'university-directory'),
        },
        {
          label: 'Private & Branch Campuses',
          description: 'Monash Malaysia, Heriot-Watt & Birmingham Dubai',
          onSelect: () =>
            onSelectUniversities('PrivateOrBranch', 'university-directory'),
        },
        {
          label: 'All QS Rankings & Waivers',
          description: 'Full directory with annual INR fees and intakes',
          onSelect: () => onSelectUniversities('all', 'university-directory'),
        },
        {
          label: 'Real-Time Visa Updates',
          description: 'Live web-grounded embassy & financial threshold feed',
          onSelect: () => onSelectSection('updates'),
        },
      ],
    },
    {
      id: 'services',
      label: 'Visa Services',
      items: [
        {
          label: 'Free Document Evaluation (₹0)',
          description: 'Upload passport, transcripts & loan letter for instant check',
          onSelect: () => onSelectSection('documents'),
        },
        {
          label: 'Individual Step Fee Portal',
          description: 'Pay Step 1 Document Pre-Audit first, others after review',
          onSelect: () => onSelectSection('payments'),
        },
        {
          label: '15-Minute Zoom Discussion',
          description: 'Book an IST advisor video slot via Zoom API',
          onSelect: () => onSelectSection('zoom-meetings'),
        },
      ],
    },
    {
      id: 'stories',
      label: 'Stories',
      items: [
        {
          label: 'Verified Student Gallery',
          description: 'Browse admin-approved visa stories & campus photos',
          onSelect: () => onSelectStoriesTab('gallery'),
        },
        {
          label: 'Submit Story + Photo',
          description: 'Upload your approval photo for admin review',
          onSelect: () => onSelectStoriesTab('submit'),
        },
        {
          label: 'Admin Verification Desk',
          description: 'Moderate pending student photo submissions',
          onSelect: () => onSelectStoriesTab('admin'),
        },
        {
          label: 'Applicant Admin Dashboard (/admin)',
          description: 'Cloud Firestore pipeline, step tracker & email updates',
          onSelect: onOpenAdminDashboard,
        },
      ],
    },
  ];

  function toggleDropdown(id: DropdownId) {
    setOpenDropdown((prev) => (prev === id ? null : id));
  }

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#E2E7F0]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Clean single-line brand lockup with custom SVG logo */}
        <a
          href="#top"
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#0D1628] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E40AF]"
        >
          <BrandLogo className="w-8 h-8 shrink-0" />
          <span>Global Study Visa</span>
        </a>

        {/* Zone 2: Concise single-line dropdown tabs + direct contact link */}
        <nav
          ref={navRef}
          aria-label="Primary"
          className="hidden md:flex items-center gap-6 lg:gap-7 text-sm font-medium text-[#42516B]"
        >
          {dropdownTabs.map((tab) => {
            const isOpen = openDropdown === tab.id;
            return (
              <div key={tab.id} className="relative">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-haspopup="true"
                  onClick={() => toggleDropdown(tab.id)}
                  className={`inline-flex items-center gap-1 py-1.5 px-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E40AF] ${
                    isOpen ? 'text-[#1E40AF] font-semibold' : 'hover:text-[#0D1628]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-[#1E40AF]' : 'text-[#54637D]'
                    }`}
                  />
                </button>

                {isOpen && (
                  <div
                    role="menu"
                    aria-label={`${tab.label} submenu`}
                    className="absolute left-0 top-full mt-2.5 w-76 bg-white rounded-xl border border-[#E2E7F0] shadow-xl py-2 z-50"
                  >
                    {tab.items.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenDropdown(null);
                          item.onSelect();
                        }}
                        className="w-full text-left px-4 py-2.5 hover:bg-[#F8F9FB] transition-colors group cursor-pointer"
                      >
                        <p className="text-xs font-semibold text-[#0D1628] group-hover:text-[#1E40AF] transition-colors">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-[#54637D] mt-0.5 leading-snug">
                          {item.description}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          <a
            href="#contact"
            onClick={(e) => {
              e.preventDefault();
              setOpenDropdown(null);
              onSelectSection('contact');
            }}
            className="hover:text-[#0D1628] hover:underline underline-offset-4 decoration-[#1E40AF]/60 transition-colors whitespace-nowrap shrink-0 py-1.5 px-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E40AF]"
          >
            Contact
          </a>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setOpenDropdown(null);
              onStartEvaluation();
            }}
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-[#1E40AF] hover:bg-[#17328B] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] cursor-pointer"
          >
            Free Evaluation
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-[#E2E7F0] text-[#42516B] hover:bg-[#F8F9FB] cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile accordion dropdown navigation */}
      {mobileOpen && (
        <div className="md:hidden border-t border-[#E2E7F0] bg-white px-4 py-4 space-y-2 max-h-[75vh] overflow-y-auto">
          {dropdownTabs.map((tab) => {
            const expanded = mobileExpanded === tab.id;
            return (
              <div key={tab.id} className="border-b border-slate-100 pb-2 last:border-b-0">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() =>
                    setMobileExpanded((prev) => (prev === tab.id ? null : tab.id))
                  }
                  className="w-full flex items-center justify-between px-3 py-2 text-sm font-semibold text-[#0D1628] rounded-lg hover:bg-[#F8F9FB] cursor-pointer"
                >
                  <span>{tab.label}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#54637D] transition-transform duration-150 ${
                      expanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {expanded && (
                  <div className="mt-1 pl-3 space-y-1">
                    {tab.items.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setMobileOpen(false);
                          item.onSelect();
                        }}
                        className="w-full text-left px-3 py-2 text-xs font-medium text-[#42516B] hover:text-[#1E40AF] hover:bg-[#F8F9FB] rounded-lg cursor-pointer"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          <a
            href="#contact"
            onClick={(e) => {
              e.preventDefault();
              setMobileOpen(false);
              onSelectSection('contact');
            }}
            className="block px-3 py-2.5 text-sm font-semibold text-[#0D1628] hover:bg-[#F8F9FB] rounded-lg"
          >
            Contact
          </a>

          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onStartEvaluation();
            }}
            className="w-full mt-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E40AF] hover:bg-[#17328B] rounded-lg cursor-pointer"
          >
            Free Evaluation
          </button>
        </div>
      )}
    </header>
  );
}
