import React, { useState } from 'react';
import {
  Mic,
  MicOff,
  Square,
  Monitor,
  MonitorOff,
  Volume2,
  AudioLines,
  MessageSquare,
} from 'lucide-react';
import { UnitrixGlobe3D } from './UnitrixGlobe3D';
import { VoiceWaveform } from './VoiceWaveform';
import {
  VOICE_OPTIONS,
  type ChatMessage,
  type ReactorState,
  type UxThemeId,
  type VoiceName,
} from '../types/olivier';

interface VoiceViewProps {
  reactorState: ReactorState;
  theme: UxThemeId;
  liveActive: boolean;
  micMuted: boolean;
  screenSharing: boolean;
  liveTranscript: { user: string; assistant: string };
  messages: ChatMessage[];
  voiceName: VoiceName;
  speechSpeed: number;
  levelsRef: React.MutableRefObject<Float32Array>;
  amplitudeRef: React.MutableRefObject<number>;
  mouseRef: React.MutableRefObject<{ x: number; y: number }>;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onToggleMute: () => void;
  onToggleScreenShare: () => void;
  onChangeVoice: (voice: VoiceName) => void;
  onChangeSpeed: (speed: number) => void;
  onSendDictation: (text: string) => void;
  onSpeakMessage: (text: string) => void;
}

/**
 * Dedicated Voice Command Studio pairing the large 3D holographic UNITRIX globe
 * with the live duplex spectrum waveform, transcript feed, and voice tuning controls.
 */
