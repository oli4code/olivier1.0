import React, { useState } from 'react';
import {
  Volume2,
  LogIn,
  LogOut,
  Check,
  Shield,
  Sliders,
  AudioWaveform,
  Sun,
  Moon,
  Palette,
} from 'lucide-react';
import {
  VOICE_OPTIONS,
  type ColorMode,
  type ThinkingDepth,
  type UserPreferences,
  type UxThemeId,
  type VoiceName,
} from '../types/olivier';

interface SettingsViewProps {
  signedIn: boolean;
  userEmail?: string | null;
  prefs: UserPreferences;
  deviceCount: number;
  colorMode?: ColorMode;
  theme?: UxThemeId;
  onToggleColorMode?: () => void;
  onSelectTheme?: (theme: UxThemeId) => void;
  onUpdatePrefs: (next: Partial<UserPreferences>) => Promise<void>;
  onPreviewVoice: (voice: VoiceName) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onGoToBridge: () => void;
}

const LANGUAGES = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'fr-FR', label: 'French' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'de-DE', label: 'German' },
  { code: 'pt-BR', label: 'Portuguese' },
  { code: 'ja-JP', label: 'Japanese' },
  { code: 'ar-SA', label: 'Arabic' },
  { code: 'hi-IN', label: 'Hindi' },
];

