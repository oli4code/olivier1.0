import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Brain,
  ChevronRight,
  Globe,
  Image as ImageIcon,
  Laptop,
  MessageSquare,
  Mic,
  Monitor,
  MonitorOff,
  Palette,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { UnitrixGlobe3D } from './UnitrixGlobe3D';
import { VoiceWaveform } from './VoiceWaveform';
import { MarkdownContent } from './MarkdownContent';
import type {
  AuditLogEntry,
  BridgeDevice,
  ChatMessage,
  ColorMode,
  NavSection,
  ReactorState,
  UxThemeId,
} from '../types/olivier';

interface HomeViewProps {
  reactorState: ReactorState;
  theme: UxThemeId;
  colorMode: ColorMode;
  liveActive: boolean;
  micMuted: boolean;
  screenSharing: boolean;
  liveTranscript: { user: string; assistant: string };
  messages: ChatMessage[];
  devices: BridgeDevice[];
  auditLogs?: AuditLogEntry[];
  userName: string;
  signedIn: boolean;
  errorBanner: string | null;
  levelsRef: React.MutableRefObject<Float32Array>;
  amplitudeRef: React.MutableRefObject<number>;
  mouseRef: React.MutableRefObject<{ x: number; y: number }>;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onToggleMute: () => void;
  onToggleScreenShare: () => void;
  onSendText: (text: string, attachment?: { file: File; base64: string; preview?: string }) => void;
  onSpeakMessage: (text: string) => void;
  onNavigate: (section: NavSection) => void;
  onQuickAction: (action: 'search' | 'apps' | 'script' | 'note') => void;
  onCycleTheme: () => void;
  onToggleColorMode: () => void;
  onDismissError: () => void;
}

/**
 * Multi-segment pastel donut ring inspired directly by the uploaded Liquid Glass Kit image.
 */