export function VoiceView({
  reactorState,
  theme,
  liveActive,
  micMuted,
  screenSharing,
  liveTranscript,
  messages,
  voiceName,
  speechSpeed,
  levelsRef,
  amplitudeRef,
  mouseRef,
  onStartVoice,
  onStopVoice,
  onToggleMute,
  onToggleScreenShare,
  onChangeVoice,
  onChangeSpeed,
  onSendDictation,
  onSpeakMessage,
}: VoiceViewProps) {
  const [dictating, setDictating] = useState(false);

  const handleBrowserDictation = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (evt: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (evt: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      onStartVoice();
      return;
    }
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    setDictating(true);
    rec.onresult = (e) => {
      const txt = e.results?.[0]?.[0]?.transcript?.trim();
      if (txt) onSendDictation(txt);
    };
    rec.onend = () => setDictating(false);
    rec.onerror = () => setDictating(false);
    try {
      rec.start();
    } catch {
      setDictating(false);
    }
  };

  const voiceHistory = messages.slice(-8);

  return (
    <div className="hud-enter max-w-[1260px] mx-auto space-y-5 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-3 border-b border-white/70">
        <div>
          <p className="font-mono text-[10px] tracking-[0.24em] text-[#8B6DF0] font-semibold uppercase">
            Real-Time Duplex Audio
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold text-[#1E2430] mt-1">
            Voice Console
          </h2>
          <p className="text-sm text-[#546072] mt-1">
            Speak naturally with OLIVIER. Supports continuous listening, interruption, and screen vision.
          </p>
        </div>
        <span
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full ux-glass-pill font-mono text-xs font-semibold uppercase"
          style={{
            color:
              reactorState === 'LISTENING'
                ? '#2E8C68'
                : reactorState === 'ERROR'
                  ? '#C83B52'
                  : '#7B5CE6',
          }}
        >
          <span
            className="w-2 h-2 rounded-full"
            style={{
              backgroundColor:
                reactorState === 'LISTENING'
                  ? '#48B88C'
                  : reactorState === 'ERROR'
                    ? '#E54861'
                    : '#8B6DF0',
            }}
          />
          {liveActive ? (micMuted ? 'Mic Muted' : reactorState) : 'Standby'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Main 3D Globe + Waveform Stage */}
        <section className="lg:col-span-8 ux-panel ux-corners p-5 flex flex-col gap-4">
          <div className="relative w-full h-[300px] sm:h-[360px] rounded-[26px] bg-gradient-to-br from-[#2B1D55]/92 via-[#1E1442]/90 to-[#16203E]/92 border-2 border-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_20px_42px_-18px_rgba(38,28,76,0.48)] flex items-center justify-center overflow-hidden">
            <UnitrixGlobe3D
              state={reactorState}
              theme={theme}
              amplitudeRef={amplitudeRef}
              mouseRef={mouseRef}
              onClick={liveActive ? onStopVoice : onStartVoice}
            />
          </div>

          <div className="rounded-2xl border border-white/80 bg-white/55 px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
            <VoiceWaveform
              state={reactorState}
              levelsRef={levelsRef}
              amplitudeRef={amplitudeRef}
              height={74}
            />
          </div>

          {(liveTranscript.user || liveTranscript.assistant) && (
            <div className="px-4 py-3 rounded-2xl border border-white/80 bg-white/65 space-y-1.5">
              {liveTranscript.user && (
                <p className="font-mono text-xs font-medium text-[#2E8C68]">
                  You: {liveTranscript.user}
                </p>
              )}
              {liveTranscript.assistant && (
                <p className="text-sm text-[#1E2430] leading-relaxed">
                  {liveTranscript.assistant}
                </p>
              )}
            </div>
          )}

          {/* Action Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {!liveActive ? (
              <button
                type="button"
                onClick={onStartVoice}
                className="lg-coral-pill inline-flex items-center gap-2 px-6 py-3 text-xs font-display font-bold tracking-[0.12em] uppercase cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                Start Live Voice
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onToggleMute}
                  className={`rounded-full inline-flex items-center gap-2 px-5 py-3 border text-xs font-display font-semibold tracking-[0.08em] uppercase cursor-pointer transition-all ${
                    micMuted
                      ? 'bg-amber-100/90 border-amber-300 text-amber-800'
                      : 'ux-glass-btn text-[#1E2430]'
                  }`}
                >
                  {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  {micMuted ? 'Unmute' : 'Mute'}
                </button>
                <button
                  type="button"
                  onClick={onStopVoice}
                  className="rounded-full inline-flex items-center gap-2 px-5 py-3 bg-rose-100/90 border border-rose-300 text-rose-700 hover:bg-rose-200/80 text-xs font-display font-semibold tracking-[0.08em] uppercase cursor-pointer transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleBrowserDictation}
              className={`rounded-full inline-flex items-center gap-2 px-4 py-3 border text-xs font-display font-semibold tracking-[0.08em] uppercase cursor-pointer transition-all ${
                dictating
                  ? 'bg-[#48B88C]/18 border-[#48B88C]/50 text-[#2E8C68]'
                  : 'ux-glass-btn text-[#1E2430]'
              }`}
            >
              <AudioLines className="w-4 h-4 text-[#3B7CE0]" />
              {dictating ? 'Listening...' : 'Quick Dictate'}
            </button>

            <button
              type="button"
              onClick={onToggleScreenShare}
              className={`rounded-full inline-flex items-center gap-2 px-4 py-3 border text-xs font-display font-semibold tracking-[0.08em] uppercase cursor-pointer transition-all ${
                screenSharing
                  ? 'bg-[#8B6DF0]/18 border-[#8B6DF0]/45 text-[#5D3FD3]'
                  : 'ux-glass-btn text-[#546072] hover:text-[#1E2430]'
              }`}
            >
              {screenSharing ? <MonitorOff className="w-4 h-4" /> : <Monitor className="w-4 h-4" />}
              {screenSharing ? 'Stop Screen' : 'Share Screen'}
            </button>
          </div>
        </section>

        {/* Right Controls: Voice Profile + Recent Voice Log */}
        <aside className="lg:col-span-4 flex flex-col gap-5">
          <div className="ux-panel ux-corners p-5 space-y-4">
            <h3 className="font-display text-xs font-bold tracking-[0.18em] text-[#1E2430] uppercase">
              Voice Profile
            </h3>
            <div className="space-y-2">
              {VOICE_OPTIONS.slice(0, 5).map((v) => {
                const active = voiceName === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onChangeVoice(v.id)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                      active
                        ? 'lg-tile-lavender text-[#1E2430]'
                        : 'bg-white/45 border-white/70 text-[#546072] hover:bg-white/70 hover:text-[#1E2430]'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-semibold text-[#1E2430]">{v.label}</p>
                      <p className="text-[10.5px] text-[#546072]">{v.tone}</p>
                    </div>
                    {active && <span className="w-2.5 h-2.5 rounded-full bg-[#48B88C]" />}
                  </button>
                );
              })}
            </div>
            <label className="block space-y-1.5 pt-2 border-t border-white/70">
              <div className="flex justify-between font-mono text-[11px] text-[#546072]">
                <span>Speech Speed</span>
                <span className="text-[#7B5CE6] font-semibold tabular-nums">
                  {speechSpeed.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.35}
                step={0.05}
                value={speechSpeed}
                onChange={(e) => onChangeSpeed(Number(e.target.value))}
                className="w-full accent-[#F28475]"
              />
            </label>
          </div>

          <div className="ux-panel ux-corners p-5 space-y-3 flex-1">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-3.5 h-3.5 text-[#8B6DF0]" />
              <h3 className="font-display text-xs font-bold tracking-[0.18em] text-[#1E2430] uppercase">
                Recent Transcript
              </h3>
            </div>
            <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1 olivier-scroll">
              {voiceHistory.length === 0 ? (
                <p className="text-xs text-[#546072] py-4">
                  No voice exchanges yet. Press Start Live Voice to begin.
                </p>
              ) : (
                voiceHistory.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-2xl border border-white/75 bg-white/55 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[9.5px] font-semibold uppercase text-[#7B5CE6]">
                        {m.role === 'user' ? 'You' : 'Olivier'} · {m.channel}
                      </span>
                      {m.role === 'assistant' && m.content && (
                        <button
                          type="button"
                          onClick={() => onSpeakMessage(m.content)}
                          aria-label="Replay response"
                          className="text-[#546072] hover:text-[#1E2430] cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-[#1E2430] line-clamp-3 leading-relaxed">
                      {m.content}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
