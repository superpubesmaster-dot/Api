import { useEffect, useState } from 'react';
import { Play, Loader2, KeyRound } from 'lucide-react';
import {
  MODEL_CATALOG,
  formatUsdFromMicrodollars,
  type AllowedModel,
  type ApiKeyRecord,
} from '../types';

interface PlaygroundViewProps {
  apiKeys: ApiKeyRecord[];
  sessionRawKeys: Record<string, string>;
  initialKeyId: string | null;
  onOpenCreateKey: () => void;
  onRecordUsage: (entry: {
    keyRecord: ApiKeyRecord;
    model: AllowedModel;
    statusCode: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costMicrodollars: number;
    latencyMs: number;
    remainingCreditsMicrodollars?: number;
    monthlyTokensUsed?: number;
  }) => Promise<void>;
}

export function PlaygroundView({
  apiKeys,
  sessionRawKeys,
  initialKeyId,
  onOpenCreateKey,
  onRecordUsage,
}: PlaygroundViewProps) {
  const activeKeys = apiKeys.filter((k) => k.status === 'active');
  const [selectedKeyId, setSelectedKeyId] = useState<string>(
    initialKeyId || activeKeys[0]?.id || ''
  );
  const [manualRawKey, setManualRawKey] = useState('');
  const [model, setModel] = useState<AllowedModel>('gemini-4-hydrogen');
  const [systemPrompt, setSystemPrompt] = useState(
    'You are a concise backend architecture assistant.'
  );
  const [userPrompt, setUserPrompt] = useState(
    'Design a JSON schema for rate-limit headers in a developer API gateway.'
  );
  const [streamMode, setStreamMode] = useState(true);
  const [running, setRunning] = useState(false);

  const [outputText, setOutputText] = useState('');
  const [meta, setMeta] = useState<{
    statusCode: number;
    latencyMs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costMicrodollars: number;
    rateRemaining?: string;
    rateLimit?: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialKeyId) {
      setSelectedKeyId(initialKeyId);
    } else if (!selectedKeyId && activeKeys[0]) {
      setSelectedKeyId(activeKeys[0].id);
    }
  }, [initialKeyId, activeKeys, selectedKeyId]);

  const selectedKeyRecord = activeKeys.find((k) => k.id === selectedKeyId) || activeKeys[0];
  const sessionSecret = selectedKeyRecord ? sessionRawKeys[selectedKeyRecord.id] || '' : '';
  const effectiveSecret = manualRawKey.trim() || sessionSecret;

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setOutputText('');
    setMeta(null);

    if (!effectiveSecret) {
      setErrorMsg(
        'Paste your raw API key above or generate a new key in this session to test live gateway calls.'
      );
      return;
    }
    if (!userPrompt.trim()) {
      setErrorMsg('Enter a prompt to send to the gateway.');
      return;
    }

    setRunning(true);
    const started = performance.now();

    try {
      const response = await fetch('/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${effectiveSecret}`,
        },
        body: JSON.stringify({
          model,
          stream: streamMode,
          systemInstruction: systemPrompt.trim() || undefined,
          messages: [{ role: 'user', content: userPrompt.trim() }],
        }),
      });

      const rateRemaining = response.headers.get('X-RateLimit-Remaining') || undefined;
      const rateLimit = response.headers.get('X-RateLimit-Limit') || undefined;

      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        const msg = errBody.error?.message || `Gateway returned HTTP ${response.status}`;
        const elapsed = Math.round(performance.now() - started);
        setErrorMsg(msg);
        setMeta({
          statusCode: response.status,
          latencyMs: elapsed,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          costMicrodollars: 0,
          rateRemaining,
          rateLimit,
        });

        if (selectedKeyRecord) {
          await onRecordUsage({
            keyRecord: selectedKeyRecord,
            model,
            statusCode: response.status,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            costMicrodollars: 0,
            latencyMs: elapsed,
          });
        }
        return;
      }

      if (streamMode && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalStats = {
          latencyMs: Math.round(performance.now() - started),
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          costMicrodollars: 0,
          remainingCreditsMicrodollars: undefined as number | undefined,
          monthlyTokensUsed: undefined as number | undefined,
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() || '';

          for (const evt of events) {
            const line = evt.trim();
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload) as {
                delta?: string;
                done?: boolean;
                latencyMs?: number;
                costMicrodollars?: number;
                remainingCreditsMicrodollars?: number;
                monthlyTokensUsed?: number;
                usage?: {
                  promptTokens: number;
                  completionTokens: number;
                  totalTokens: number;
                };
                error?: { message?: string };
              };
              if (parsed.error?.message) {
                setErrorMsg(parsed.error.message);
              }
              if (parsed.delta) {
                setOutputText((prev) => prev + parsed.delta);
              }
              if (parsed.done && parsed.usage) {
                finalStats = {
                  latencyMs: parsed.latencyMs ?? Math.round(performance.now() - started),
                  promptTokens: parsed.usage.promptTokens,
                  completionTokens: parsed.usage.completionTokens,
                  totalTokens: parsed.usage.totalTokens,
                  costMicrodollars: parsed.costMicrodollars ?? 0,
                  remainingCreditsMicrodollars: parsed.remainingCreditsMicrodollars,
                  monthlyTokensUsed: parsed.monthlyTokensUsed,
                };
              }
            } catch {
              // Ignore partial SSE chunk parse
            }
          }
        }

        setMeta({
          statusCode: 200,
          latencyMs: finalStats.latencyMs,
          promptTokens: finalStats.promptTokens,
          completionTokens: finalStats.completionTokens,
          totalTokens: finalStats.totalTokens,
          costMicrodollars: finalStats.costMicrodollars,
          rateRemaining,
          rateLimit,
        });

        if (selectedKeyRecord) {
          await onRecordUsage({
            keyRecord: selectedKeyRecord,
            model,
            statusCode: 200,
            promptTokens: finalStats.promptTokens,
            completionTokens: finalStats.completionTokens,
            totalTokens: finalStats.totalTokens,
            costMicrodollars: finalStats.costMicrodollars,
            latencyMs: finalStats.latencyMs,
            remainingCreditsMicrodollars: finalStats.remainingCreditsMicrodollars,
            monthlyTokensUsed: finalStats.monthlyTokensUsed,
          });
        }
      } else {
        const data = (await response.json()) as {
          text?: string;
          latencyMs?: number;
          costMicrodollars?: number;
          remainingCreditsMicrodollars?: number;
          monthlyTokensUsed?: number;
          usage?: {
            promptTokens: number;
            completionTokens: number;
            totalTokens: number;
          };
        };
        const elapsed = data.latencyMs ?? Math.round(performance.now() - started);
        const promptTokens = data.usage?.promptTokens ?? 0;
        const completionTokens = data.usage?.completionTokens ?? 0;
        const totalTokens = data.usage?.totalTokens ?? promptTokens + completionTokens;
        const costMicrodollars = data.costMicrodollars ?? 0;

        setOutputText(data.text || '');
        setMeta({
          statusCode: 200,
          latencyMs: elapsed,
          promptTokens,
          completionTokens,
          totalTokens,
          costMicrodollars,
          rateRemaining,
          rateLimit,
        });

        if (selectedKeyRecord) {
          await onRecordUsage({
            keyRecord: selectedKeyRecord,
            model,
            statusCode: 200,
            promptTokens,
            completionTokens,
            totalTokens,
            costMicrodollars,
            latencyMs: elapsed,
            remainingCreditsMicrodollars: data.remainingCreditsMicrodollars,
            monthlyTokensUsed: data.monthlyTokensUsed,
          });
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setRunning(false);
    }
  };

  if (activeKeys.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-10 text-center space-y-4">
        <div className="mx-auto w-11 h-11 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center">
          <KeyRound className="w-5 h-5 text-blue-600 dark:text-blue-400" />
        </div>
        <div className="max-w-md mx-auto space-y-1.5">
          <h2 className="font-display text-lg font-semibold">An active API key is required</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Generate an API key first to authenticate live requests through Keyloom&apos;s gateway.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateKey}
          className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
        >
          Generate API Key
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleRun}
        className="lg:col-span-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-base font-semibold">Request Builder</h2>
          <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
            POST /api/v1/chat/completions
          </span>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="pg-key-select" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Target key policy
          </label>
          <select
            id="pg-key-select"
            value={selectedKeyRecord?.id || ''}
            onChange={(e) => setSelectedKeyId(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          >
            {activeKeys.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name} ({k.keyPrefix})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="pg-raw-key" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Bearer secret{' '}
            {sessionSecret ? (
              <span className="text-emerald-600 dark:text-emerald-400">
                (auto-filled from current session)
              </span>
            ) : (
              <span className="text-zinc-500 dark:text-zinc-400">
                (paste your saved secret key)
              </span>
            )}
          </label>
          <input
            id="pg-raw-key"
            type="password"
            value={manualRawKey || sessionSecret}
            onChange={(e) => setManualRawKey(e.target.value)}
            placeholder="kl_live_..."
            className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="pg-model" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Model
            </label>
            <select
              id="pg-model"
              value={model}
              onChange={(e) => setModel(e.target.value as AllowedModel)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              {Object.values(MODEL_CATALOG).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={streamMode}
                onChange={(e) => setStreamMode(e.target.checked)}
                className="accent-blue-600"
              />
              <span>Stream response (SSE)</span>
            </label>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="pg-system" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            System instruction
          </label>
          <input
            id="pg-system"
            type="text"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="pg-prompt" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            User message
          </label>
          <textarea
            id="pg-prompt"
            rows={4}
            value={userPrompt}
            onChange={(e) => setUserPrompt(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 resize-y"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer disabled:opacity-60"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>{running ? 'Running Request...' : 'Send Request'}</span>
          </button>
        </div>
      </form>

      {/* Response & Telemetry Inspector */}
      <div className="lg:col-span-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden flex flex-col min-h-[460px]">
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4">
          <h2 className="font-display text-base font-semibold">Gateway Response</h2>
          {meta && (
            <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
              <span
                className={
                  meta.statusCode >= 200 && meta.statusCode < 300
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }
              >
                HTTP {meta.statusCode}
              </span>
              <span className="text-zinc-500 dark:text-zinc-400">{meta.latencyMs} ms</span>
            </div>
          )}
        </div>

        <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
          {errorMsg ? (
            <div className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-sm text-red-800 dark:text-red-200">
              {errorMsg}
            </div>
          ) : outputText ? (
            <div className="text-sm leading-relaxed whitespace-pre-wrap text-zinc-900 dark:text-zinc-100 font-sans">
              {outputText}
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-zinc-500 dark:text-zinc-400">
              {running
                ? 'Waiting for model response...'
                : 'Send a request to inspect live gateway output, token counts, and rate-limit headers.'}
            </div>
          )}

          {meta && (
            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
              <div>
                <div className="text-zinc-400 dark:text-zinc-500">Total Tokens</div>
                <div className="text-zinc-900 dark:text-zinc-100">{meta.totalTokens} tok</div>
              </div>
              <div>
                <div className="text-zinc-400 dark:text-zinc-500">Wallet Debit</div>
                <div className="text-zinc-900 dark:text-zinc-100">
                  {meta.costMicrodollars > 0 ? formatUsdFromMicrodollars(meta.costMicrodollars) : 'Included'}
                </div>
              </div>
              <div>
                <div className="text-zinc-400 dark:text-zinc-500">Latency</div>
                <div className="text-zinc-900 dark:text-zinc-100">{meta.latencyMs} ms</div>
              </div>
              <div>
                <div className="text-zinc-400 dark:text-zinc-500">RPM Left</div>
                <div className="text-zinc-900 dark:text-zinc-100">
                  {meta.rateRemaining && meta.rateLimit
                    ? `${meta.rateRemaining}/${meta.rateLimit}`
                    : '—'}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