function PastelRingGauge({
  centerValue,
  subtitle,
  isLive,
  isDark,
}: {
  centerValue: number;
  subtitle: string;
  isLive: boolean;
  isDark: boolean;
}) {
  const r = 46;
  const circ = 2 * Math.PI * r;
  const seg = circ / 4;
  const colors = isDark
    ? ['#FF2E93', '#B44CFF', '#00E5FF', '#00FFA3']
    : ['#F29486', '#9D82F7', '#73D4AD', '#F9BD8B'];
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-1">
      <div className="relative w-32 h-32 flex items-center justify-center">
        <svg
          viewBox="0 0 120 120"
          className={`w-full h-full -rotate-90 ${
            isDark ? 'drop-shadow-[0_0_14px_rgba(180,76,255,0.45)]' : ''
          }`}
        >
          {/* Background track */}
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke={isDark ? 'rgba(180,76,255,0.18)' : 'rgba(255,255,255,0.6)'}
            strokeWidth="12"
          />
          {colors.map((stroke, idx) => (
            <circle
              key={stroke}
              cx="60"
              cy="60"
              r={r}
              fill="none"
              stroke={stroke}
              strokeWidth="11"
              strokeDasharray={`${seg - 6} ${circ}`}
              strokeDashoffset={-seg * idx}
              strokeLinecap="round"
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-3xl font-extrabold text-[#1E2430] tabular-nums leading-none">
            {centerValue}
          </span>
          <span
            className="mt-1 px-2 py-0.5 rounded-full text-[9px] font-mono uppercase tracking-[0.12em]"
            style={{
              backgroundColor: isDark
                ? isLive
                  ? 'rgba(0,255,163,0.16)'
                  : 'rgba(0,229,255,0.14)'
                : isLive
                  ? 'rgba(72,184,140,0.18)'
                  : 'rgba(139,109,240,0.14)',
              color: isDark ? (isLive ? '#00FFA3' : '#00E5FF') : isLive ? '#2E8C68' : '#6A51C4',
            }}
          >
            {isLive ? 'Live' : 'Demo'}
          </span>
        </div>
      </div>
      <div className="text-xs font-semibold text-[#1E2430]">{subtitle}</div>
    </div>
  );
}

/**
 * Bright, sunlit Liquid Glass Dashboard faithfully echoing the uploaded
 * Liquid Glass Kit layout with pastel 3D-feel tiles, multi-segment ring gauge,
 * crisp charcoal typography, live frosted command pill, and interactive 3D UNITRIX globe.
 */
export function HomeView({
  reactorState,
  theme,
  colorMode,
  liveActive,
  micMuted,
  screenSharing,
  liveTranscript,
  messages,
  devices,
  auditLogs = [],
  userName,
  errorBanner,
  levelsRef,
  amplitudeRef,
  mouseRef,
  onStartVoice,
  onStopVoice,
  onToggleScreenShare,
  onSendText,
  onSpeakMessage,
  onNavigate,
  onQuickAction,
  onCycleTheme,
  onDismissError,
}: HomeViewProps) {
  const isDark = colorMode === 'dark';
  const [inputText, setInputText] = useState('');
  const [activeTab, setActiveTab] = useState<'workspace' | 'devices'>('workspace');
  const [attachment, setAttachment] = useState<{
    file: File;
    base64: string;
    preview?: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good Morning' : hour < 18 ? 'Good Afternoon' : 'Good Evening';
  const shortName = userName ? userName.split(' ')[0] : '';

  const onlineDevices = useMemo(
    () => devices.filter((d) => d.status === 'connected' && d.online),
    [devices]
  );
  const latestReply = [...messages].reverse().find((m) => m.role === 'assistant');

  const liveTelemetryDevice = useMemo(
    () =>
      devices.find(
        (d) =>
          d.status === 'connected' &&
          d.telemetry &&
          (d.telemetry.cpuPercent != null || d.telemetry.ramUsedPercent != null)
      ),
    [devices]
  );
  const hasLiveTelemetry = Boolean(liveTelemetryDevice);
  const cpuVal = Math.round(liveTelemetryDevice?.telemetry?.cpuPercent ?? 24);
  const ramVal = Math.round(liveTelemetryDevice?.telemetry?.ramUsedPercent ?? 42);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || file.size > 7 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setAttachment({
        file,
        base64,
        preview: file.type.startsWith('image/') ? dataUrl : undefined,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed && !attachment) return;
    onSendText(trimmed || 'Analyze this attached file.', attachment ?? undefined);
    setInputText('');
    setAttachment(null);
  };

  const [nowTime] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );

  const activityRows = useMemo(() => {
    const rows = auditLogs.slice(0, 3).map((a) => ({
      id: a.id,
      dot: a.outcome === 'paired' || a.outcome === 'allowed' ? '#73D4AD' : '#F29486',
      label: a.deviceName ? `${a.deviceName}: ${a.action}` : a.details,
      time: new Date(a.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }));
    if (rows.length > 0) return rows;
    return [
      { id: 'r1', dot: isDark ? '#FF2E93' : '#F29486', label: 'Olivier 1.0 Ready', time: nowTime },
      { id: 'r2', dot: isDark ? '#00FFA3' : '#73D4AD', label: 'Voice Channel Standby', time: nowTime },
      {
        id: 'r3',
        dot: isDark ? '#00E5FF' : '#9D82F7',
        label: isDark ? 'UNITRIX Cyber Glass UI' : 'UNITRIX Liquid Glass UI',
        time: nowTime,
      },
    ];
  }, [auditLogs, nowTime, isDark]);

  const themeLabel = isDark
    ? theme === 'violet'
      ? 'Cyber Violet'
      : theme === 'cyan'
        ? 'Neon Cyan'
        : 'Hot Magenta'
    : theme === 'violet'
      ? 'Coral & Lavender'
      : theme === 'cyan'
        ? 'Ocean Glass'
        : 'Rose Prism';

  return (
    <div className="hud-enter flex flex-col gap-5 h-full w-full">
      {/* Alert Banner */}
      {errorBanner && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-rose-50/90 border border-rose-200 text-rose-700 text-xs shadow-sm"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            <span className="truncate font-medium">{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss error"
            className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0 p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Segmented Control & Breadcrumb Header (matches reference top strip) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <div className="ux-glass-pill rounded-full p-1 inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('workspace')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'workspace'
                  ? 'cyber-accent-underline bg-white text-[#1E2430] shadow-sm border-b-2 border-[#F28475]'
                  : 'text-[#546072] hover:text-[#1E2430]'
              }`}
            >
              Assistant
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('devices')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'devices'
                  ? 'cyber-accent-underline bg-white text-[#1E2430] shadow-sm border-b-2 border-[#F28475]'
                  : 'text-[#546072] hover:text-[#1E2430]'
              }`}
            >
              Connected ({onlineDevices.length})
            </button>
          </div>
          <span className="hidden sm:inline text-xs font-medium text-[#546072]">
            {greeting}
            {shortName ? `, ${shortName}` : ''} · <span className="text-[#1E2430]">Olivier 1.0</span>
          </span>
        </div>

        <div className="ux-glass-pill rounded-full px-3.5 py-1.5 inline-flex items-center gap-3 text-xs font-medium text-[#546072]">
          <span className="tabular-nums">CPU {cpuVal}%</span>
          <span className="text-[#546072]/30">·</span>
          <span className="tabular-nums">RAM {ramVal}%</span>
          <span className="px-2 py-0.5 rounded-full bg-white/80 text-[10px] font-mono text-[#1E2430]">
            {hasLiveTelemetry ? 'LIVE' : 'DEMO'}
          </span>
        </div>
      </div>

      {/* ==================== MAIN LIQUID GLASS BENTO GRID ==================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch flex-1">
        {/* LEFT 8 COLS: 2x3 Pastel 3D Glass Action Tiles + Command Dock */}
        <div className="xl:col-span-8 flex flex-col gap-5">
          {activeTab === 'workspace' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              {/* Tile 1: Lavender — Voice Mode */}
              <button
                type="button"
                onClick={() => onNavigate('voice')}
                className="lg-tile-lavender hud-panel-hover rounded-[22px] p-5 flex flex-col items-center justify-center gap-3.5 min-h-[146px] cursor-pointer"
              >
                <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#A68BFF] to-[#7B5CE6] shadow-[0_12px_24px_-8px_rgba(123,92,230,0.52)] border border-white/65 flex items-center justify-center">
                  <Mic className="w-6 h-6 text-white" />
                </span>
                <span className="font-display text-sm font-bold text-[#1E2430]">Voice Studio</span>
              </button>

              {/* Tile 2: Periwinkle — AI Assistant */}
              <button
                type="button"
                onClick={() => onNavigate('intelligence')}
                className="lg-tile-periwinkle hud-panel-hover rounded-[22px] p-5 flex flex-col items-center justify-center gap-3.5 min-h-[146px] cursor-pointer"
              >
                <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#89A5FA] to-[#5B7BF0] shadow-[0_12px_24px_-8px_rgba(91,123,240,0.5)] border border-white/65 flex items-center justify-center">
                  <MessageSquare className="w-6 h-6 text-white" />
                </span>
                <span className="font-display text-sm font-bold text-[#1E2430]">Assistant</span>
              </button>

              {/* Tile 3: Coral — Device Bridge */}
              <button
                type="button"
                onClick={() => onNavigate('bridge')}
                className="lg-tile-coral hud-panel-hover rounded-[22px] p-5 flex flex-col items-center justify-center gap-3.5 min-h-[146px] cursor-pointer"
              >
                <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#FFA496] to-[#EE7767] shadow-[0_12px_24px_-8px_rgba(238,119,103,0.52)] border border-white/65 flex items-center justify-center">
                  <Laptop className="w-6 h-6 text-white" />
                </span>
                <span className="font-display text-sm font-bold text-[#1E2430]">Device Bridge</span>
              </button>

              {/* Tile 4: Mint — Memory */}
              <button
                type="button"
                onClick={() => onNavigate('memory')}
                className="lg-tile-mint hud-panel-hover rounded-[22px] p-5 flex flex-col items-center justify-center gap-3.5 min-h-[146px] cursor-pointer"
              >
                <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#72D4AC] to-[#41AC81] shadow-[0_12px_24px_-8px_rgba(65,172,129,0.48)] border border-white/65 flex items-center justify-center">
                  <Brain className="w-6 h-6 text-white" />
                </span>
                <span className="font-display text-sm font-bold text-[#1E2430]">Memory</span>
              </button>

              {/* Tile 5: Sage — Search Web */}
              <button
                type="button"
                onClick={() => onQuickAction('search')}
                className="lg-tile-sage hud-panel-hover rounded-[22px] p-5 flex flex-col items-center justify-center gap-3.5 min-h-[146px] cursor-pointer"
              >
                <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#73D6C0] to-[#3CA992] shadow-[0_12px_24px_-8px_rgba(60,169,146,0.48)] border border-white/65 flex items-center justify-center">
                  <Globe className="w-6 h-6 text-white" />
                </span>
                <span className="font-display text-sm font-bold text-[#1E2430]">Search Web</span>
              </button>

              {/* Tile 6: Peach — Themes */}
              <button
                type="button"
                onClick={onCycleTheme}
                className="lg-tile-peach hud-panel-hover rounded-[22px] p-5 flex flex-col items-center justify-center gap-3.5 min-h-[146px] cursor-pointer"
              >
                <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#FCC08A] to-[#EF9452] shadow-[0_12px_24px_-8px_rgba(239,148,82,0.5)] border border-white/65 flex items-center justify-center">
                  <Palette className="w-6 h-6 text-white" />
                </span>
                <span className="font-display text-sm font-bold text-[#1E2430] leading-tight">
                  {themeLabel}
                </span>
              </button>
            </div>
          ) : (
            <div className="ux-glass p-6 space-y-4 min-h-[308px] flex flex-col justify-between">
              <div className="space-y-2">
                <h2 className="font-display text-lg font-bold text-[#1E2430]">Authorized Devices</h2>
                <p className="text-xs text-[#546072]">
                  {onlineDevices.length > 0
                    ? `${onlineDevices.length} device(s) confirmed online.`
                    : 'No devices are currently online. Open Device Bridge to generate a 6-character pairing code.'}
                </p>
              </div>
              {onlineDevices.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {onlineDevices.map((d) => (
                    <div key={d.id} className="ux-glass-tile p-3.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#48B88C] hud-beacon shrink-0" />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#1E2430] truncate">{d.name}</div>
                          <div className="text-[11px] font-mono text-[#546072]">{d.platform}</div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-[#2E8C68]">Online</span>
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => onNavigate('bridge')}
                className="lg-coral-pill self-start inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold cursor-pointer"
              >
                <span>Open Device Bridge</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Frosted Transcript / Latest Response Display */}
          {(liveTranscript.user || liveTranscript.assistant || latestReply?.content) && (
            <div className="ux-glass p-4 space-y-1.5 max-h-[140px] overflow-y-auto olivier-scroll">
              {liveTranscript.user || liveTranscript.assistant ? (
                <>
                  {liveTranscript.user && (
                    <p className="font-mono text-xs text-[#2E8C68]">You: {liveTranscript.user}</p>
                  )}
                  {liveTranscript.assistant && (
                    <p className="text-sm text-[#1E2430] leading-relaxed">{liveTranscript.assistant}</p>
                  )}
                </>
              ) : latestReply?.content ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7B5CE6] font-semibold">
                      Latest Response
                    </span>
                    <button
                      type="button"
                      onClick={() => onSpeakMessage(latestReply.content)}
                      aria-label="Speak latest response"
                      className="text-[#546072] hover:text-[#1E2430] cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs text-[#1E2430] leading-relaxed">
                    <MarkdownContent content={latestReply.content} />
                  </div>
                </>
              ) : null}
            </div>
          )}

          {/* Bottom Floating Frosted Command Pill Bar */}
          <div className="space-y-2 mt-auto">
            {liveActive && (
              <div className="ux-glass-tile px-3 py-1.5">
                <VoiceWaveform
                  state={reactorState}
                  levelsRef={levelsRef}
                  amplitudeRef={amplitudeRef}
                  height={32}
                />
              </div>
            )}

            {attachment && (
              <div className="inline-flex ux-glass-pill items-center gap-2 px-3 py-1 rounded-full">
                {attachment.preview ? (
                  <img
                    src={attachment.preview}
                    alt={attachment.file.name}
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 object-cover rounded-full"
                  />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5 text-[#7B5CE6]" />
                )}
                <span className="text-xs text-[#1E2430] max-w-[180px] truncate">{attachment.file.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  aria-label="Remove attachment"
                  className="text-[#546072] hover:text-[#1E2430] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              className="ux-hex-bar flex items-center gap-2.5 px-2.5 sm:px-3 py-2"
            >
              <button
                type="button"
                onClick={liveActive ? onStopVoice : onStartVoice}
                aria-label={liveActive ? 'Stop live voice' : 'Start live voice'}
                className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                  liveActive
                    ? 'bg-[#48B88C] text-white shadow-[0_8px_20px_-6px_rgba(72,184,140,0.65)]'
                    : 'lg-coral-pill text-white'
                }`}
              >
                {liveActive ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
              </button>

              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Ask Olivier anything..."
                className="flex-1 min-w-0 bg-transparent px-1.5 py-2 text-sm sm:text-[15px] text-[#1E2430] placeholder:text-[#768295] focus:outline-none"
              />

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf,text/plain,text/markdown,text/csv"
                className="hidden"
                onChange={handleFileChange}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach file"
                aria-label="Attach file"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#546072] hover:text-[#1E2430] hover:bg-white/60 transition-colors shrink-0 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleScreenShare}
                title={screenSharing ? 'Stop screen share' : 'Share screen'}
                aria-label={screenSharing ? 'Stop screen share' : 'Share screen'}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  screenSharing
                    ? 'text-[#2E8C68] bg-[#48B88C]/15'
                    : 'text-[#546072] hover:text-[#1E2430] hover:bg-white/60'
                }`}
              >
                {screenSharing ? <MonitorOff className="w-4 h-4" /> : <Monitor className="w-4 h-4" />}
              </button>

              <button
                type="submit"
                disabled={!inputText.trim() && !attachment}
                aria-label="Send command"
                className="lg-coral-pill h-10 px-5 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer text-xs font-bold disabled:opacity-45"
              >
                <span>Send</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>

        {/* RIGHT 4 COLS: Multi-Segment Pastel Ring Gauge + Compact 3D Core + Activity Card */}
        <aside className="xl:col-span-4 flex flex-col gap-5">
          {/* Multi-Segment Pastel Donut Card matching reference image */}
          <div className="ux-glass p-5 flex flex-col items-center justify-center">
            <PastelRingGauge
              centerValue={onlineDevices.length > 0 ? onlineDevices.length : messages.length}
              subtitle={
                onlineDevices.length > 0
                  ? `${onlineDevices.length} Device(s) Connected`
                  : `${messages.length} Messages Today`
              }
              isLive={hasLiveTelemetry || onlineDevices.length > 0}
              isDark={isDark}
            />
          </div>

          {/* Compact 3D UNITRIX Core Preview */}
          <div
            className={`relative h-[168px] rounded-[24px] bg-gradient-to-br from-[#2B1D55]/92 via-[#1E1442]/90 to-[#16203E]/92 overflow-hidden ${
              isDark
                ? 'border border-[#B44CFF]/65 shadow-[0_0_38px_-10px_rgba(180,76,255,0.55),0_0_20px_-8px_rgba(0,229,255,0.35)]'
                : 'border-2 border-white/80 shadow-[0_18px_40px_-16px_rgba(42,54,72,0.28)]'
            }`}
          >
            <UnitrixGlobe3D
              state={reactorState}
              theme={theme}
              amplitudeRef={amplitudeRef}
              mouseRef={mouseRef}
              onClick={liveActive ? onStopVoice : onStartVoice}
            />
            <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 ux-glass-pill rounded-full px-3 py-0.5 text-[10px] font-semibold text-[#1E2430] whitespace-nowrap">
              {liveActive ? (micMuted ? 'Mic Muted' : `${reactorState}`) : 'Tap Core for Voice'}
            </div>
          </div>

          {/* Next / Recent Activity Accordion Card matching reference image */}
          <div className="ux-glass p-4 space-y-2.5 flex-1 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-[#1E2430]">
                  <Activity className="w-3.5 h-3.5 text-[#F28475]" />
                  Recent Activity
                </span>
                <span className="font-mono text-[10px] text-[#768295]">{nowTime}</span>
              </div>

              <div className="space-y-1.5">
                {activityRows.map((row) => (
                  <div
                    key={row.id}
                    className="ux-glass-tile px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: row.dot }}
                      />
                      <span className="text-[#1E2430] font-medium truncate">{row.label}</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-[#768295] shrink-0" />
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('bridge')}
              className="ux-glass-btn w-full rounded-full py-2 px-4 flex items-center justify-between text-xs font-semibold text-[#1E2430] cursor-pointer mt-1"
            >
              <span>Connect Device</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#546072]" />
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
