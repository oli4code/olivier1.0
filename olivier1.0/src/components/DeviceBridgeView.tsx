import React, { useEffect, useRef, useState } from 'react';
import {
  Laptop,
  Smartphone,
  Tablet,
  ShieldCheck,
  Download,
  Unplug,
  Trash2,
  Copy,
  Check,
  Clock,
  Terminal,
  ExternalLink,
  X,
  Send,
  KeyRound,
  Activity,
  Wifi,
  WifiOff,
  CheckCircle2,
  SlidersHorizontal,
  Bell,
  Loader2,
  Plus,
} from 'lucide-react';
import {
  approvePairingRequest,
  cancelPairingRequest,
  createPairingRequest,
  disconnectBridgeDevice,
  removeBridgeDevice,
  runDeviceAction,
  sendDeviceNotification,
} from '../lib/api';
import {
  COMPUTER_CAPABILITIES,
  MOBILE_CAPABILITIES,
  type AuditLogEntry,
  type BridgeDevice,
  type ConnectionQuality,
  type DeviceCapability,
  type DeviceCategory,
  type PendingPairing,
} from '../types/olivier';

interface DeviceBridgeViewProps {
  signedIn: boolean;
  devices: BridgeDevice[];
  pendingPairings: PendingPairing[];
  auditLogs: AuditLogEntry[];
  bridgeStatus?: 'connecting' | 'connected' | 'disconnected' | 'failed';
  onRefresh: () => void;
  onSignIn: () => void;
  onOpenMobileCompanion: () => void;
}

const CATEGORIES: Array<{ id: DeviceCategory; label: string }> = [
  { id: 'windows', label: 'Windows' },
  { id: 'macos', label: 'macOS' },
  { id: 'linux', label: 'Linux' },
  { id: 'android', label: 'Android' },
  { id: 'ios', label: 'iPhone' },
  { id: 'tablet', label: 'Tablet' },
];

const SESSION_MAX_MS = 2 * 60 * 60 * 1000;

