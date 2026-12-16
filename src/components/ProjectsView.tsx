import { useState } from 'react';
import { FolderPlus, Pencil, Trash2 } from 'lucide-react';
import type { ApiKeyRecord, EnvironmentType, ProjectRecord } from '../types';

interface ProjectsViewProps {
  projects: ProjectRecord[];
  apiKeys: ApiKeyRecord[];
  onCreateProject: (input: {
    name: string;
    description: string;
    environment: EnvironmentType;
  }) => Promise<string>;
  onUpdateProject: (
    projectId: string,
    input: { name: string; description: string; environment: EnvironmentType }
  ) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onSelectProjectKeys: (projectId: string) => void;
}

export function ProjectsView({
  projects,
  apiKeys,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onSelectProjectKeys,
}: ProjectsViewProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [environment, setEnvironment] = useState<EnvironmentType>('production');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Project name is required.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        await onUpdateProject(editingId, { name, description, environment });
        setEditingId(null);
      } else {
        await onCreateProject({ name, description, environment });
      }
      setName('');
      setDescription('');
      setEnvironment('production');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save project.');
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (p: ProjectRecord) => {
    setEditingId(p.id);
    setName(p.name);
    setDescription(p.description);
    setEnvironment(p.environment);
    setError(null);
  };

  const handleDelete = async (projectId: string) => {
    const attached = apiKeys.filter((k) => k.projectId === projectId).length;
    if (attached > 0) {
      setError('Delete or move all API keys inside this project before removing the workspace.');
      return;
    }
    setError(null);
    try {
      await onDeleteProject(projectId);
      if (editingId === projectId) {
        setEditingId(null);
        setName('');
        setDescription('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete project.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
        <div className="flex items-center gap-2">
          <FolderPlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="font-display text-base font-semibold">
            {editingId ? 'Edit Project Workspace' : 'Create Project Workspace'}
          </h2>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="proj-name" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Application name
            </label>
            <input
              id="proj-name"
              type="text"
              maxLength={64}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Support Triage Service"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="proj-desc" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Description
            </label>
            <textarea
              id="proj-desc"
              rows={3}
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe which service or team consumes keys from this workspace."
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Default environment
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
              {(['production', 'development'] as const).map((env) => (
                <button
                  key={env}
                  type="button"
                  onClick={() => setEnvironment(env)}
                  className={`py-1.5 px-3 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                    environment === env
                      ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {env}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setName('');
                  setDescription('');
                }}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingId ? 'Save Project' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>

      <div className="lg:col-span-7 space-y-4">
        {projects.map((p) => {
          const projectKeys = apiKeys.filter((k) => k.projectId === p.id);
          const totalReqs = projectKeys.reduce((acc, k) => acc + k.requestCount, 0);
          return (
            <div
              key={p.id}
              className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <h3 className="font-display text-base font-semibold truncate">{p.name}</h3>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
                    <span className="capitalize">{p.environment}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{p.id}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(p)}
                    aria-label={`Edit ${p.name}`}
                    className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(p.id)}
                    aria-label={`Delete ${p.name}`}
                    className="p-1.5 rounded-md text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {p.description && (
                <p className="text-sm text-zinc-600 dark:text-zinc-400">{p.description}</p>
              )}

              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-4 font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                  <span>{projectKeys.length} keys</span>
                  <span>{new Intl.NumberFormat('en-US').format(totalReqs)} requests</span>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectProjectKeys(p.id)}
                  className="font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  View project keys
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
