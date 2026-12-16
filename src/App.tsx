/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  CreditCard,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import { ApiKeysView } from './components/ApiKeysView';
import { BillingView } from './components/BillingView';
import { CreateKeyModal } from './components/CreateKeyModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPortal } from './components/LandingPortal';
import { RequestLogsView, SdkDocsView } from './components/LogsAndDocsViews';
import { OverviewView } from './components/OverviewView';
import { PlaygroundView } from './components/PlaygroundView';
import { ProjectsView } from './components/ProjectsView';
import { useKeyloomData } from './hooks/useKeyloomData';
import { PLAN_CATALOG } from './types';

type NavTab = 'overview' | 'keys' | 'projects' | 'playground' | 'logs' | 'billing' | 'docs';

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'keys', label: 'API Keys', icon: KeyRound },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'playground', label: 'Playground', icon: Terminal },
  { id: 'logs', label: 'Request Logs', icon: Activity },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'docs', label: 'SDK & Docs', icon: BookOpen },
];

function ConsoleApp() {
  const {
    user,
    authReady,
    authError,
    dataLoading,
    profile,
    projects,
    apiKeys,
    usageLogs,
    billingTransactions,
    billingConfig,
    promoOffer,
    publicPromoAvailable,
    sessionRawKeys,
    signInWithGoogle,
    signOutUser,
    createProject,
    updateProject,
    deleteProject,
    createApiKey,
    updateApiKeyPolicy,
    deleteApiKey,
    recordGatewayUsage,
    startSquareCheckout,
    verifySquareCheckout,
    claimFirstYearFreePromo,
    resetFirstYearPromoTestrun,
  } = useKeyloomData();

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [playgroundKeyId, setPlaygroundKeyId] = useState<string | null>(null);
  const [createKeyOpen, setCreateKeyOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Handle Square Checkout return redirect (?billing_return=1&checkout_id=...)
  useEffect(() => {
    if (!user || !profile) return;
    const params = new URLSearchParams(window.location.search);
    const isReturn = params.get('billing_return') === '1';
    const checkoutId = params.get('checkout_id');
    if (!isReturn || !checkoutId) return;

    setActiveTab('billing');
    window.history.replaceState({}, '', window.location.pathname);

    void (async () => {
      try {
        const status = await verifySquareCheckout(checkoutId);
        if (status === 'completed') {
          setCheckoutNotice('Square payment confirmed and applied to your Keyloom account.');
        } else {
          setCheckoutNotice('Square checkout returned. Your payment is awaiting confirmation.');
        }
      } catch {
        // Handled cleanly in BillingView if needed
      }
    })();
  }, [user, profile, verifySquareCheckout]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center">
        <div className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
          Loading Keyloom...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LandingPortal
        onSignIn={signInWithGoogle}
        authError={authError}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        publicPromoAvailable={publicPromoAvailable}
      />
    );
  }

  const currentNavLabel = NAV_ITEMS.find((item) => item.id === activeTab)?.label || 'Overview';
  const defaultCreateProjectId =
    selectedProjectId !== 'all' ? selectedProjectId : projects[0]?.id || '';
  const maxRpmPerKey = PLAN_CATALOG[profile?.plan || 'developer'].maxRpmPerKey;

  const avatarSrc =
    !avatarFailed && (profile?.photoURL || user.photoURL)
      ? profile?.photoURL || user.photoURL || ''
      : '/src/assets/images/avatar_developer_default_1795650775945.jpg';

  const handleNavigate = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between p-4">
      <div className="space-y-6">
        <div className="px-2 py-1 flex items-center justify-between">
          <span className="font-display text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50 whitespace-nowrap">
            Keyloom
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-md text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="space-y-1" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
        <div className="flex items-center gap-3 px-2">
          <img
            src={avatarSrc}
            alt={profile?.displayName || 'Developer avatar'}
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="w-8 h-8 rounded-full object-cover border border-zinc-200 dark:border-zinc-700 shrink-0 bg-zinc-200 dark:bg-zinc-800"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
              {profile?.displayName || user.displayName || 'Developer'}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              {PLAN_CATALOG[profile?.plan || 'developer'].name} Plan
              {profile?.promoCode === 'FIRST_YEAR_FREE' ? ' · Founding' : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{isDark ? 'Light' : 'Dark'}</span>
          </button>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-950 dark:text-zinc-100 flex">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-zinc-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-zinc-950 border-r border-zinc-200 dark:border-zinc-800 h-full z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-zinc-500 dark:text-zinc-400 hidden sm:inline">Console</span>
              <span className="text-zinc-400 dark:text-zinc-600 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                {currentNavLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {projects.length > 0 && (
              <select
                aria-label="Filter by project workspace"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="hidden sm:block px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 max-w-[180px]"
              >
                <option value="all">All Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setCreateKeyOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Generate Key</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-[1200px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewView
              loading={dataLoading}
              profile={profile}
              projects={projects}
              apiKeys={
                selectedProjectId === 'all'
                  ? apiKeys
                  : apiKeys.filter((k) => k.projectId === selectedProjectId)
              }
              usageLogs={
                selectedProjectId === 'all'
                  ? usageLogs
                  : usageLogs.filter((l) => l.projectId === selectedProjectId)
              }
              onOpenCreateKey={() => setCreateKeyOpen(true)}
              onNavigate={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'keys' && (
            <ApiKeysView
              loading={dataLoading}
              projects={projects}
              apiKeys={apiKeys}
              selectedProjectId={selectedProjectId}
              onOpenCreateKey={() => setCreateKeyOpen(true)}
              onUpdatePolicy={updateApiKeyPolicy}
              onDeleteKey={deleteApiKey}
              onTestKey={(keyId) => {
                setPlaygroundKeyId(keyId);
                setActiveTab('playground');
              }}
            />
          )}

          {activeTab === 'projects' && (
            <ProjectsView
              projects={projects}
              apiKeys={apiKeys}
              onCreateProject={createProject}
              onUpdateProject={updateProject}
              onDeleteProject={deleteProject}
              onSelectProjectKeys={(projectId) => {
                setSelectedProjectId(projectId);
                setActiveTab('keys');
              }}
            />
          )}

          {activeTab === 'playground' && (
            <PlaygroundView
              apiKeys={apiKeys}
              sessionRawKeys={sessionRawKeys}
              initialKeyId={playgroundKeyId}
              onOpenCreateKey={() => setCreateKeyOpen(true)}
              onRecordUsage={recordGatewayUsage}
            />
          )}

          {activeTab === 'logs' && (
            <RequestLogsView
              usageLogs={
                selectedProjectId === 'all'
                  ? usageLogs
                  : usageLogs.filter((l) => l.projectId === selectedProjectId)
              }
              projects={projects}
            />
          )}

          {activeTab === 'billing' && (
            <BillingView
              profile={profile}
              userEmail={user.email}
              userUid={user.uid}
              billingTransactions={billingTransactions}
              billingConfig={billingConfig}
              promoOffer={promoOffer}
              onClaimPromo={claimFirstYearFreePromo}
              onResetPromo={resetFirstYearPromoTestrun}
              onStartCheckout={startSquareCheckout}
              onVerifyCheckout={verifySquareCheckout}
              pendingCheckoutNotice={checkoutNotice}
            />
          )}

          {activeTab === 'docs' && <SdkDocsView apiKeys={apiKeys} />}
        </main>
      </div>

      <CreateKeyModal
        open={createKeyOpen}
        projects={projects}
        defaultProjectId={defaultCreateProjectId}
        maxRpmPerKey={maxRpmPerKey}
        onClose={() => setCreateKeyOpen(false)}
        onCreate={createApiKey}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ConsoleApp />
    </ErrorBoundary>
  );
}
