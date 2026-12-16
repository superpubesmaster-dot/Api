import { useState } from 'react';
import { Check, Copy, X, ShieldAlert } from 'lucide-react';
import {
  MODEL_CATALOG,
  type AllowedModel,
  type EnvironmentType,
  type ProjectRecord,
} from '../types';

interface CreateKeyModalProps {
  open: boolean;
  projects: ProjectRecord[];
  defaultProjectId: string;
  maxRpmPerKey: number;
  onClose: () => void;
  onCreate: (input: {
    projectId: string;
    name: string;
    environment: EnvironmentType;
    allowedModels: AllowedModel[];
    rpmLimit: number;
  }) => Promise<{ keyId: string; rawKey: string; keyPrefix: string }>;
}

export function CreateKeyModal({
  open,
  projects,
  defaultProjectId,
  maxRpmPerKey,
  onClose,
  onCreate,
}: CreateKeyModalProps) {
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState(defaultProjectId || projects[0]?.id || '');
  const [environment, setEnvironment] = useState<EnvironmentType>('production');
  const [allowedModels, setAllowedModels] = useState<AllowedModel[]>([
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
  ]);
  const [rpmLimit, setRpmLimit] = useState(Math.min(60, maxRpmPerKey));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdSecret, setCreatedSecret] = useState<{
    rawKey: string;
    keyPrefix: string;
    name: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const activeProjectId = projectId || projects[0]?.id || '';

  const toggleModel = (model: AllowedModel) => {
    setAllowedModels((prev) =>
      prev.includes(model) ? prev.filter((m) => m !== model) : [...prev, model]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!activeProjectId) {
      setError('Create a project workspace first.');
      return;
    }
    if (!name.trim()) {
      setError('Enter a descriptive name for this API key.');
      return;
    }
    if (allowedModels.length === 0) {
      setError('Select at least one allowed model.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onCreate({
        projectId: activeProjectId,
        name: name.trim(),
        environment,
        allowedModels,
        rpmLimit,
      });
      setCreatedSecret({
        rawKey: result.rawKey,
        keyPrefix: result.keyPrefix,
        name: name.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create API key.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!createdSecret) return;
    await navigator.clipboard.writeText(createdSecret.rawKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleResetAndClose = () => {
    setName('');
    setCreatedSecret(null);
    setError(null);
    setCopied(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-key-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4">
          <h2 id="create-key-title" className="font-display text-base font-semibold">
            {createdSecret ? 'Save your new API key' : 'Generate API key'}
          </h2>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {createdSecret ? (
          <div className="p-6 space-y-5">
            <div className="p-4 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <p>
                Store this secret key securely now. Keyloom only persists a SHA-256 hash and cannot
                display the full secret again after you close this dialog.
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Secret key for {createdSecret.name}
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={createdSecret.rawKey}
                  className="flex-1 px-3 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono text-xs text-zinc-900 dark:text-zinc-100 select-all"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={handleResetAndClose}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {error && (
              <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="key-name" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Key name
              </label>
              <input
                id="key-name"
                type="text"
                maxLength={64}
                placeholder="e.g. Production Web Backend"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="key-project" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Project workspace
                </label>
                <select
                  id="key-project"
                  value={activeProjectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="key-rpm" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Rate limit (1–{maxRpmPerKey} RPM)
                </label>
                <input
                  id="key-rpm"
                  type="number"
                  min={1}
                  max={maxRpmPerKey}
                  value={Math.min(rpmLimit, maxRpmPerKey)}
                  onChange={(e) => setRpmLimit(Math.min(maxRpmPerKey, Math.max(1, Number(e.target.value) || 1)))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Environment prefix
              </span>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                {(['production', 'development'] as const).map((env) => (
                  <button
                    key={env}
                    type="button"
                    onClick={() => setEnvironment(env)}
                    className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      environment === env
                        ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                    }`}
                  >
                    {env === 'production' ? 'Production (kl_live_)' : 'Development (kl_dev_)'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Allowed models
              </span>
              <div className="space-y-2">
                {Object.values(MODEL_CATALOG).map((model) => {
                  const checked = allowedModels.includes(model.id);
                  return (
                    <label
                      key={model.id}
                      className="flex items-start gap-3 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleModel(model.id)}
                        className="mt-0.5 accent-blue-600"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{model.label}</div>
                        <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                          {model.id} · {model.tier}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={handleResetAndClose}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Generating...' : 'Generate Key'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
