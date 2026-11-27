import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, RotateCcw, X } from 'lucide-react';
import type { AppSettings, ModelRuntimeState, ThemeMode } from '../types';

interface SettingsModalProps {
  isOpen: boolean;
  settings: AppSettings;
  modelStates: ModelRuntimeState[];
  onClose: () => void;
  onSave: (updated: AppSettings) => void;
  onResetQuotas: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  modelStates,
  onClose,
  onSave,
  onResetQuotas,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [showKey, setShowKey] = useState(false);

  if (!isOpen) return null;

  const exhaustedCount = modelStates.filter((m) => m.exhaustedUntil !== null).length;

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div
        className="w-full max-w-lg rounded-xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b"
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

        <form onSubmit={handleApply} className="p-5 space-y-5 text-xs">
          {/* Google AI Studio API Key */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 font-medium">
              <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>Google AI Studio API Key</span>
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                placeholder="AIzaSy..."
                className="w-full rounded-lg border px-3 py-2 pr-9 font-mono text-xs focus:outline-none focus:ring-1"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1"
                style={{ color: 'var(--text-muted)' }}
                title={showKey ? 'Hide API key' : 'Show API key'}
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Stored locally on your device. Used directly with the Google Gen AI cascade.
            </p>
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

          {/* Persian Font Size Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-medium">Persian Font Size</label>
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
              dir="rtl"
              className="persian-reader p-2.5 rounded-lg border text-right"
              style={{
                fontSize: `${draft.fontSizePx}px`,
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-color)',
                lineHeight: 1.75,
              }}
            >
              نمونه متن علمی فارسی با فرمول $E = mc^2$
            </div>
          </div>

          {/* Auto-Translate Behavior */}
          <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
            <div>
              <div className="font-medium">Auto-Translate Sliding Window (N & N+1)</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Automatically translate uncached pages when navigating and pre-fetch N+1.
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.autoTranslate}
              onChange={(e) => setDraft({ ...draft, autoTranslate: e.target.checked })}
              className="w-4 h-4 accent-sky-600"
            />
          </label>

          {/* Model Cascade Quota Status */}
          <div
            className="flex items-center justify-between rounded-lg border px-3 py-2.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-color)',
            }}
          >
            <div>
              <div className="font-medium">Model Cascade Quota</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {exhaustedCount === 0
                  ? `All ${modelStates.length} models ready`
                  : `${exhaustedCount} of ${modelStates.length} models marked exhausted until PT midnight`}
              </div>
            </div>
            <button
              type="button"
              onClick={onResetQuotas}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/5"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-color)' }}>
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
