import { ArrowUpRight, KeyRound, Terminal } from 'lucide-react';
import {
  PLAN_CATALOG,
  formatUsdFromMicrodollars,
  type ApiKeyRecord,
  type ProjectRecord,
  type UsageLogRecord,
  type UserProfile,
} from '../types';

interface OverviewViewProps {
  loading: boolean;
  profile: UserProfile | null;
  projects: ProjectRecord[];
  apiKeys: ApiKeyRecord[];
  usageLogs: UsageLogRecord[];
  onOpenCreateKey: () => void;
  onNavigate: (tab: 'keys' | 'playground' | 'logs' | 'docs' | 'billing') => void;
}

function formatNumber(val: number): string {
  return new Intl.NumberFormat('en-US').format(val);
}

function formatTime(ts?: { seconds: number } | null): string {
  if (!ts?.seconds) return 'Just now';
  return new Date(ts.seconds * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function OverviewView({
  loading,
  profile,
  projects,
  apiKeys,
  usageLogs,
  onOpenCreateKey,
  onNavigate,
}: OverviewViewProps) {
  const activeKeys = apiKeys.filter((k) => k.status === 'active').length;
  const totalRequests = apiKeys.reduce((acc, k) => acc + k.requestCount, 0);
  const totalTokens = apiKeys.reduce((acc, k) => acc + k.totalTokens, 0);
  const currentPlan = PLAN_CATALOG[profile?.plan || 'developer'];
  const creditBalance = profile?.creditBalanceMicrodollars ?? 0;

  // Build 7-day request bucket summary from real usageLogs
  const dayBuckets = (() => {
    const days: { label: string; key: string; count: number; tokens: number }[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      days.push({
        label: d.toLocaleDateString(undefined, { weekday: 'short' }),
        key,
        count: 0,
        tokens: 0,
      });
    }
    for (const log of usageLogs) {
      if (!log.createdAt?.seconds) continue;
      const key = new Date(log.createdAt.seconds * 1000).toISOString().slice(0, 10);
      const bucket = days.find((d) => d.key === key);
      if (bucket) {
        bucket.count += 1;
        bucket.tokens += log.totalTokens;
      }
    }
    return days;
  })();

  const maxDayCount = Math.max(1, ...dayBuckets.map((d) => d.count));

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 animate-pulse"
            />
          ))}
        </div>
        <div className="h-64 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-1">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Active API Keys</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums">
            {formatNumber(activeKeys)}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Across {formatNumber(projects.length)} {projects.length === 1 ? 'project' : 'projects'}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-1">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Gateway Requests</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums">
            {formatNumber(totalRequests)}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Cumulative metered calls
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-1">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Tokens Metered</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums">
            {formatNumber(totalTokens)}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Prompt &amp; completion total
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <span>Credit Wallet</span>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Top up
            </button>
          </div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums">
            {formatUsdFromMicrodollars(creditBalance)}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            {currentPlan.name} plan · {formatNumber(currentPlan.maxRpmPerKey)} RPM cap
          </div>
        </div>
      </div>

      {/* Empty State Prompt when no keys exist yet */}
      {apiKeys.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-10 text-center space-y-4">
          <div className="mx-auto w-11 h-11 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center">
            <KeyRound className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-display text-lg font-semibold">Generate your first API key</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Create a scoped key for your application, configure allowed Gemini models and RPM
              limits, and test live completions right from the playground.
            </p>
          </div>
          <div className="pt-2 flex justify-center gap-3">
            <button
              type="button"
              onClick={onOpenCreateKey}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
            >
              Generate API Key
            </button>
            <button
              type="button"
              onClick={() => onNavigate('docs')}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              View SDK Docs
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* 7-Day Request Bar Chart */}
          <div className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 flex flex-col justify-between space-y-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold">7-Day Request Volume</h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Daily gateway invocations recorded across your active keys
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('playground')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Test in Playground</span>
              </button>
            </div>

            <div className="h-44 flex items-end justify-between gap-3 pt-4 border-b border-zinc-200 dark:border-zinc-800 pb-3">
              {dayBuckets.map((day) => {
                const heightPct = day.count > 0 ? Math.max(12, Math.round((day.count / maxDayCount) * 100)) : 4;
                return (
                  <div key={day.key} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                    <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                      {day.count > 0 ? day.count : ''}
                    </span>
                    <div className="w-full max-w-[44px] flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-md transition-all ${
                          day.count > 0
                            ? 'bg-blue-600 dark:bg-blue-500'
                            : 'bg-zinc-200 dark:bg-zinc-800'
                        }`}
                        style={{ height: `${heightPct}%` }}
                        title={`${day.key}: ${day.count} requests (${formatNumber(day.tokens)} tokens)`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
              {dayBuckets.map((day) => (
                <div key={day.key} className="flex-1 text-center font-mono">
                  {day.label}
                </div>
              ))}
            </div>
          </div>

          {/* Quick Actions & Top Keys */}
          <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-base font-semibold">Recent Keys</h2>
              <button
                type="button"
                onClick={() => onNavigate('keys')}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Manage all</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {apiKeys.slice(0, 4).map((k) => (
                <div key={k.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{k.name}</div>
                    <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate">
                      {k.keyPrefix} · {k.rpmLimit} RPM
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono tabular-nums font-medium">
                      {formatNumber(k.requestCount)} req
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 capitalize">
                      {k.status}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Recent Request Activity Table */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold">Recent Gateway Activity</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Latest API calls authenticated by your scoped keys
            </p>
          </div>
          {usageLogs.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('logs')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View full log
            </button>
          )}
        </div>

        {usageLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No requests recorded yet. Send a test prompt in the{' '}
            <button
              type="button"
              onClick={() => onNavigate('playground')}
              className="text-blue-600 dark:text-blue-400 font-medium hover:underline cursor-pointer"
            >
              API Playground
            </button>{' '}
            or call <span className="font-mono">/api/v1/chat/completions</span> from your app.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 px-6">Timestamp</th>
                  <th className="py-3 px-4">Key</th>
                  <th className="py-3 px-4">Model</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Tokens</th>
                  <th className="py-3 px-6 text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
                {usageLogs.slice(0, 6).map((log) => (
                  <tr key={log.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="py-3 px-6 text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                      {formatTime(log.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">{log.keyPrefix}</td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {log.model}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">
                      <span
                        className={
                          log.statusCode >= 200 && log.statusCode < 300
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }
                      >
                        HTTP {log.statusCode}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {formatNumber(log.totalTokens)}
                    </td>
                    <td className="py-3 px-6 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {formatNumber(log.latencyMs)} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