export function SettingsView({
  signedIn,
  userEmail,
  prefs,
  deviceCount,
  colorMode = 'dark',
  theme = 'violet',
  onToggleColorMode,
  onSelectTheme,
  onUpdatePrefs,
  onPreviewVoice,
  onSignIn,
  onSignOut,
  onGoToBridge,
}: SettingsViewProps) {
  const [savedNotice, setSavedNotice] = useState(false);

  const applyUpdate = async (patch: Partial<UserPreferences>) => {
    await onUpdatePrefs(patch);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1600);
  };

  return (
    <div className="hud-enter max-w-[1000px] mx-auto space-y-6 pb-8">
      <div className="flex items-end justify-between gap-4 pb-3 border-b border-white/70">
        <div>
          <p className="font-mono text-[10px] font-semibold tracking-[0.22em] text-[#8B6DF0] uppercase">
            System Configuration
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold text-[#1E2430] mt-1">Settings</h2>
          <p className="text-sm text-[#546072] mt-1">
            Configure OLIVIER’s voice, speech pace, personality nuances, language, privacy, and security.
          </p>
        </div>
        {savedNotice && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#48B88C]/15 text-xs text-[#2E8C68] font-mono font-semibold uppercase">
            <Check className="w-3.5 h-3.5" />
            Saved
          </span>
        )}
      </div>

      {/* Appearance: Cyberpunk Dark / Light Glass + Accent Theme */}
      {(onToggleColorMode || onSelectTheme) && (
        <section className="ux-panel ux-corners p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#8B6DF0]" />
            <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#1E2430] uppercase">
              Appearance &amp; Theme
            </h3>
          </div>

          {onToggleColorMode && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  if (colorMode !== 'dark') onToggleColorMode();
                }}
                className={`flex items-center gap-3.5 p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  colorMode === 'dark'
                    ? 'lg-tile-lavender text-[#1E2430]'
                    : 'bg-white/45 border-white/75 text-[#546072] hover:bg-white/70'
                }`}
              >
                <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#B44CFF] to-[#00E5FF] flex items-center justify-center shrink-0">
                  <Moon className="w-5 h-5 text-white" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[#1E2430]">Cyberpunk Dark</p>
                  <p className="text-[11px] text-[#546072]">Obsidian void, neon grid &amp; cyan/violet glow</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (colorMode !== 'light') onToggleColorMode();
                }}
                className={`flex items-center gap-3.5 p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  colorMode === 'light'
                    ? 'lg-tile-coral text-[#1E2430]'
                    : 'bg-white/45 border-white/75 text-[#546072] hover:bg-white/70'
                }`}
              >
                <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FF9F91] to-[#F28475] flex items-center justify-center shrink-0">
                  <Sun className="w-5 h-5 text-white" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[#1E2430]">Liquid Glass Light</p>
                  <p className="text-[11px] text-[#546072]">Sunlit frosted crystal &amp; soft pastel tiles</p>
                </div>
              </button>
            </div>
          )}

          {onSelectTheme && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#546072]">Accent Spectrum</p>
              <div className="flex flex-wrap gap-2.5">
                {(
                  [
                    {
                      id: 'violet',
                      label: colorMode === 'dark' ? 'Cyber Violet' : 'Coral & Lavender',
                      swatch: colorMode === 'dark' ? 'from-[#B44CFF] to-[#00E5FF]' : 'from-[#FFA394] to-[#8B6DF0]',
                    },
                    {
                      id: 'cyan',
                      label: colorMode === 'dark' ? 'Neon Cyan' : 'Ocean Glass',
                      swatch: colorMode === 'dark' ? 'from-[#00E5FF] to-[#3B82F6]' : 'from-[#4F8CF6] to-[#35B6E8]',
                    },
                    {
                      id: 'magenta',
                      label: colorMode === 'dark' ? 'Hot Magenta' : 'Rose Prism',
                      swatch: colorMode === 'dark' ? 'from-[#FF2E93] to-[#B44CFF]' : 'from-[#D96BC5] to-[#9B72F2]',
                    },
                  ] as const
                ).map((item) => {
                  const active = theme === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectTheme(item.id)}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                        active
                          ? 'lg-coral-pill text-white'
                          : 'ux-glass-btn text-[#1E2430]'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full bg-gradient-to-br ${item.swatch} border border-white/60`} />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Account & Security */}
      <section className="ux-panel ux-corners p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#1E2430] uppercase">
            Owner Account
          </h3>
          <p className="text-sm text-[#546072]">
            {signedIn
              ? `${prefs.displayName}${userEmail ? ` · ${userEmail}` : ''}`
              : 'Not signed in. Sign in with Google to sync preferences, memory, and Device Bridge.'}
          </p>
        </div>
        {signedIn ? (
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full ux-glass-btn text-[#1E2430] text-xs font-semibold tracking-[0.04em] uppercase cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="lg-coral-pill inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold tracking-[0.04em] uppercase cursor-pointer shrink-0"
          >
            <LogIn className="w-4 h-4" />
            Sign in with Google
          </button>
        )}
      </section>

      {/* Voice Selection */}
      <section className="ux-panel ux-corners p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <AudioWaveform className="w-4 h-4 text-[#8B6DF0]" />
          <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#1E2430] uppercase">
            Voice & Speech
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {VOICE_OPTIONS.map((v) => {
            const active = prefs.voiceName === v.id;
            return (
              <div
                key={v.id}
                className={`flex items-center justify-between gap-2 p-3.5 rounded-2xl border transition-all ${
                  active
                    ? 'lg-tile-lavender text-[#1E2430]'
                    : 'bg-white/45 border-white/75 text-[#546072] hover:bg-white/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void applyUpdate({ voiceName: v.id })}
                  className="text-left flex-1 cursor-pointer"
                >
                  <p className="text-sm font-semibold text-[#1E2430]">{v.label}</p>
                  <p className="text-[11px] text-[#546072]">{v.tone}</p>
                </button>
                <button
                  type="button"
                  onClick={() => onPreviewVoice(v.id)}
                  aria-label={`Preview ${v.label}`}
                  className="p-2 rounded-full text-[#546072] hover:text-[#7B5CE6] hover:bg-white/60 cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2">
          <label className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#546072]">
              <span>Speech Speed</span>
              <span className="font-mono font-semibold text-[#7B5CE6] tabular-nums">
                {prefs.speechSpeed.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              min={0.75}
              max={1.35}
              step={0.05}
              value={prefs.speechSpeed}
              onChange={(e) => void applyUpdate({ speechSpeed: Number(e.target.value) })}
              className="w-full accent-[#F28475]"
            />
          </label>

          <label className="space-y-2">
            <span className="text-xs font-medium text-[#546072]">Language</span>
            <select
              value={prefs.language}
              onChange={(e) => void applyUpdate({ language: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430] focus:outline-none focus:border-[#F28475]"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="flex items-center gap-3 text-sm font-medium text-[#1E2430] cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={prefs.autoSpeak}
            onChange={(e) => void applyUpdate({ autoSpeak: e.target.checked })}
            className="accent-[#F28475]"
          />
          Automatically speak typed chat responses aloud
        </label>
      </section>

      {/* Personality & Reasoning */}
      <section className="ux-panel ux-corners p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#3B7CE0]" />
          <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#1E2430] uppercase">
            Personality & Reasoning
          </h3>
        </div>
        <label className="block space-y-2">
          <span className="text-xs font-medium text-[#546072]">Reasoning Depth</span>
          <select
            value={prefs.thinkingDepth}
            onChange={(e) =>
              void applyUpdate({ thinkingDepth: e.target.value as ThinkingDepth })
            }
            className="w-full sm:w-64 px-3.5 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430] focus:outline-none focus:border-[#F28475]"
          >
            <option value="minimal">Minimal (Fastest)</option>
            <option value="low">Low (Balanced speed)</option>
            <option value="medium">Medium (Deeper analysis)</option>
            <option value="high">High (Maximum depth)</option>
          </select>
        </label>

        <label className="block space-y-2">
          <span className="text-xs font-medium text-[#546072]">
            Custom Style Notes (layered onto OLIVIER’s core UNITRIX persona)
          </span>
          <textarea
            rows={3}
            maxLength={600}
            value={prefs.personalityNotes}
            onChange={(e) => void applyUpdate({ personalityNotes: e.target.value })}
            placeholder="e.g. Prefer concise executive bullet points and British spelling."
            className="w-full px-3.5 py-2.5 rounded-2xl bg-white/75 border border-white/90 text-sm text-[#1E2430] placeholder:text-[#768295]/75 focus:outline-none focus:border-[#F28475]"
          />
        </label>
      </section>

      {/* Privacy & Security */}
      <section className="ux-panel ux-corners p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Shield className="w-4 h-4 text-[#2E8C68]" />
          <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-[#1E2430] uppercase">
            Privacy & Security
          </h3>
        </div>

        <label className="flex items-center gap-3 text-sm font-medium text-[#1E2430] cursor-pointer">
          <input
            type="checkbox"
            checked={prefs.memoryEnabled}
            onChange={(e) => void applyUpdate({ memoryEnabled: e.target.checked })}
            className="accent-[#F28475]"
          />
          Use saved personal memories as conversation context
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-white/70 text-xs text-[#546072]">
          <div className="space-y-1">
            <p className="text-[#1E2430] font-semibold">API & Model Security</p>
            <p>All AI API keys remain exclusively on the backend server and never reach browser code.</p>
          </div>
          <div className="space-y-1">
            <p className="text-[#1E2430] font-semibold">Device Session Lifetime</p>
            <p>Strict 2-hour maximum per pairing. Expired tokens and active IP addresses are purged automatically.</p>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-[#546072] font-mono tabular-nums">
            {deviceCount} connected device(s)
          </span>
          <button
            type="button"
            onClick={onGoToBridge}
            className="text-xs font-mono font-semibold text-[#7B5CE6] hover:text-[#1E2430] uppercase cursor-pointer"
          >
            Open Device Bridge →
          </button>
        </div>
      </section>
    </div>
  );
}
