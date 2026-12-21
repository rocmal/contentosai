import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { PostComposerHost } from './components/PostComposer';
import { FloatingAIAssistant } from './components/FloatingAIAssistant';
import { GuidedTourModal } from './components/GuidedTourModal';
import { Header } from './components/Header';
import { LandingPage } from './components/LandingPage';
import { PrivacyPolicyPage, TermsOfServicePage } from './components/LegalPage';
import { ConnectGuidePage, guideIdFromPath } from './components/ConnectGuidePage';
import { LoginView } from './components/LoginView';
import { MobileNav } from './components/MobileNav';
import { Sidebar } from './components/Sidebar';
import { useAuth } from './contexts/AuthContext';
import { getMyBrandProfile, PurchasablePlan } from './lib/api';
import { applyDarkMode, initialDarkMode, saveDarkMode } from './lib/theme';

import { AIAgentsView } from './components/views/AIAgentsView';
import { AIStudioView } from './components/views/AIStudioView';
import { AnalyticsView } from './components/views/AnalyticsView';
import { AutomationView } from './components/views/AutomationView';
import { BillingView } from './components/views/BillingView';
import { BrandBrainView } from './components/views/BrandBrainView';
import { CampaignsView } from './components/views/CampaignsView';
import { ContentCalendarView } from './components/views/ContentCalendarView';
import { DashboardView } from './components/views/DashboardView';
import { HelpGuideView } from './components/views/HelpGuideView';
import { ImageStudioView } from './components/views/ImageStudioView';
import { IntegrationsView } from './components/views/IntegrationsView';
import { ResetPasswordPage, VerifyEmailPage } from './components/AuthLinkPages';
import { MarketplaceView } from './components/views/MarketplaceView';
import { MediaLibraryView } from './components/views/MediaLibraryView';
import { FacebookPostsView, InstagramPostsView } from './components/views/FacebookPostsView';
import { LinkedInPostsView } from './components/views/LinkedInPostsView';
import { YouTubePostsView } from './components/views/YouTubePostsView';
import { YouTubeUploaderHost } from './components/YouTubeUploader';
import { ProjectsView } from './components/views/ProjectsView';
import { SettingsView } from './components/views/SettingsView';
import { ProfileView } from './components/views/ProfileView';
import { TeamView } from './components/views/TeamView';
import { AdminView } from './components/views/AdminView';
import { AdsView } from './components/views/AdsView';
import { VideoStudioView } from './components/views/VideoStudioView';
import { VoiceStudioView } from './components/views/VoiceStudioView';
import { CharacterStudioView } from './components/views/CharacterStudioView';

import {
  emptyBrandBrain,
} from './mockData';
import {
  BrandBrain,
  ViewType,
} from './types';

const VIEW_TYPES: ViewType[] = [
  'dashboard',
  'ai-studio',
  'projects',
  'campaigns',
  'calendar',
  'video-studio',
  'image-studio',
  'voice-studio',
  'character-studio',
  'brand-brain',
  'media-library',
  'linkedin-posts',
  'facebook-posts',
  'instagram-posts',
  'youtube-posts',
  'ads',
  'automation',
  'ai-agents',
  'analytics',
  'marketplace',
  'team',
  'integrations',
  'billing',
  'settings',
  'profile',
  'help',
  'admin',
];

function isViewType(value: string): value is ViewType {
  return (VIEW_TYPES as string[]).includes(value);
}

/** Reads the current view straight out of the URL hash (e.g. "#video-studio")
 * so a bookmark/refresh/paste lands on the same screen instead of always
 * resetting to Dashboard - this app has no router, the hash is the only
 * thing that survives a full page load. */
