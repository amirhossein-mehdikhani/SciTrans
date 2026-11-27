import React, { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { TARGET_LANGUAGES } from '../core/languages';
import type {
  ApiKeyEntry,
  ApiKeyStatusSummary,
  AppSettings,
  TargetLanguageCode,
  ThemeMode,
} from '../types';

interface SettingsModalProps {
  isOpen: boolean;
  settings: AppSettings;
  getKeyStatusSummary: (entry: ApiKeyEntry) => ApiKeyStatusSummary;
  onClose: () => void;
  onSave: (updated: AppSettings) => void;
  onResetQuotas: () => void;
}

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

function formatStatusLabel(summary: ApiKeyStatusSummary): {
  text: string;
  color: string;
  bg: string;
} {
  switch (summary.status) {
    case 'inactive':
      return {
        text: 'Inactive',
        color: 'var(--text-muted)',
        bg: 'var(--bg-surface)',
      };
    case 'exhausted':
      return {
        text: 'Daily Quota Exhausted',
        color: '#e11d48',
        bg: 'rgba(225, 29, 72, 0.12)',
      };
    case 'cooldown': {
      const secs = Math.max(1, Math.ceil(summary.cooldownRemainingMs / 1000));
      return {
        text: `Cooldown (${secs}s)`,
        color: '#d97706',
        bg: 'rgba(217, 119, 6, 0.12)',
      };
    }
    case 'ready':
    default:
      return {
        text: 'Ready',
        color: '#059669',
        bg: 'rgba(5, 150, 105, 0.12)',
      };
  }
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  getKeyStatusSummary,
  onClose,
  onSave,
  onResetQuotas,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [newLabel, setNewLabel] = useState('');
  const [newKey, setNewKey] = useState('');
  const [showNewKey, setShowNewKey] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setDraft(settings);
      setNewLabel('');
      setNewKey('');
      setShowNewKey(false);
    }
  }, [isOpen, settings]);

  // Refresh live cooldown badges every second while Settings is open
  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAddKey = () => {
    const trimmedKey = newKey.trim();
    if (!trimmedKey) return;
    const nextIndex = draft.apiKeys.length + 1;
    const entry: ApiKeyEntry = {
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `key-${Date.now()}-${nextIndex}`,
      label: newLabel.trim() || `Project ${nextIndex}`,
      key: trimmedKey,
      active: true,
    };
    setDraft((prev) => ({ ...prev, apiKeys: [...prev.apiKeys, entry] }));
    setNewLabel('');
    setNewKey('');
  };

  const handleToggleKey = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      apiKeys: prev.apiKeys.map((k) => (k.id === id ? { ...k, active: !k.active } : k)),
    }));
  };

  const handleDeleteKey = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      apiKeys: prev.apiKeys.filter((k) => k.id !== id),
    }));
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    // If user typed a key into the input box and clicked Save without clicking "Add Key", include it too.
    let finalKeys = draft.apiKeys;
    const pendingKey = newKey.trim();
    if (pendingKey) {
      const nextIndex = finalKeys.length + 1;
      finalKeys = [
        ...finalKeys,
        {
          id:
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `key-${Date.now()}-${nextIndex}`,
          label: newLabel.trim() || `Project ${nextIndex}`,
          key: pendingKey,
          active: true,
        },
      ];
    }
    onSave({ ...draft, apiKeys: finalKeys });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b shrink-0"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <h2 className="text-sm font-semibold">Reader & Translation Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleApply} className="p-5 space-y-5 text-xs overflow-y-auto custom-scrollbar">
          {/* Multiple API Keys Pool Manager */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 font-medium">
                <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span>Google AI Studio API Key Pool</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  onResetQuotas();
                  setTick((t) => t + 1);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/5"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Quotas</span>
              </button>
            </div>

            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Add multiple keys across projects/accounts. The engine tries the highest-quality model
              across all active keys before falling back down the cascade.
            </p>

            {/* Add New Key Row */}
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Label (e.g. Project 1)"
                className="sm:w-36 rounded-lg border px-2.5 py-2 text-xs focus:outline-none focus:ring-1"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="relative flex-1">
                <input
                  type={showNewKey ? 'text' : 'password'}
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="AIzaSy..."
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddKey();
                    }
                  }}
                  className="w-full rounded-lg border px-3 py-2 pr-8 font-mono text-xs focus:outline-none focus:ring-1"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowNewKey((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
                  style={{ color: 'var(--text-muted)' }}
                  title={showNewKey ? 'Hide key' : 'Show key'}
                >
                  {showNewKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="button"
                onClick={handleAddKey}
                disabled={!newKey.trim()}
                className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg font-medium text-white shrink-0 disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Key</span>
              </button>
            </div>

            {/* Key List */}
            {draft.apiKeys.length === 0 ? (
              <div
                className="rounded-lg border border-dashed px-3 py-4 text-center text-[11px]"
                style={{
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-muted)',
                }}
              >
                No API keys added yet. Add at least one Google AI Studio API key above.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto custom-scrollbar pr-0.5">
                {draft.apiKeys.map((entry) => {
                  const summary = getKeyStatusSummary(entry);
                  const badge = formatStatusLabel(summary);
                  return (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-color)',
                        opacity: entry.active ? 1 : 0.65,
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={entry.active}
                          onChange={() => handleToggleKey(entry.id)}
                          aria-label={`Toggle ${entry.label}`}
                          className="w-3.5 h-3.5 accent-sky-600 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-medium truncate">{entry.label}</div>
                          <div
                            className="font-mono text-[10px] truncate"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {maskApiKey(entry.key)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className="px-2 py-0.5 rounded-full text-[10px] font-medium"
                          style={{
                            color: badge.color,
                            backgroundColor: badge.bg,
                          }}
                        >
                          {badge.text}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteKey(entry.id)}
                          title="Delete key"
                          className="p-1 rounded hover:bg-rose-500/10 text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Target Language Selector */}
          <div className="space-y-1.5">
            <label className="block font-medium">Target Translation Language</label>
            <select
              value={draft.targetLanguage}
              onChange={(e) =>
                setDraft({ ...draft, targetLanguage: e.target.value as TargetLanguageCode })
              }
              className="w-full rounded-lg border px-3 py-2 text-xs focus:outline-none focus:ring-1"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              {TARGET_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label} — {lang.dir.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          {/* Theme Switcher */}
          <div className="space-y-2">
            <label className="block font-medium">Reading Theme</label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'light', label: 'Light', bg: '#ffffff', text: '#0f172a' },
                  { id: 'sepia', label: 'Sepia / Paper', bg: '#f7f0e2', text: '#2d2318' },
                  { id: 'dark', label: 'Dark', bg: '#131620', text: '#e2e8f0' },
                ] as Array<{ id: ThemeMode; label: string; bg: string; text: string }>
              ).map((item) => {
                const selected = draft.theme === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDraft({ ...draft, theme: item.id })}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border font-medium transition-all"
                    style={{
                      backgroundColor: item.bg,
                      color: item.text,
                      borderColor: selected ? 'var(--accent)' : 'var(--border-color)',
                      boxShadow: selected ? '0 0 0 1px var(--accent)' : 'none',
                    }}
                  >
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Font Size Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-medium">Reader Font Size</label>
              <span className="font-mono text-[11px]" style={{ color: 'var(--accent)' }}>
                {draft.fontSizePx} px
              </span>
            </div>
            <input
              type="range"
              min={14}
              max={24}
              step={1}
              value={draft.fontSizePx}
              onChange={(e) => setDraft({ ...draft, fontSizePx: Number(e.target.value) })}
              className="w-full accent-sky-600"
            />
            <div
              className="p-2.5 rounded-lg border"
              style={{
                fontSize: `${draft.fontSizePx}px`,
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-color)',
                lineHeight: 1.65,
              }}
            >
              Sample academic reader typography preview (E = mc^2).
            </div>
          </div>

          <div
            className="flex justify-end gap-2 pt-3 border-t"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-md border font-medium"
              style={{ borderColor: 'var(--border-color)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-md font-medium text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
