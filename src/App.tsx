import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminDashboardPage } from './components/AdminDashboardPage.tsx';
import { BrandLogo } from './components/BrandLogo.tsx';
import { ChatSupportDrawer } from './components/ChatSupportDrawer.tsx';
import { ComparisonSection } from './components/ComparisonSection.tsx';
import { ContactSection } from './components/ContactSection.tsx';
import { DocumentVerificationPortal } from './components/DocumentVerificationPortal.tsx';
import { HeroSection } from './components/HeroSection.tsx';
import {
  LiveUpdatesAndRankings,
  type InstitutionFilter,
} from './components/LiveUpdatesAndRankings.tsx';
import { Navbar } from './components/Navbar.tsx';
import { PaymentGatewaySection } from './components/PaymentGatewaySection.tsx';
import {
  SuccessStoriesSection,
  type StoryTab,
} from './components/SuccessStoriesSection.tsx';
import { ToastContainer } from './components/ToastContainer.tsx';
import { ZoomMeetingSection } from './components/ZoomMeetingSection.tsx';
import type {
  CountryId,
  DocumentVerificationRecord,
  ToastMessage,
} from './types/studyVisa.ts';

function isAdminPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/admin';
}

export default function App() {
  const [routeIsAdmin, setRouteIsAdmin] = useState<boolean>(() =>
    isAdminPath(window.location.pathname)
  );
  const [selectedCompare, setSelectedCompare] = useState<CountryId[]>([
    'UK',
    'Germany',
    'Malaysia',
    'Dubai',
  ]);
  const [activeCountry, setActiveCountry] = useState<CountryId>('UK');
  const [docSubmissions, setDocSubmissions] = useState<
    DocumentVerificationRecord[]
  >([]);
  const [rankingsFilterRequest, setRankingsFilterRequest] = useState<{
    filter: InstitutionFilter;
    seq: number;
  } | null>(null);
  const [storiesTabRequest, setStoriesTabRequest] = useState<{
    tab: StoryTab;
    seq: number;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    function handlePopState() {
      setRouteIsAdmin(isAdminPath(window.location.pathname));
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateTo = useCallback((path: '/' | '/admin') => {
    const currentlyAdmin = isAdminPath(window.location.pathname);
    const nextAdmin = path === '/admin';
    if (currentlyAdmin !== nextAdmin) {
      window.history.pushState({}, '', path);
    }
    setRouteIsAdmin(nextAdmin);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (input: Omit<ToastMessage, 'id'>) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ ...input, id }, ...prev].slice(0, 4));
      const timer = setTimeout(() => {
        dismissToast(id);
      }, 5500);
      timersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    const map = timersRef.current;
    return () => {
      map.forEach((timer) => clearTimeout(timer));
      map.clear();
    };
  }, []);

  function scrollToSection(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  }

  function handleToggleCompare(country: CountryId) {
    setSelectedCompare((prev) => {
      if (prev.includes(country)) {
        if (prev.length <= 2) return prev;
        return prev.filter((c) => c !== country);
      }
      return [...prev, country];
    });
  }

  function handleSelectHubFromNav(target: CountryId | 'compare') {
    if (target !== 'compare') {
      setActiveCountry(target);
      setSelectedCompare((prev) =>
        prev.includes(target) ? prev : [...prev, target]
      );
    }
    scrollToSection('compare');
  }

  function handleSelectUniversitiesFromNav(
    filter: InstitutionFilter,
    anchorId: string
  ) {
    setRankingsFilterRequest({ filter, seq: Date.now() });
    scrollToSection(anchorId);
  }

  function handleSelectStoriesTabFromNav(tab: StoryTab) {
    setStoriesTabRequest({ tab, seq: Date.now() });
    scrollToSection('stories');
  }

  function handleJumpToVerification(country: CountryId) {
    setActiveCountry(country);
    scrollToSection('documents');
  }

  function handleJumpToPayment(country: CountryId) {
    setActiveCountry(country);
    scrollToSection('payments');
  }

  const verifiedDocsCount = docSubmissions.filter(
    (s) => s.targetCountry === activeCountry
  ).length;

  if (routeIsAdmin) {
    return (
      <>
        <AdminDashboardPage
          onNavigateHome={() => navigateTo('/')}
          onNotify={addToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FB] text-[#0D1628]">
      <Navbar
        onStartEvaluation={() => scrollToSection('documents')}
        onSelectHub={handleSelectHubFromNav}
        onSelectUniversities={handleSelectUniversitiesFromNav}
        onSelectSection={scrollToSection}
        onSelectStoriesTab={handleSelectStoriesTabFromNav}
        onOpenAdminDashboard={() => navigateTo('/admin')}
      />

      <main className="flex-1">
        <HeroSection
          onCompareClick={() => scrollToSection('compare')}
          onVerifyClick={() => scrollToSection('documents')}
        />

        <ComparisonSection
          selectedCountries={selectedCompare}
          onToggleCountry={handleToggleCompare}
          onSelectForVerification={handleJumpToVerification}
          onSelectForPayment={handleJumpToPayment}
        />

        <LiveUpdatesAndRankings
          onApplyCountry={handleJumpToPayment}
          requestedInstitutionFilter={rankingsFilterRequest}
        />

        <DocumentVerificationPortal
          activeCountry={activeCountry}
          onChangeCountry={setActiveCountry}
          onSubmissionsChange={setDocSubmissions}
          onProceedToStepFee={() => scrollToSection('payments')}
          onNotify={addToast}
        />

        <PaymentGatewaySection
          activeCountry={activeCountry}
          onChangeCountry={setActiveCountry}
          verifiedDocsCount={verifiedDocsCount}
          onNotify={addToast}
        />

        <ZoomMeetingSection
          activeCountry={activeCountry}
          onChangeCountry={setActiveCountry}
          onNotify={addToast}
        />

        <SuccessStoriesSection
          activeCountry={activeCountry}
          requestedTab={storiesTabRequest}
          onNotify={addToast}
        />

        <ContactSection activeCountry={activeCountry} onNotify={addToast} />
      </main>

      <footer className="bg-[#091224] text-slate-300 py-11 border-t border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <BrandLogo className="w-8 h-8 shrink-0" />
            <div>
              <p className="font-display text-base font-semibold text-white">
                Global Study Visa
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                globalstudyvisa.in · Indian Student Advisory for UK, Germany, Malaysia & Dubai
              </p>
            </div>
          </div>
          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center gap-6 text-xs font-medium text-slate-300"
          >
            <a href="#compare" className="hover:text-white transition-colors">
              Comparison
            </a>
            <a href="#updates" className="hover:text-white transition-colors">
              Visa Updates
            </a>
            <a href="#documents" className="hover:text-white transition-colors">
              Free Evaluation
            </a>
            <a href="#payments" className="hover:text-white transition-colors">
              Fee Portal
            </a>
            <a href="#zoom-meetings" className="hover:text-white transition-colors">
              15m Zoom Call
            </a>
            <a href="#stories" className="hover:text-white transition-colors">
              Success Stories
            </a>
            <a href="#contact" className="hover:text-white transition-colors">
              Contact Us
            </a>
            <a
              href="/admin"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/admin');
              }}
              className="text-amber-300 hover:text-amber-200 transition-colors"
            >
              Admin Dashboard
            </a>
          </nav>
        </div>
      </footer>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      <ChatSupportDrawer activeCountry={activeCountry} />
    </div>
  );
}