function formatTimerMMSS(expiresAt?: number, now = Date.now()): string {
  if (!expiresAt) return '00:00';
  const diff = Math.max(0, Math.floor((expiresAt - now) / 1000));
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatTimerHMS(expiresAt?: number, now = Date.now()): string {
  if (!expiresAt) return '00:00:00';
  const diff = Math.max(0, Math.floor((expiresAt - now) / 1000));
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatRelativeTime(ts?: number, now = Date.now()): string {
  if (!ts) return 'Never';
  const sec = Math.max(0, Math.floor((now - ts) / 1000));
  if (sec < 10) return 'Just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}

function QualityBadge({
  quality = 'offline',
  latencyMs,
}: {
  quality?: ConnectionQuality;
  latencyMs?: number;
}) {
  const map: Record<ConnectionQuality, { label: string; bars: number; color: string }> = {
    excellent: { label: 'Excellent', bars: 4, color: '#2E8C68' },
    good: { label: 'Good', bars: 3, color: '#3B7CE0' },
    fair: { label: 'Fair', bars: 2, color: '#C27803' },
    poor: { label: 'Weak', bars: 1, color: '#C83B52' },
    offline: { label: 'Offline', bars: 0, color: '#768295' },
  };
  const info = map[quality] || map.offline;
  return (
    <div className="inline-flex items-center gap-1.5 text-[11px] font-mono">
      <span className="inline-flex items-end gap-[2px] h-3" aria-hidden="true">
        {[1, 2, 3, 4].map((idx) => (
          <span
            key={idx}
            className="w-[3px] rounded-full transition-colors"
            style={{
              height: `${idx * 3}px`,
              backgroundColor: idx <= info.bars ? info.color : 'rgba(30,36,48,0.14)',
            }}
          />
        ))}
      </span>
      <span style={{ color: info.color }} className="font-semibold">
        {info.label}
        {typeof latencyMs === 'number' ? ` · ${latencyMs}ms` : ''}
      </span>
    </div>
  );
}

function DeviceTypeIcon({ category }: { category: DeviceCategory }) {
  if (category === 'android' || category === 'ios') {
    return <Smartphone className="w-5 h-5 text-[#7B5CE6]" />;
  }
  if (category === 'tablet') {
    return <Tablet className="w-5 h-5 text-[#3B7CE0]" />;
  }
  return <Laptop className="w-5 h-5 text-[#7B5CE6]" />;
}

export function DeviceBridgeView({
  signedIn,
  devices,
  pendingPairings,
  auditLogs,
  bridgeStatus = 'connected',
  onRefresh,
  onSignIn,
  onOpenMobileCompanion,
}: DeviceBridgeViewProps) {
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<DeviceCategory>('windows');
  const [pairingBusy, setPairingBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [selectedCaps, setSelectedCaps] = useState<Record<string, DeviceCapability[]>>({});
  const [recentlyConnected, setRecentlyConnected] = useState<{
    id: string;
    name: string;
    platform: string;
  } | null>(null);

  // Command & Notification controls
  const [cmdDeviceId, setCmdDeviceId] = useState<string>('');
  const [cmdAction, setCmdAction] = useState<DeviceCapability>('device_status');
  const [cmdTarget, setCmdTarget] = useState('');
  const [cmdOutput, setCmdOutput] = useState<string | null>(null);
  const [notifyText, setNotifyText] = useState('');
  const deviceListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const activeDevices = devices.filter(
    (d) => d.status === 'connected' && d.expiresAt && d.expiresAt > now
  );
  const confirmedOnlineCount = activeDevices.filter((d) => d.online).length;

  useEffect(() => {
    if (!cmdDeviceId && activeDevices.length > 0) {
      setCmdDeviceId(activeDevices[0].id);
    }
  }, [activeDevices, cmdDeviceId]);

  const handleQuickConnect = async () => {
    setError(null);
    setNotice(null);
    setRecentlyConnected(null);
    setPairingBusy(true);
    try {
      const { pairing } = await createPairingRequest({
        name: name.trim() || 'New Device',
        category,
      });
      setNotice(`Pairing code ${pairing.code} generated. Valid for 2 minutes.`);
      setName('');
      setShowCustomForm(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate pairing code.');
    } finally {
      setPairingBusy(false);
    }
  };

  const getCapsForPairing = (p: PendingPairing): DeviceCapability[] => {
    if (selectedCaps[p.code]) return selectedCaps[p.code];
    const requested = p.agentInfo?.requestedCapabilities;
    if (requested && requested.length > 0) {
      return requested.filter((c) => c !== 'delete_path' && c !== 'system_operation');
    }
    return ['device_status'];
  };

  const toggleCap = (code: string, cap: DeviceCapability, current: DeviceCapability[]) => {
    const next = current.includes(cap)
      ? current.filter((c) => c !== cap)
      : [...current, cap];
    setSelectedCaps((prev) => ({ ...prev, [code]: next }));
  };

  const handleApprove = async (p: PendingPairing) => {
    setError(null);
    const caps = getCapsForPairing(p);
    if (caps.length === 0) {
      setError('Select at least one permission before approving.');
      return;
    }
    try {
      const result = await approvePairingRequest(p.code, caps);
      const devName = result.device?.name || p.name;
      const devPlatform = result.device?.platform || p.agentInfo?.platform || p.category;
      setRecentlyConnected({
        id: result.device?.id || p.deviceId,
        name: devName,
        platform: devPlatform,
      });
      setNotice(`Device Connected: ${devName}`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval failed.');
    }
  };

  const handleDisconnect = async (deviceId: string, deviceName: string) => {
    setError(null);
    try {
      await disconnectBridgeDevice(deviceId);
      setNotice(`${deviceName} disconnected and session revoked.`);
      if (recentlyConnected?.id === deviceId) setRecentlyConnected(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed.');
    }
  };

  const handleRemove = async (deviceId: string, deviceName: string) => {
    setError(null);
    try {
      await removeBridgeDevice(deviceId);
      setNotice(`${deviceName} removed from your authorized devices.`);
      if (recentlyConnected?.id === deviceId) setRecentlyConnected(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Remove failed.');
    }
  };

  const handleSendNotification = async (deviceId: string) => {
    const msg = notifyText.trim();
    if (!msg) return;
    setError(null);
    try {
      await sendDeviceNotification(deviceId, 'OLIVIER 1.0', msg, 'info');
      setNotice('Notification delivered to connected device.');
      setNotifyText('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send notification.');
    }
  };

  const handleRunCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdDeviceId) return;
    setError(null);
    setCmdOutput(null);
    try {
      const params: Record<string, unknown> = {};
      if (cmdAction === 'open_app') params.app = cmdTarget;
      else if (cmdAction === 'launch_url' || cmdAction === 'browser_task') params.url = cmdTarget;
      else if (cmdAction === 'media_control') params.command = cmdTarget || 'play_pause';
      else if (cmdAction === 'system_operation') params.operation = cmdTarget || 'lock';
      else if (cmdAction === 'search_files') params.query = cmdTarget;
      else if (cmdTarget) params.path = cmdTarget;

      const result = await runDeviceAction(cmdDeviceId, cmdAction, params);
      setCmdOutput(JSON.stringify(result, null, 2));
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Command failed.');
    }
  };

  const copyCode = (code: string) => {
    void navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1600);
  };

  const statusPillMeta =
    bridgeStatus === 'connected'
      ? { label: 'Relay Online', color: '#2E8C68', Icon: Wifi }
      : bridgeStatus === 'connecting'
        ? { label: 'Connecting...', color: '#B45309', Icon: Loader2 }
        : bridgeStatus === 'failed'
          ? { label: 'Connection failed', color: '#C83B52', Icon: WifiOff }
          : { label: 'Disconnected', color: '#768295', Icon: WifiOff };
  const RelayIcon = statusPillMeta.Icon;

  if (!signedIn) {
    return (
      <div className="hud-enter max-w-xl mx-auto py-12 px-2">
        <div className="ux-glass p-8 sm:p-10 text-center space-y-5">
          <div className="w-16 h-16 mx-auto rounded-2xl lg-tile-periwinkle flex items-center justify-center">
            <ShieldCheck className="w-8 h-8 text-[#3B7CE0]" />
          </div>
          <div className="space-y-2">
            <p className="font-mono text-[10px] font-semibold tracking-[0.24em] text-[#8B6DF0] uppercase">
              UNITRIX Device Connection
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#1E2430]">
              Sign In to Connect Devices
            </h2>
          </div>
          <p className="text-sm text-[#546072] leading-relaxed max-w-md mx-auto">
            Pair computers, phones, or tablets in seconds using a single-use 6-character code — no IP addresses, ports, or router settings required.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="lg-coral-pill inline-flex items-center gap-2 px-7 py-3 text-sm font-semibold cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="hud-enter max-w-[1380px] mx-auto space-y-6 pb-8">
      {/* Glass Header */}
      <div className="ux-glass p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-[10px] font-semibold tracking-[0.22em] text-[#8B6DF0] uppercase">
              OLIVIER 1.0 · UNITRIX Device Connection
            </span>
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border border-white/80 bg-white/60"
              style={{ color: statusPillMeta.color }}
            >
              <RelayIcon
                className={`w-3 h-3 ${bridgeStatus === 'connecting' ? 'animate-spin' : ''}`}
              />
              {statusPillMeta.label}
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-[#1E2430] tracking-tight">
            Connected Devices
          </h2>
          <p className="text-sm text-[#546072]">
            Zero-configuration pairing over secure WebSockets with single-use 2-minute codes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="ux-glass-pill px-3.5 py-2 rounded-full flex items-center gap-3 font-mono text-[11px] tabular-nums">
            <span className="text-[#768295]">CONNECTED</span>
            <span className="text-[#2E8C68] font-bold">{confirmedOnlineCount}</span>
            <span className="text-slate-900/15">|</span>
            <span className="text-[#768295]">WAITING</span>
            <span className={pendingPairings.length > 0 ? 'text-amber-700 font-bold' : 'text-[#1E2430] font-bold'}>
              {pendingPairings.length}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenMobileCompanion}
            className="ux-glass-pill inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold text-[#1E2430] hover:bg-white/80 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#3B7CE0]" />
            Enter Code on This Device
          </button>

          <button
            type="button"
            disabled={pairingBusy}
            onClick={() => void handleQuickConnect()}
            className="lg-coral-pill inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            {pairingBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            Connect Device
          </button>
        </div>
      </div>

      {/* Feedback Alerts */}
      {error && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50/90 px-4 py-3 text-rose-700 text-sm font-medium flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-rose-500 hover:text-rose-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {notice && !recentlyConnected && (
        <div className="ux-glass-tile border-[#8B6DF0]/35 px-4 py-3 text-[#1E2430] text-sm font-medium flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-[#768295] hover:text-[#1E2430] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Celebratory Connected Successfully Card */}
      {recentlyConnected && (
        <div className="ux-glass p-6 border-[#48B88C]/55 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl lg-tile-mint flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6 text-[#2E8C68]" />
            </div>
            <div className="space-y-0.5">
              <p className="font-mono text-[10px] font-semibold tracking-[0.22em] text-[#2E8C68] uppercase">
                Connected Successfully
              </p>
              <h3 className="text-lg font-bold text-[#1E2430]">
                Device: {recentlyConnected.name}
              </h3>
              <p className="text-xs text-[#546072] font-mono">
                Status: <span className="text-[#2E8C68] font-semibold">Online</span> · Security:{' '}
                <span className="text-[#1E2430] font-semibold">Verified</span> · {recentlyConnected.platform}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCmdDeviceId(recentlyConnected.id);
                deviceListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="ux-glass-btn px-4 py-2 rounded-full text-xs font-semibold text-[#1E2430] cursor-pointer"
            >
              Manage Device
            </button>
            <button
              type="button"
              onClick={() => setRecentlyConnected(null)}
              aria-label="Dismiss"
              className="p-2 rounded-full text-[#768295] hover:text-[#1E2430] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Primary Simple Pairing Spotlight */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 ux-glass p-6 sm:p-7 flex flex-col justify-between gap-5">
          {pendingPairings.length === 0 ? (
            <div className="flex flex-col items-start gap-4 my-auto">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/65 border border-white/85 font-mono text-[10px] font-semibold tracking-[0.2em] uppercase text-[#7B5CE6]">
                <KeyRound className="w-3.5 h-3.5" />
                Simple 6-Character Pairing
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xl sm:text-2xl font-bold text-[#1E2430]">
                  Connect a new device in seconds
                </h3>
                <p className="text-sm text-[#546072] max-w-lg leading-relaxed">
                  Click <span className="text-[#1E2430] font-semibold">Connect Device</span> to generate a temporary single-use code valid for 2 minutes. Enter it on your phone, tablet, or computer — no IP addresses or port setup needed.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={pairingBusy}
                  onClick={() => void handleQuickConnect()}
                  className="lg-coral-pill inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {pairingBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                  {pairingBusy ? 'Generating Code...' : 'Connect Device'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowCustomForm((v) => !v)}
                  className="ux-glass-pill inline-flex items-center gap-2 px-4 py-3 rounded-full text-xs font-semibold text-[#546072] hover:text-[#1E2430] cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {showCustomForm ? 'Hide options' : 'Customize name'}
                </button>
              </div>

              {showCustomForm && (
                <div className="w-full pt-3 mt-1 border-t border-white/70 space-y-3">
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {CATEGORIES.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCategory(c.id)}
                        className={`px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          category === c.id
                            ? 'lg-tile-lavender text-[#1E2430]'
                            : 'bg-white/50 border-white/75 text-[#546072] hover:text-[#1E2430]'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Optional device label (e.g. Studio Laptop)"
                    maxLength={80}
                    className="w-full px-4 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430] placeholder:text-[#768295]/70 focus:outline-none focus:border-[#F28475]"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {pendingPairings.map((p) => {
                const capsList = ['android', 'ios', 'tablet'].includes(p.category)
                  ? MOBILE_CAPABILITIES
                  : COMPUTER_CAPABILITIES;
                const currentCaps = getCapsForPairing(p);
                return (
                  <div key={p.code} className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-mono text-[10px] font-semibold tracking-[0.22em] text-[#8B6DF0] uppercase">
                          UNITRIX Device Connection
                        </p>
                        <h3 className="text-lg font-bold text-[#1E2430] mt-0.5">
                          Connect a new device
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => void cancelPairingRequest(p.code).then(onRefresh)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full ux-glass-btn text-xs font-medium text-[#546072] hover:text-rose-600 transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel Pairing
                      </button>
                    </div>

                    {/* Clean centered 6-character code spotlight */}
                    <div className="ux-glass-tile p-6 text-center space-y-3">
                      <p className="text-xs text-[#768295] font-semibold uppercase tracking-[0.16em] font-mono">
                        Your pairing code
                      </p>
                      <button
                        type="button"
                        onClick={() => copyCode(p.code)}
                        title="Click to copy code"
                        className="inline-flex items-center gap-3 px-6 py-3 rounded-2xl bg-white/85 border border-white shadow-[inset_0_1px_2px_rgba(42,54,72,0.06),0_10px_24px_-14px_rgba(42,54,72,0.22)] hover:border-[#F28475] transition-colors cursor-pointer"
                      >
                        <span className="font-display text-3xl sm:text-5xl font-extrabold tracking-[0.26em] text-[#1E2430] pl-[0.26em] tabular-nums">
                          {p.code}
                        </span>
                        {copiedCode === p.code ? (
                          <Check className="w-5 h-5 text-[#2E8C68] shrink-0" />
                        ) : (
                          <Copy className="w-5 h-5 text-[#768295] shrink-0" />
                        )}
                      </button>
                      <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-mono">
                        <span className="text-[#546072] tabular-nums">
                          Expires in:{' '}
                          <span className="text-[#1E2430] font-bold">
                            {formatTimerMMSS(p.codeExpiresAt, now)}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-amber-700 font-semibold">
                          <span className="w-2 h-2 rounded-full bg-amber-500 hud-beacon" />
                          {p.agentConnected
                            ? `${p.agentInfo?.hostname || p.name} ready to approve`
                            : 'Waiting for authorization...'}
                        </span>
                      </div>
                    </div>

                    {p.agentConnected && p.agentInfo && (
                      <div className="space-y-3 pt-1">
                        <p className="text-xs text-[#1E2430]">
                          Approve <span className="font-semibold text-[#7B5CE6]">{p.agentInfo.hostname}</span> ({p.agentInfo.platform}) and choose its permissions:
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto olivier-scroll pr-1">
                          {capsList.map((c) => (
                            <label
                              key={c.id}
                              className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/60 border border-white/80 text-xs text-[#1E2430] cursor-pointer hover:border-[#8B6DF0]/50"
                            >
                              <input
                                type="checkbox"
                                checked={currentCaps.includes(c.id)}
                                onChange={() => toggleCap(p.code, c.id, currentCaps)}
                                className="accent-[#F28475] rounded"
                              />
                              <span className={c.sensitive ? 'text-amber-700 font-medium' : ''}>{c.label}</span>
                            </label>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleApprove(p)}
                          className="lg-coral-pill inline-flex items-center gap-2 px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          Approve &amp; Connect
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Companion Connectors Rack */}
        <div className="lg:col-span-5 ux-glass p-6 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-display text-sm font-bold text-[#1E2430] tracking-wide">
              How to Connect a Device
            </h3>
            <p className="text-xs text-[#546072] leading-relaxed">
              Generate a 6-character code, then enter it using the Companion Agent on your PC or Mobile Companion on your phone/tablet.
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onOpenMobileCompanion}
              className="w-full ux-glass-tile ux-tile-hover flex items-center justify-between px-4 py-3 cursor-pointer"
            >
              <div className="flex items-center gap-3 text-left">
                <span className="w-9 h-9 rounded-xl lg-tile-periwinkle flex items-center justify-center">
                  <Smartphone className="w-4 h-4 text-[#3B7CE0]" />
                </span>
                <div>
                  <div className="text-xs font-bold text-[#1E2430]">Phone, Tablet or Browser</div>
                  <div className="text-[11px] text-[#546072]">Open Mobile Companion &amp; enter code</div>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-[#768295]" />
            </button>

            <a
              href="/api/agents/windows"
              download="olivier-windows-agent.mjs"
              className="ux-glass-tile ux-tile-hover flex items-center justify-between px-4 py-3"
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl lg-tile-lavender flex items-center justify-center">
                  <Laptop className="w-4 h-4 text-[#7B5CE6]" />
                </span>
                <div>
                  <div className="text-xs font-bold text-[#1E2430]">Windows Companion Agent</div>
                  <div className="text-[11px] text-[#546072]">Auto-reconnect &amp; sandboxed workspace</div>
                </div>
              </div>
              <Download className="w-4 h-4 text-[#768295]" />
            </a>

            <a
              href="/api/agents/windows-launcher"
              download="start-windows-agent.bat"
              className="ux-glass-tile ux-tile-hover flex items-center justify-between px-4 py-3"
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl lg-tile-peach flex items-center justify-center">
                  <Terminal className="w-4 h-4 text-[#C2691C]" />
                </span>
                <div>
                  <div className="text-xs font-bold text-[#1E2430]">Windows 1-Click Launcher (.bat)</div>
                  <div className="text-[11px] text-[#546072]">Installs WebSocket client &amp; prompts code</div>
                </div>
              </div>
              <Download className="w-4 h-4 text-[#768295]" />
            </a>

            <a
              href="/api/agents/unix"
              download="olivier-unix-agent.mjs"
              className="ux-glass-tile ux-tile-hover flex items-center justify-between px-4 py-3"
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl lg-tile-mint flex items-center justify-center">
                  <Laptop className="w-4 h-4 text-[#2E8C68]" />
                </span>
                <div>
                  <div className="text-xs font-bold text-[#1E2430]">macOS / Linux Agent</div>
                  <div className="text-[11px] text-[#546072]">Outbound encrypted WSS · No open ports</div>
                </div>
              </div>
              <Download className="w-4 h-4 text-[#768295]" />
            </a>
          </div>
        </div>
      </div>

      {/* Connected & Authorized Devices Grid */}
      <section ref={deviceListRef} className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#8B6DF0]" />
            <h3 className="font-display text-sm font-bold tracking-wide text-[#1E2430] uppercase">
              Device Dashboard
            </h3>
          </div>
          <span className="font-mono text-[11px] text-[#546072]">
            {devices.length} total · {confirmedOnlineCount} confirmed online
          </span>
        </div>

        {devices.length === 0 ? (
          <div className="ux-glass p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-[#1E2430]">No devices connected yet</p>
            <p className="text-xs text-[#546072]">
              Click <span className="text-[#7B5CE6] font-semibold">Connect Device</span> above to create a 6-character pairing code.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {devices.map((dev) => {
              const isSessionActive =
                dev.status === 'connected' && Boolean(dev.expiresAt && dev.expiresAt > now);
              const isConfirmedOnline = isSessionActive && dev.online;
              const remainingMs = isSessionActive ? Math.max(0, (dev.expiresAt ?? 0) - now) : 0;
              const pct = isSessionActive ? Math.min(100, (remainingMs / SESSION_MAX_MS) * 100) : 0;

              const statusText = isConfirmedOnline
                ? 'Connected'
                : isSessionActive
                  ? 'Connecting...'
                  : dev.status === 'expired'
                    ? 'Disconnected (Expired)'
                    : 'Disconnected';

              return (
                <div key={dev.id} className="ux-glass hud-panel-hover p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl lg-tile-lavender flex items-center justify-center shrink-0">
                        <DeviceTypeIcon category={dev.category} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="text-base font-bold text-[#1E2430] truncate">{dev.name}</h4>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isConfirmedOnline
                                ? 'bg-[#48B88C] hud-beacon'
                                : isSessionActive
                                  ? 'bg-amber-500'
                                  : 'bg-slate-400/50'
                            }`}
                          />
                        </div>
                        <p className="text-xs text-[#546072] font-mono truncate">
                          {dev.category} · {dev.platform}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${
                          isConfirmedOnline
                            ? 'border-[#48B88C]/45 bg-[#48B88C]/15 text-[#2E8C68]'
                            : isSessionActive
                              ? 'border-amber-300 bg-amber-100/80 text-amber-800'
                              : 'border-white/80 bg-white/55 text-[#546072]'
                        }`}
                      >
                        {statusText}
                      </span>
                      <div>
                        <QualityBadge
                          quality={isConfirmedOnline ? dev.connectionQuality || 'good' : 'offline'}
                          latencyMs={isConfirmedOnline ? dev.latencyMs : undefined}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Meta Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[11px] font-mono">
                    <div className="ux-glass-tile px-3 py-2">
                      <div className="text-[#768295] text-[9px] uppercase">Last Active</div>
                      <div className="text-[#1E2430] font-semibold mt-0.5">
                        {formatRelativeTime(dev.lastSeenAt || dev.telemetry?.lastSeenAt || dev.pairedAt, now)}
                      </div>
                    </div>
                    <div className="ux-glass-tile px-3 py-2">
                      <div className="text-[#768295] text-[9px] uppercase">Session Left</div>
                      <div className="text-[#1E2430] font-semibold tabular-nums mt-0.5 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-[#7B5CE6]" />
                        {isSessionActive ? formatTimerHMS(dev.expiresAt, now) : '—'}
                      </div>
                    </div>
                    <div className="ux-glass-tile px-3 py-2 col-span-2 sm:col-span-1">
                      <div className="text-[#768295] text-[9px] uppercase">Security</div>
                      <div className={`font-semibold mt-0.5 ${isSessionActive ? 'text-[#2E8C68]' : 'text-[#546072]'}`}>
                        {isSessionActive ? 'Verified' : 'Revoked'}
                      </div>
                    </div>
                  </div>

                  {isSessionActive && (
                    <div className="h-1.5 w-full rounded-full bg-slate-900/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#F28475] via-[#8B6DF0] to-[#48B88C]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}

                  {isSessionActive && dev.telemetry && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono text-[#1E2430] font-semibold tabular-nums">
                      {typeof dev.telemetry.cpuPercent === 'number' && (
                        <span>
                          <span className="text-[#768295] font-normal">CPU </span>
                          {Math.round(dev.telemetry.cpuPercent)}%
                        </span>
                      )}
                      {typeof dev.telemetry.ramUsedPercent === 'number' && (
                        <span>
                          <span className="text-[#768295] font-normal">RAM </span>
                          {Math.round(dev.telemetry.ramUsedPercent)}%
                        </span>
                      )}
                      {typeof dev.telemetry.batteryPercent === 'number' && (
                        <span>
                          <span className="text-[#768295] font-normal">BAT </span>
                          {Math.round(dev.telemetry.batteryPercent)}%
                          {dev.telemetry.charging ? ' CHG' : ''}
                        </span>
                      )}
                      {dev.telemetry.screenSize && (
                        <span>
                          <span className="text-[#768295] font-normal">DISP </span>
                          {dev.telemetry.screenSize}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Quick Notify & Actions */}
                  <div className="pt-3 border-t border-white/70 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[#546072] truncate max-w-[210px]">
                      {dev.capabilities.length} permission(s) granted
                    </span>
                    <div className="flex items-center gap-2">
                      {isSessionActive && (
                        <button
                          type="button"
                          onClick={() => void handleDisconnect(dev.id, dev.name)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-100/80 border border-amber-300 text-amber-800 hover:bg-amber-200/80 text-xs font-semibold cursor-pointer"
                        >
                          <Unplug className="w-3.5 h-3.5" />
                          Disconnect
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRemove(dev.id, dev.name)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-100/80 border border-rose-300 text-rose-700 hover:bg-rose-200/80 text-xs font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Live Notification & Command Console (only when a device is active) */}
      {activeDevices.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-7 ux-glass p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#8B6DF0]" />
              <h3 className="font-display text-xs font-bold tracking-[0.16em] text-[#1E2430] uppercase">
                Send Authorized Command
              </h3>
            </div>
            <form onSubmit={handleRunCommand} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <select
                value={cmdDeviceId}
                onChange={(e) => setCmdDeviceId(e.target.value)}
                className="sm:col-span-4 px-3 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430]"
              >
                {activeDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select
                value={cmdAction}
                onChange={(e) => setCmdAction(e.target.value as DeviceCapability)}
                className="sm:col-span-3 px-3 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430]"
              >
                {(activeDevices.find((d) => d.id === cmdDeviceId)?.capabilities ?? []).map((cap) => (
                  <option key={cap} value={cap}>
                    {cap}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={cmdTarget}
                onChange={(e) => setCmdTarget(e.target.value)}
                placeholder="Target (app, URL, path)"
                className="sm:col-span-3 px-3 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430] placeholder:text-[#768295]/70"
              />
              <button
                type="submit"
                className="sm:col-span-2 lg-coral-pill inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Run
              </button>
            </form>
            {cmdOutput && (
              <pre className="p-3.5 rounded-xl bg-white/80 border border-white text-xs font-mono text-[#5D3FD3] overflow-x-auto max-h-52 olivier-scroll">
                {cmdOutput}
              </pre>
            )}
          </section>

          <section className="lg:col-span-5 ux-glass p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#3B7CE0]" />
              <h3 className="font-display text-xs font-bold tracking-[0.16em] text-[#1E2430] uppercase">
                Push Assistant Message
              </h3>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={notifyText}
                onChange={(e) => setNotifyText(e.target.value)}
                placeholder="Send a live alert to your device..."
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white/75 border border-white/90 text-sm text-[#1E2430] placeholder:text-[#768295]/70"
              />
              <button
                type="button"
                disabled={!notifyText.trim() || !cmdDeviceId}
                onClick={() => void handleSendNotification(cmdDeviceId)}
                className="ux-glass-btn px-4 py-2.5 rounded-xl text-xs font-semibold text-[#1E2430] cursor-pointer disabled:opacity-40"
              >
                Send
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Security Audit Log */}
      <section className="ux-glass p-5 space-y-3">
        <h3 className="font-display text-xs font-bold tracking-[0.16em] text-[#1E2430] uppercase">
          Security Activity Log
        </h3>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-[#546072]">
            No pairing or device events recorded in this session yet.
          </p>
        ) : (
          <div className="overflow-x-auto olivier-scroll">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-900/10 text-[#768295] font-mono uppercase text-[10px] tracking-[0.12em]">
                  <th className="py-2 pr-4 font-semibold">Time</th>
                  <th className="py-2 pr-4 font-semibold">Event</th>
                  <th className="py-2 pr-4 font-semibold">Device</th>
                  <th className="py-2 pr-4 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/8">
                {auditLogs.slice(0, 20).map((log) => (
                  <tr key={log.id} className="text-[#1E2430]">
                    <td className="py-2.5 pr-4 font-mono text-[#546072] whitespace-nowrap tabular-nums">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 pr-4 font-mono whitespace-nowrap">{log.action}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{log.deviceName || '—'}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap font-mono font-semibold text-[#7B5CE6]">
                      {log.outcome}
                    </td>
                    <td className="py-2.5 text-[#546072]">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
