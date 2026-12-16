import { useState } from 'react';
import { ArrowRight, Check, Copy, KeyRound, ShieldCheck, Gauge, Activity } from 'lucide-react';
import { MODEL_CATALOG } from '../types';

interface LandingPortalProps {
  onSignIn: () => Promise<void>;
  authError: string | null;
  isDark: boolean;
  onToggleTheme: () => void;
  publicPromoAvailable: boolean;
}

const SNIPPETS = {
  curl: `curl -X POST https://api.your-app.run.app/api/v1/chat/completions \\
  -H "Authorization: Bearer kl_live_9f4a...c81e" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gemini-4-hydrogen",
    "messages": [
      { "role": "user", "content": "Summarize our Q4 latency metrics." }
    ]
  }'`,
  typescript: `const response = await fetch("/api/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": \`Bearer \${process.env.KEYLOOM_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model: "gemini-4-hydrogen",
    messages: [{ role: "user", content: "Generate structured release notes." }],
  }),
});

const data = await response.json();
console.log(data.choices[0].message.content);`,
  python: `import os, requests

res = requests.post(
    "https://api.your-app.run.app/api/v1/chat/completions",
    headers={"Authorization": f"Bearer {os.environ['KEYLOOM_API_KEY']}"},
    json={
        "model": "gemini-3.1-flash-lite",
        "messages": [{"role": "user", "content": "Classify support ticket priority."}],
    },
)
print(res.json()["choices"][0]["message"]["content"])`,
};

