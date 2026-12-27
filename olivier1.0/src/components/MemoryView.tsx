import React, { useState } from 'react';
import { Plus, Trash2, Pencil, Check, X, Shield, Search, Brain } from 'lucide-react';
import {
  SECRET_PATTERN,
  type MemoryCategory,
  type MemoryItem,
} from '../types/olivier';

interface MemoryViewProps {
  signedIn: boolean;
  memories: MemoryItem[];
  onSignIn: () => void;
  onAdd: (category: MemoryCategory, label: string, content: string) => Promise<void>;
  onUpdate: (id: string, category: MemoryCategory, label: string, content: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
}

const CATEGORIES: MemoryCategory[] = ['preference', 'context', 'command', 'device', 'profile'];

export function MemoryView({
  signedIn,
  memories,
  onSignIn,
  onAdd,
  onUpdate,
  onDelete,
  onClearAll,
}: MemoryViewProps) {
  const [filter, setFilter] = useState<'all' | MemoryCategory>('all');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [label, setLabel] = useState('');
  const [content, setContent] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editCat, setEditCat] = useState<MemoryCategory>('preference');
  const [confirmClear, setConfirmClear] = useState(false);

  if (!signedIn) {
    return (
      <div className="hud-enter max-w-2xl mx-auto py-12">
        <div className="ux-glass p-8 sm:p-10 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl lg-tile-mint flex items-center justify-center">
            <Shield className="w-7 h-7 text-[#2E8C68]" />
          </div>
          <div className="space-y-1.5">
            <p className="font-mono text-[10px] font-semibold tracking-[0.24em] text-[#768295] uppercase">
              Encrypted Cloud Store
            </p>
            <h2 className="text-2xl font-bold text-[#1E2430]">Personal Memory</h2>
          </div>
          <p className="text-sm text-[#546072] leading-relaxed max-w-md mx-auto">
            Sign in with Google so OLIVIER can securely store your preferences, routines, and authorized device names with full edit and delete controls.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="lg-coral-pill inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const l = label.trim();
    const c = content.trim();
    if (!l || !c) {
      setError('Provide both a short label and memory detail.');
      return;
    }
    if (SECRET_PATTERN.test(l) || SECRET_PATTERN.test(c)) {
      setError('For your safety, passwords, API keys, and tokens cannot be saved to memory.');
      return;
    }
    try {
      await onAdd(category, l.slice(0, 80), c.slice(0, 600));
      setLabel('');
      setContent('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save memory.');
    }
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    setError(null);
    if (SECRET_PATTERN.test(editLabel) || SECRET_PATTERN.test(editContent)) {
      setError('Passwords, API keys, and secrets cannot be saved to memory.');
      return;
    }
    try {
      await onUpdate(editingId, editCat, editLabel.trim().slice(0, 80), editContent.trim().slice(0, 600));
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update memory.');
    }
  };

  const filtered = memories.filter((m) => {
    const matchCat = filter === 'all' || m.category === filter;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q || m.label.toLowerCase().includes(q) || m.content.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  return (
    <div className="hud-enter max-w-[1140px] mx-auto space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-3 border-b border-white/70">
        <div>
          <p className="font-mono text-[10px] font-semibold tracking-[0.22em] text-[#8B6DF0] uppercase">
            Context Matrix
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold text-[#1E2430] mt-1">
            Memory Bank
          </h2>
          <p className="text-sm text-[#546072] mt-1">
            Control what OLIVIER remembers about your preferences, context, and devices. Secrets and passwords are automatically blocked.
          </p>
        </div>
        {memories.length > 0 && (
          <div>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="px-4 py-2 rounded-full bg-rose-100/90 border border-rose-300 text-rose-700 hover:bg-rose-200/80 text-xs font-semibold cursor-pointer transition-colors"
              >
                Clear All Memory
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onClearAll();
                    setConfirmClear(false);
                  }}
                  className="px-4 py-2 rounded-full bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-4 py-2 rounded-full ux-glass-btn text-[#546072] text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 rounded-2xl border border-amber-300 bg-amber-50/90 text-amber-800 text-sm font-medium">
          {error}
        </div>
      )}

      {/* Add Memory Form */}
      <form onSubmit={handleAdd} className="ux-panel ux-corners p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Brain className="w-4 h-4 text-[#8B6DF0]" />
          <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#1E2430] uppercase">
            Add Memory Entry
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MemoryCategory)}
            className="sm:col-span-3 px-3.5 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430] focus:outline-none focus:border-[#F28475]"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (e.g. Time zone, Coding style)"
            maxLength={80}
            className="sm:col-span-4 px-3.5 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430] placeholder:text-[#768295]/75 focus:outline-none focus:border-[#F28475]"
          />
          <input
            type="text"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Detail OLIVIER should remember"
            maxLength={600}
            className="sm:col-span-5 px-3.5 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430] placeholder:text-[#768295]/75 focus:outline-none focus:border-[#F28475]"
          />
        </div>
        <button
          type="submit"
          className="lg-coral-pill inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold tracking-[0.06em] uppercase cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Save Memory
        </button>
      </form>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-full bg-white/55 border border-white/80 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap tabular-nums transition-all ${
              filter === 'all'
                ? 'lg-coral-pill text-white'
                : 'text-[#546072] hover:text-[#1E2430]'
            }`}
          >
            All ({memories.length})
          </button>
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setFilter(c)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold capitalize cursor-pointer whitespace-nowrap transition-all ${
                filter === c
                  ? 'lg-coral-pill text-white'
                  : 'text-[#546072] hover:text-[#1E2430]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-[#768295] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search memories..."
            className="w-full pl-9 pr-3.5 py-2 rounded-full bg-white/75 border border-white/90 text-xs text-[#1E2430] placeholder:text-[#768295]/75 focus:outline-none focus:border-[#F28475]"
          />
        </div>
      </div>

      {/* Memory List */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="ux-panel ux-corners p-8 text-center text-sm text-[#546072]">
            No matching memories stored yet.
          </div>
        ) : (
          filtered.map((m) => (
            <div key={m.id} className="ux-panel ux-corners hud-panel-hover p-4 sm:p-5">
              {editingId === m.id ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <select
                      value={editCat}
                      onChange={(e) => setEditCat(e.target.value as MemoryCategory)}
                      className="sm:col-span-3 px-3.5 py-2 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430]"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      className="sm:col-span-9 px-3.5 py-2 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430]"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430]"
                  />
                  <div className="flex items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full ux-glass-btn text-xs font-medium text-[#546072] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEdit}
                      className="lg-coral-pill inline-flex items-center gap-1 px-4 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <p className="text-[10px] font-mono font-semibold tracking-[0.16em] text-[#7B5CE6] uppercase">
                      {m.category}
                    </p>
                    <h4 className="text-base font-bold text-[#1E2430]">{m.label}</h4>
                    <p className="text-sm text-[#546072] leading-relaxed">{m.content}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(m.id);
                        setEditCat(m.category);
                        setEditLabel(m.label);
                        setEditContent(m.content);
                      }}
                      aria-label={`Edit ${m.label}`}
                      className="p-2 rounded-full text-[#546072] hover:text-[#7B5CE6] hover:bg-white/60 cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDelete(m.id)}
                      aria-label={`Delete ${m.label}`}
                      className="p-2 rounded-full text-[#546072] hover:text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
