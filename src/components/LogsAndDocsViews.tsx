import { useState } from 'react';
import { Check, Copy, Search } from 'lucide-react';
import {
  formatUsdFromMicrodollars,
  type ApiKeyRecord,
  type ProjectRecord,
  type UsageLogRecord,
} from '../types';

export function RequestLogsView({
  usageLogs,
  projects,
}: {
  usageLogs: UsageLogRecord[];
  projects: ProjectRecord[];
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | '2xx' | 'error'>('all');
  const projectMap = new Map(projects.map((p) => [p.id, p.name]));

  const filtered = usageLogs.filter((log) => {
    if (statusFilter === '2xx' && (log.statusCode < 200 || log.statusCode >= 300)) return false;
    if (statusFilter === 'error' && log.statusCode < 400) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return (
        log.keyPrefix.toLowerCase().includes(q) ||
        log.model.toLowerCase().includes(q) ||
        (projectMap.get(log.projectId) || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-200/70 dark:bg-zinc-800/80 w-fit">
          {(['all', '2xx', 'error'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === tab
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
              }`}
            >
              {tab === 'all' ? 'All requests' : tab === '2xx' ? 'Succeeded (2xx)' : 'Errors (4xx/5xx)'}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by key or model..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No gateway log entries match your filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 px-6">Timestamp</th>
                  <th className="py-3 px-4">Project</th>
                  <th className="py-3 px-4">Key Prefix</th>
                  <th className="py-3 px-4">Model</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Prompt / Output</th>
                  <th className="py-3 px-4 text-right">Cost</th>
                  <th className="py-3 px-6 text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="py-3 px-6 text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                      {log.createdAt?.seconds
                        ? new Date(log.createdAt.seconds * 1000).toLocaleString()
                        : 'Just now'}
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {projectMap.get(log.projectId) || 'Workspace'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">{log.keyPrefix}</td>
                    <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">{log.model}</td>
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
                      {log.promptTokens} / {log.completionTokens}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {(log.costMicrodollars ?? 0) > 0
                        ? formatUsdFromMicrodollars(log.costMicrodollars)
                        : 'Incl.'}
                    </td>
                    <td className="py-3 px-6 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {log.latencyMs} ms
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

export function SdkDocsView({ apiKeys }: { apiKeys: ApiKeyRecord[] }) {
  const [lang, setLang] = useState<'typescript' | 'python' | 'curl'>('typescript');
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-app.run.app';
  const samplePrefix = apiKeys.find((k) => k.status === 'active')?.keyPrefix || 'kl_live_your_secret_key';

  const snippets = {
    typescript: `// Install nothing extra — standard fetch works in Node 18+, Deno, Bun, and Edge runtimes
const response = await fetch("${origin}/api/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": \`Bearer \${process.env.KEYLOOM_API_KEY}\`, // e.g. ${samplePrefix}
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model: "gemini-4-hydrogen",
    systemInstruction: "Respond concisely with valid JSON.",
    messages: [
      { role: "user", content: "List 3 onboarding checklist items for new API users." }
    ],
  }),
});

if (!response.ok) {
  const err = await response.json();
  throw new Error(err.error?.message || "Gateway request failed");
}

const data = await response.json();
console.log(data.choices[0].message.content);
console.log("Tokens used:", data.usage.totalTokens);`,
    python: `import os
import requests

response = requests.post(
    "${origin}/api/v1/chat/completions",
    headers={
        "Authorization": f"Bearer {os.environ['KEYLOOM_API_KEY']}", # e.g. ${samplePrefix}
        "Content-Type": "application/json",
    },
    json={
        "model": "gemini-3.1-flash-lite",
        "messages": [
            {"role": "user", "content": "Classify customer feedback sentiment."}
        ],
    },
    timeout=30,
)
response.raise_for_status()
payload = response.json()
print(payload["choices"][0]["message"]["content"])`,
    curl: `curl -X POST "${origin}/api/v1/chat/completions" \\
  -H "Authorization: Bearer ${samplePrefix}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gemini-4-hydrogen",
    "stream": false,
    "messages": [
      { "role": "user", "content": "Explain how SHA-256 key hashing protects credentials." }
    ]
  }'`,
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(snippets[lang]);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold">Endpoint Reference</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Authenticate requests from your backend application using either the{' '}
            <code className="font-mono text-xs">Authorization: Bearer &lt;key&gt;</code> or{' '}
            <code className="font-mono text-xs">x-api-key</code> header.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 text-xs">
          <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 space-y-1">
            <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
              POST {origin}/api/v1/chat/completions
            </div>
            <div className="text-zinc-500 dark:text-zinc-400">
              OpenAI-compatible messages array with optional SSE streaming (`stream: true`).
            </div>
          </div>
          <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 space-y-1">
            <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
              POST {origin}/api/v1/generate
            </div>
            <div className="text-zinc-500 dark:text-zinc-400">
              Simplified single-prompt payload accepting `prompt`, `model`, and `systemInstruction`.
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100 overflow-hidden">
        <div className="px-5 py-3 border-b border-zinc-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-900">
            {(['typescript', 'python', 'curl'] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setLang(item)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lang === item ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {item === 'typescript' ? 'TypeScript / Node.js' : item === 'python' ? 'Python' : 'cURL'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-700 text-zinc-300 hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy snippet'}</span>
          </button>
        </div>

        <pre className="p-6 text-xs sm:text-sm font-mono overflow-x-auto leading-relaxed text-zinc-200">
          <code>{snippets[lang]}</code>
        </pre>
      </div>
    </div>
  );
}