export function LandingPortal({
  onSignIn,
  authError,
  publicPromoAvailable,
}: LandingPortalProps) {
  const [snippetTab, setSnippetTab] = useState<'curl' | 'typescript' | 'python'>('typescript');
  const [copied, setCopied] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(SNIPPETS[snippetTab]);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleAuth = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-950 dark:text-zinc-100">
      {/* 3-Zone Top Bar Contract */}
      <header className="border-b border-zinc-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50 whitespace-nowrap shrink-0"
          >
            Keyloom
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-600 dark:text-zinc-400">
            <a
              href="#capabilities"
              className="hover:text-zinc-950 dark:hover:text-zinc-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#models"
              className="hover:text-zinc-950 dark:hover:text-zinc-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Models
            </a>
            <a
              href="#quickstart"
              className="hover:text-zinc-950 dark:hover:text-zinc-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Quickstart
            </a>
            <a
              href="#security"
              className="hover:text-zinc-950 dark:hover:text-zinc-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Security
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleAuth}
              disabled={signingIn}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {signingIn ? 'Connecting...' : 'Sign in with Google'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="max-w-[1200px] mx-auto px-6">
        {authError && (
          <div className="mt-6 p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-sm text-red-800 dark:text-red-200">
            Authentication error: {authError}
          </div>
        )}

        {/* Hero Split */}
        <section className="py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <p className="text-sm font-medium text-blue-600 dark:text-blue-400">
              Developer LLM Gateway &amp; Key Infrastructure
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 leading-[1.1] text-balance">
              Issue scoped LLM API keys in seconds.
            </h1>
            <p className="text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-xl">
              Generate hashed, rate-limited API keys for your applications, restrict allowed
              Gemini models per key, and inspect live request telemetry from one console.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={handleAuth}
                disabled={signingIn}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <span>{signingIn ? 'Opening Google Sign-In...' : 'Open Developer Console'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#quickstart"
                className="inline-flex items-center px-5 py-2.5 text-sm font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                Explore SDK Integration
              </a>
            </div>
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
              <span>SHA-256 key storage</span>
              <span aria-hidden="true">·</span>
              <span>Per-key RPM limits</span>
              <span aria-hidden="true">·</span>
              <span>SSE streaming gateway</span>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                  Founding Customer Offer · 1 Year Free Pro ($348 value)
                </div>
                <div className="text-xs font-mono text-zinc-600 dark:text-zinc-400">
                  {publicPromoAvailable
                    ? '1 of 1 spot remaining · 2M tokens/mo & 300 RPM per key'
                    : '0 of 1 spots remaining · First customer spot claimed'}
                </div>
              </div>
              {publicPromoAvailable && (
                <button
                  type="button"
                  onClick={handleAuth}
                  disabled={signingIn}
                  className="px-3.5 py-2 text-xs font-medium rounded-md border border-blue-600 text-blue-600 dark:text-blue-400 dark:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  Claim Free Year
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-6 flex">
            <div className="w-full rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col">
              <div className="relative flex-1 min-h-[280px] bg-zinc-100 dark:bg-zinc-800">
                {!imageFailed ? (
                  <img
                    src="/src/assets/images/hero_keyloom_architecture_1795650774874.jpg"
                    alt="Modular brushed aluminum gateway nodes representing isolated API key routing"
                    referrerPolicy="no-referrer"
                    onError={() => setImageFailed(true)}
                    className="w-full h-full lg:h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-zinc-500 dark:text-zinc-400 bg-gradient-to-br from-zinc-100 to-zinc-200 dark:from-zinc-900 dark:to-zinc-800">
                    <KeyRound className="w-10 h-10 mb-3 opacity-60" />
                    <span className="text-sm font-medium">Keyloom Gateway Infrastructure</span>
                  </div>
                )}
              </div>
              <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4 text-xs text-zinc-600 dark:text-zinc-400">
                <span className="font-mono truncate">POST /api/v1/chat/completions</span>
                <span className="whitespace-nowrap shrink-0">Drop-in REST &amp; SSE endpoint</span>
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width 4-Column Capability Strip */}
        <section
          id="capabilities"
          className="py-10 border-y border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8"
        >
          <div className="space-y-2">
            <KeyRound className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold">One-Time Key Reveal</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Raw secrets are displayed once at creation and stored strictly as SHA-256 hashes.
            </p>
          </div>
          <div className="space-y-2">
            <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold">Model Allowlists</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Bind each key to specific Gemini models and pause or permanently revoke keys anytime.
            </p>
          </div>
          <div className="space-y-2">
            <Gauge className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold">Per-Key RPM Quotas</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Enforce sliding-window requests-per-minute caps with standard rate-limit headers.
            </p>
          </div>
          <div className="space-y-2">
            <Activity className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold">Live Request Telemetry</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Test keys in the built-in playground and audit token usage and latency per call.
            </p>
          </div>
        </section>

        {/* Supported Models Section */}
        <section id="models" className="py-16 space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Models available through your gateway
            </h2>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400">
              Scope each application key to the exact model tier required for the workload.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {Object.values(MODEL_CATALOG).map((model) => (
              <div
                key={model.id}
                className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3"
              >
                <div className="flex items-center justify-between gap-4">
                  <h3 className="font-display text-lg font-semibold">{model.label}</h3>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
                    {model.tier} · {model.contextWindow}
                  </span>
                </div>
                <p className="font-mono text-xs text-blue-600 dark:text-blue-400">{model.id}</p>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {model.summary}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Quickstart Code Preview */}
        <section id="quickstart" className="py-14 border-t border-zinc-200 dark:border-zinc-800">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-4">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
                Integrate in three lines
              </h2>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Point your server-side application at Keyloom&apos;s completion endpoint and pass
                your generated Bearer token. Upstream provider credentials never leave the server.
              </p>
              <div id="security" className="pt-2 space-y-2 text-sm text-zinc-600 dark:text-zinc-400">
                <p className="font-medium text-zinc-900 dark:text-zinc-100">
                  Built-in safeguards
                </p>
                <ul className="space-y-1.5 list-disc list-inside">
                  <li>Cryptographic 256-bit key generation on the server</li>
                  <li>Instant pause or permanent key revocation</li>
                  <li>Isolated project workspaces per authenticated account</li>
                </ul>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100 overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-4">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-900">
                  {(['typescript', 'python', 'curl'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setSnippetTab(lang)}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        snippetTab === lang
                          ? 'bg-zinc-800 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {lang === 'typescript' ? 'TypeScript' : lang === 'python' ? 'Python' : 'cURL'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-700 text-zinc-300 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="p-5 text-xs sm:text-sm font-mono overflow-x-auto leading-relaxed text-zinc-200">
                <code>{SNIPPETS[snippetTab]}</code>
              </pre>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 dark:border-zinc-800 py-8 mt-8">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500 dark:text-zinc-400">
          <span>Keyloom · Developer AI Key Management</span>
          <span>Server-side LLM gateway powered by Gemini models</span>
        </div>
      </footer>
    </div>
  );
}
