import { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  PauseCircle,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  MODEL_CATALOG,
  type AllowedModel,
  type ApiKeyRecord,
  type KeyStatus,
  type ProjectRecord,
} from '../types';

interface ApiKeysViewProps {
  loading: boolean;
  projects: ProjectRecord[];
  apiKeys: ApiKeyRecord[];
  selectedProjectId: string;
  onOpenCreateKey: () => void;
  onUpdatePolicy: (
    keyId: string,
    input: { name: string; allowedModels: AllowedModel[]; rpmLimit: number; status: KeyStatus }
  ) => Promise<void>;
  onDeleteKey: (keyId: string) => Promise<void>;
  onTestKey: (keyId: string) => void;
}

export function ApiKeysView({
  loading,
  projects,
  apiKeys,
  selectedProjectId,
  onOpenCreateKey,
  onUpdatePolicy,
  onDeleteKey,
  onTestKey,
}: ApiKeysViewProps) {
  const [envFilter, setEnvFilter] = useState<'all' | 'production' | 'development'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingKey, setEditingKey] = useState<ApiKeyRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editRpm, setEditRpm] = useState(60);
  const [editModels, setEditModels] = useState<AllowedModel[]>([]);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const projectNames = new Map(projects.map((p) => [p.id, p.name]));

  const filteredKeys = apiKeys.filter((k) => {
    if (selectedProjectId !== 'all' && k.projectId !== selectedProjectId) return false;
    if (envFilter !== 'all' && k.environment !== envFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        k.name.toLowerCase().includes(q) ||
        k.keyPrefix.toLowerCase().includes(q) ||
        (projectNames.get(k.projectId) || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openEditor = (k: ApiKeyRecord) => {
    setEditingKey(k);
    setEditName(k.name);
    setEditRpm(k.rpmLimit);
    setEditModels(k.allowedModels);
    setActionError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingKey) return;
    if (!editName.trim() || editModels.length === 0) {
      setActionError('Name and at least one allowed model are required.');
      return;
    }
    setBusyId(editingKey.id);
    setActionError(null);
    try {
      await onUpdatePolicy(editingKey.id, {
        name: editName.trim(),
        allowedModels: editModels,
        rpmLimit: Math.min(1000, Math.max(1, editRpm)),
        status: editingKey.status,
      });
      setEditingKey(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update API key.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePause = async (k: ApiKeyRecord) => {
    if (k.status === 'revoked') return;
    setBusyId(k.id);
    setActionError(null);
    try {
      await onUpdatePolicy(k.id, {
        name: k.name,
        allowedModels: k.allowedModels,
        rpmLimit: k.rpmLimit,
        status: k.status === 'active' ? 'paused' : 'active',
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to change key status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRevoke = async (k: ApiKeyRecord) => {
    setBusyId(k.id);
    setActionError(null);
    try {
      await onUpdatePolicy(k.id, {
        name: k.name,
        allowedModels: k.allowedModels,
        rpmLimit: k.rpmLimit,
        status: 'revoked',
      });
      setConfirmRevokeId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to revoke key.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (keyId: string) => {
    setBusyId(keyId);
    setActionError(null);
    try {
      await onDeleteKey(keyId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete key.');
    } finally {
      setBusyId(null);
    }
  };

  const renderStatus = (status: KeyStatus) => {
    if (status === 'active') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Active</span>
        </span>
      );
    }
    if (status === 'paused') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
          <PauseCircle className="w-3.5 h-3.5" />
          <span>Paused</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
        <Ban className="w-3.5 h-3.5" />
        <span>Revoked</span>
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {actionError && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200">
          {actionError}
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-200/70 dark:bg-zinc-800/80 w-fit">
          {(['all', 'production', 'development'] as const).map((env) => (
            <button
              key={env}
              type="button"
              onClick={() => setEnvFilter(env)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                envFilter === env
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
              }`}
            >
              {env === 'all' ? 'All keys' : env === 'production' ? 'Production' : 'Development'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by name or prefix..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            type="button"
            onClick={onOpenCreateKey}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Key</span>
          </button>
        </div>
      </div>

      {/* Keys Table */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-12 rounded-lg bg-zinc-100 dark:bg-zinc-800 animate-pulse" />
            ))}
          </div>
        ) : filteredKeys.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium">No API keys match your current filter</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Create a new scoped API key or adjust the project and environment filters above.
            </p>
            <button
              type="button"
              onClick={onOpenCreateKey}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
            >
              Generate API Key
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 px-6">Name &amp; Project</th>
                  <th className="py-3 px-4">Key Prefix</th>
                  <th className="py-3 px-4">Allowed Models</th>
                  <th className="py-3 px-4 text-right">Limit</th>
                  <th className="py-3 px-4 text-right">Requests</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
                {filteredKeys.map((k) => (
                  <tr key={k.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="py-3.5 px-6">
                      <div className="font-medium text-zinc-950 dark:text-zinc-100">{k.name}</div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {projectNames.get(k.projectId) || 'Workspace'} ·{' '}
                        <span className="capitalize">{k.environment}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {k.keyPrefix}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                      {k.allowedModels.join(', ')}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {k.rpmLimit} RPM
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {new Intl.NumberFormat('en-US').format(k.requestCount)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">{renderStatus(k.status)}</td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {k.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => onTestKey(k.id)}
                            title="Test in Playground"
                            className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            <Terminal className="w-4 h-4" />
                          </button>
                        )}
                        {k.status !== 'revoked' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditor(k)}
                              title="Configure scope and RPM"
                              disabled={busyId === k.id}
                              className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <SlidersHorizontal className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePause(k)}
                              title={k.status === 'active' ? 'Pause key' : 'Resume key'}
                              disabled={busyId === k.id}
                              className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              {k.status === 'active' ? (
                                <PauseCircle className="w-4 h-4" />
                              ) : (
                                <Play className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(k.id)}
                              title="Permanently revoke key"
                              disabled={busyId === k.id}
                              className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(k.id)}
                          title="Delete key record"
                          disabled={busyId === k.id}
                          className="p-1.5 rounded-md text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Policy Edit Modal */}
      {editingKey && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4 shadow-lg"
          >
            <h3 className="font-display text-base font-semibold">Edit key policy</h3>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Key name
              </label>
              <input
                type="text"
                maxLength={64}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Rate limit (RPM)
              </label>
              <input
                type="number"
                min={1}
                max={1000}
                value={editRpm}
                onChange={(e) => setEditRpm(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Allowed models
              </span>
              {Object.values(MODEL_CATALOG).map((m) => (
                <label key={m.id} className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editModels.includes(m.id)}
                    onChange={() =>
                      setEditModels((prev) =>
                        prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                      )
                    }
                    className="accent-blue-600"
                  />
                  <span className="font-mono text-xs">{m.id}</span>
                </label>
              ))}
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingKey(null)}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === editingKey.id}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Revoke Confirmation Modal */}
      {confirmRevokeId && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4 shadow-lg">
            <h3 className="font-display text-base font-semibold">Permanently revoke key?</h3>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Revoking an API key immediately blocks all requests using it and cannot be undone. If
              you only want a temporary cutoff, pause the key instead.
            </p>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRevokeId(null)}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = apiKeys.find((x) => x.id === confirmRevokeId);
                  if (target) void handleConfirmRevoke(target);
                }}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
              >
                Revoke Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