function getViewFromHash(): ViewType | null {
  const hash = window.location.hash.replace(/^#/, '');
  return isViewType(hash) ? hash : null;
}

/** Logged-out visitors get real paths - "/" (LandingPage), "/login" and
 * "/signup" (both LoginView, different initial mode), plus "/privacy" and
 * "/terms" (static legal pages Meta's App Review needs a working URL for) -
 * via plain pushState instead of a router dependency, since server.ts
 * already falls back to index.html for any unmatched path in both dev
 * (Vite's appType: 'spa') and prod (its explicit `app.get('*', ...)`). */
type PublicRoute =
  | 'landing'
  | 'login'
  | 'signup'
  | 'privacy'
  | 'terms'
  | 'guide'
  | 'reset-password'
  | 'verify-email';

function getPublicRouteFromPath(): PublicRoute {
  if (window.location.pathname === '/login') return 'login';
  if (window.location.pathname === '/signup') return 'signup';
  if (window.location.pathname === '/privacy') return 'privacy';
  if (window.location.pathname === '/terms') return 'terms';
  if (window.location.pathname === '/guides' || window.location.pathname.startsWith('/guides/')) return 'guide';
  if (window.location.pathname === '/reset-password') return 'reset-password';
  if (window.location.pathname === '/verify-email') return 'verify-email';
  return 'landing';
}

export function App() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const [currentView, setCurrentView] = useState<ViewType>(() => getViewFromHash() ?? 'dashboard');
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(() => getPublicRouteFromPath());
  const [darkMode, setDarkMode] = useState<boolean>(initialDarkMode);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  // Desktop only: the sidebar folds down to an icon rail. Kept per browser.
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('lumora.sidebarCollapsed') === '1';
    } catch {
      return false;
    }
  });
  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      try {
        window.localStorage.setItem('lumora.sidebarCollapsed', prev ? '0' : '1');
      } catch {
        // Storage blocked: it just won't be remembered.
      }
      return !prev;
    });
  };
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);

  // Ctrl+K (Cmd+K on a Mac) opens or closes the global search from anywhere in the app.
  useEffect(() => {
    if (!isAuthenticated) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAuthenticated]);
  const [isTourOpen, setIsTourOpen] = useState<boolean>(false);
  // Set when a visitor clicks a Starter/Pro pricing card on the landing page
  // (see LandingPage's onSignupClick) - carried through the signup form
  // entirely in memory (no query param/storage needed, this is one SPA
  // instance) so the new account lands straight on Billing with checkout
  // already open instead of a bare dashboard.
  const [pendingCheckoutPlan, setPendingCheckoutPlan] = useState<PurchasablePlan | null>(null);

  // Application Persistent State
  // Starts as the local mock so every view has something to render
  // immediately; replaced by the real persisted profile (if any exists yet)
  // once the fetch below resolves.
  const [brandBrain, setBrandBrain] = useState<BrandBrain>(emptyBrandBrain);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    getMyBrandProfile().then((profile) => {
      if (!cancelled && profile) setBrandBrain(profile);
    }).catch(() => {
      // No brand profile yet, or a transient fetch error - the empty starting point stays.
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // Light/dark is each person's own choice, kept in this browser (src/lib/theme.ts). It used to be saved as a
  // workspace setting, which would have switched the whole team (and members could not save it).
  const toggleDarkMode = () => {
    setDarkMode((prev) => {
      const next = !prev;
      saveDarkMode(next);
      return next;
    });
  };

  useEffect(() => {
    applyDarkMode(darkMode);
  }, [darkMode]);

  // Keep the URL hash in sync with the current view - lets a bookmark,
  // refresh, or pasted link (e.g. http://localhost:3000/#video-studio) open
  // directly to that screen, and makes browser back/forward move between
  // views instead of doing nothing. Only applies to the authenticated app -
  // otherwise this stamps a stale "#dashboard" onto the logged-out landing
  // page/login URL before anyone has actually navigated anywhere.
  useEffect(() => {
    if (!isAuthenticated) return;
    if (window.location.hash.replace(/^#/, '') !== currentView) {
      window.location.hash = currentView;
    }
  }, [currentView, isAuthenticated]);

  // Strip any stray view hash (e.g. a leftover "#dashboard" from a prior
  // session) while logged out, since the landing page/login have no views.
  useEffect(() => {
    if (!isAuthenticated && window.location.hash) {
      window.history.replaceState({}, '', window.location.pathname + window.location.search);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    const onHashChange = () => {
      const view = getViewFromHash();
      if (view) setCurrentView(view);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const onPopState = () => setPublicRoute(getPublicRouteFromPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToLogin = () => {
    window.history.pushState({}, '', '/login');
    setPublicRoute('login');
  };

  const navigateToSignup = (plan?: PurchasablePlan) => {
    if (plan) setPendingCheckoutPlan(plan);
    window.history.pushState({}, '', '/signup');
    setPublicRoute('signup');
  };

  // Once the new account exists, jump straight to Billing so the
  // auto-triggered checkout (passed to BillingView below) is immediately visible.
  useEffect(() => {
    if (isAuthenticated && pendingCheckoutPlan) {
      setCurrentView('billing');
    }
  }, [isAuthenticated, pendingCheckoutPlan]);

  const navigateToLanding = () => {
    window.history.pushState({}, '', '/');
    setPublicRoute('landing');
  };

  // Land on Integrations after the Meta OAuth redirect (?meta_connected=1 /
  // ?meta_error=...) so the connect result is actually visible, even if the
  // callback redirect ever loses its #integrations hash for some reason.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('meta_connected') || params.has('meta_error')) {
      setCurrentView('integrations');
    }
    // The same for the Ads page's own Facebook sign-in (?ads_connected=1 / ?ads_error=...).
    if (params.has('ads_connected') || params.has('ads_error')) {
      setCurrentView('ads');
    }
  }, []);


  // Privacy/Terms are static, unauthenticated pages - served regardless of
  // auth/loading state so a direct link (e.g. from Meta's App Review) always
  // resolves, even mid-session for a logged-in user.
  if (publicRoute === 'privacy') {
    return <PrivacyPolicyPage onBack={navigateToLanding} />;
  }
  // The connect guides (/guides, /guides/<id>) open the same way, so they can be sent to someone.
  if (publicRoute === 'guide') {
    return <ConnectGuidePage guideId={guideIdFromPath(window.location.pathname)} onBack={navigateToLanding} />;
  }
  if (publicRoute === 'terms') {
    return <TermsOfServicePage onBack={navigateToLanding} />;
  }

  // Emailed links (password reset, email verification) work whether or not
  // the visitor is signed in; "continue" drops the token from the URL.
  if (publicRoute === 'reset-password') {
    return <ResetPasswordPage onContinue={navigateToLogin} />;
  }
  if (publicRoute === 'verify-email') {
    return <VerifyEmailPage onContinue={isAuthenticated ? navigateToLanding : navigateToLogin} />;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    if (publicRoute === 'login') {
      return <LoginView initialMode="signin" onBack={navigateToLanding} />;
    }
    if (publicRoute === 'signup') {
      return <LoginView initialMode="signup" onBack={navigateToLanding} />;
    }
    return <LandingPage onLoginClick={navigateToLogin} onSignupClick={navigateToSignup} />;
  }

  return (
    <div className={`min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-150`}>
      {/* Sidebar Navigation */}
      <Sidebar
        currentView={currentView}
        onNavigate={(view) => setCurrentView(view)}
        isOpenMobile={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={toggleSidebarCollapsed}
      />

      {/* Main Content Area Layout */}
      <div className={`${sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-64'} flex flex-col min-h-screen transition-[padding] duration-200`}>
        {/* Top Header */}
        <Header
          currentView={currentView}
          onNavigate={(view) => setCurrentView(view)}
          theme={darkMode ? 'dark' : 'light'}
          onToggleTheme={toggleDarkMode}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onStartTour={() => setIsTourOpen(true)}
          user={user}
        />

        {/* View Viewport Canvas */}
        <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {currentView === 'dashboard' && (
            <DashboardView
              onNavigate={(v) => setCurrentView(v)}
              brandBrain={brandBrain}
            />
          )}

          {currentView === 'ai-studio' && (
            <AIStudioView
              brandBrain={brandBrain}
              onNavigate={(v) => setCurrentView(v)}
            />
          )}

          {currentView === 'brand-brain' && (
            <BrandBrainView
              brandBrain={brandBrain}
              onUpdateBrandBrain={(nb) => setBrandBrain(nb)}
            />
          )}

          {currentView === 'projects' && (
            <ProjectsView
              onNavigate={(v) => setCurrentView(v)}
            />
          )}

          {currentView === 'campaigns' && (
            <CampaignsView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'calendar' && (
            <ContentCalendarView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'video-studio' && (
            <VideoStudioView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'image-studio' && (
            <ImageStudioView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'voice-studio' && (
            <VoiceStudioView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'character-studio' && (
            <CharacterStudioView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'media-library' && (
            <MediaLibraryView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'linkedin-posts' && (
            <LinkedInPostsView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'facebook-posts' && (
            <FacebookPostsView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'instagram-posts' && (
            <InstagramPostsView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'youtube-posts' && (
            <YouTubePostsView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'automation' && (
            <AutomationView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'ai-agents' && (
            <AIAgentsView
              onNavigate={(v) => setCurrentView(v)}
            />
          )}

          {currentView === 'analytics' && (
            <AnalyticsView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'marketplace' && (
            <MarketplaceView
              brandBrain={brandBrain}
              onUpdateBrandBrain={(nb) => setBrandBrain(nb)}
              onNavigate={(v) => setCurrentView(v)}
            />
          )}

          {currentView === 'admin' && <AdminView />}

          {currentView === 'ads' && <AdsView />}

          {currentView === 'team' && (
            <TeamView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'integrations' && (
            <IntegrationsView onNavigate={(v) => setCurrentView(v)} />
          )}

          {currentView === 'billing' && (
            <BillingView
              onNavigate={(v) => setCurrentView(v)}
              autoCheckoutPlan={pendingCheckoutPlan}
              onAutoCheckoutStarted={() => setPendingCheckoutPlan(null)}
            />
          )}

          {currentView === 'settings' && (
            <SettingsView
              darkMode={darkMode}
              onToggleDarkMode={toggleDarkMode}
              onNavigate={(v) => setCurrentView(v)}
            />
          )}

          {currentView === 'profile' && <ProfileView onNavigate={(v) => setCurrentView(v)} />}

          {currentView === 'help' && (
            <HelpGuideView
              onNavigate={(v) => setCurrentView(v)}
              onStartTour={() => setIsTourOpen(true)}
            />
          )}
        </main>
      </div>

      {/* Guided Tour Modal Popup */}
      <GuidedTourModal
        isOpen={isTourOpen}
        onClose={() => setIsTourOpen(false)}
        onNavigate={(v) => setCurrentView(v)}
        onOpenVideoTutorial={() => setCurrentView('help')}
      />

      {/* Floating Elements */}
      <FloatingAIAssistant currentView={currentView} onNavigate={(view) => setCurrentView(view)} />

      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigate={(v) => setCurrentView(v)}
      />

      {/* Create post: opened from the Calendar, Gallery, studios and Create menus (openPostComposer). */}
      <PostComposerHost onNavigate={(v) => setCurrentView(v)} />
      <YouTubeUploaderHost onNavigate={(v) => setCurrentView(v)} />

      <MobileNav
        currentView={currentView}
        onNavigate={(v) => setCurrentView(v)}
        onToggleSidebar={() => setMobileSidebarOpen(!mobileSidebarOpen)}
      />
    </div>
  );
}

export default App;
