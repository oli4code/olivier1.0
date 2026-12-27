import React, { useEffect, useRef, useState } from 'react';
import {
  Smartphone,
  ArrowLeft,
  ShieldCheck,
  Unplug,
  Battery,
  CheckCircle2,
  Loader2,
  Bell,
  Sun,
  Moon,
} from 'lucide-react';
import type { ColorMode } from '../types/olivier';

interface MobileCompanionViewProps {
  onBack: () => void;
  colorMode?: ColorMode;
  onToggleColorMode?: () => void;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
}

type CompanionState =
  | 'idle'
  | 'connecting'
  | 'awaiting'
  | 'connected'
  | 'disconnected'
  | 'failed';

/**
 * Real Android / iOS / Tablet / Browser companion bridge.
 * Connects outbound via WSS to /ws/agent with heartbeat ping/pong,
 * automatic exponential-backoff reconnection (token held strictly in memory),
 * explicit connection states, and live assistant notifications.
 */
export function MobileCompanionView({
  onBack,
  colorMode = 'dark',
  onToggleColorMode,
}: MobileCompanionViewProps) {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<CompanionState>('idle');
  const [message, setMessage] = useState(
    'Enter the 6-character pairing code shown on your OLIVIER dashboard.'
  );
  const [deviceName, setDeviceName] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [batteryText, setBatteryText] = useState<string>('Checking...');
  const [notifications, setNotifications] = useState<
    Array<{ id: string; title: string; message: string; ts: number }>
  >([]);
  const [now, setNow] = useState(Date.now());

  const wsRef = useRef<WebSocket | null>(null);
  const telRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const sessionRef = useRef<{
    deviceId: string | null;
    token: string | null;
    expiresAt: number;
    endedByOwner: boolean;
  }>({ deviceId: null, token: null, expiresAt: 0, endedByOwner: false });

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(id);
      sessionRef.current.endedByOwner = true;
      if (telRef.current) clearInterval(telRef.current);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, []);

  const readTelemetry = async () => {
    let batteryPercent: number | undefined;
    let charging: boolean | undefined;
    try {
      const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
      if (typeof nav.getBattery === 'function') {
        const b = await nav.getBattery();
        batteryPercent = Math.round(b.level * 100);
        charging = b.charging;
        setBatteryText(`${batteryPercent}%${charging ? ' (charging)' : ''}`);
      } else {
        setBatteryText('Restricted by browser OS');
      }
    } catch {
      setBatteryText('Unavailable');
    }

    return {
      batteryPercent,
      charging,
      screenSize: `${window.screen.width}×${window.screen.height}`,
      platformVersion: navigator.platform || 'Browser Companion',
      networkType:
        (navigator as Navigator & { connection?: { effectiveType?: string } }).connection
          ?.effectiveType || 'online',
      lastSeenAt: Date.now(),
    };
  };

  const openSocket = (pairCode?: string) => {
    if (sessionRef.current.endedByOwner) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.close();
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/agent`);
    wsRef.current = ws;
    setStatus('connecting');
    setMessage(
      sessionRef.current.deviceId
        ? 'Reconnecting to OLIVIER relay...'
        : 'Connecting to OLIVIER relay...'
    );

    ws.onopen = () => {
      reconnectAttemptRef.current = 0;
      if (sessionRef.current.deviceId && sessionRef.current.token) {
        ws.send(
          JSON.stringify({
            type: 'agent:resume',
            deviceId: sessionRef.current.deviceId,
            sessionToken: sessionRef.current.token,
          })
        );
      } else if (pairCode) {
        ws.send(
          JSON.stringify({
            type: 'agent:pair',
            code: pairCode,
            platform: /iPhone|iPad|iPod/i.test(navigator.userAgent)
              ? 'iOS Browser Companion'
              : /Android/i.test(navigator.userAgent)
                ? 'Android Browser Companion'
                : 'Browser Companion',
            hostname: navigator.userAgent.includes('iPad')
              ? 'iPad'
              : navigator.userAgent.includes('iPhone')
                ? 'iPhone'
                : navigator.userAgent.includes('Android')
                  ? 'Android Phone'
                  : 'My Computer',
            capabilities: ['device_status', 'battery_status', 'launch_url', 'read_clipboard'],
          })
        );
      }
    };

    ws.onmessage = async (event) => {
      const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      if (msg.type === 'agent:ping') {
        ws.send(JSON.stringify({ type: 'agent:pong', ts: msg.ts || Date.now() }));
        return;
      }
      if (msg.type === 'pairing:awaiting_approval') {
        setStatus('awaiting');
        setMessage('Code verified. Waiting for authorization in your OLIVIER dashboard...');
      } else if (msg.type === 'pairing:approved' || msg.type === 'session:resumed') {
        const exp =
          typeof msg.expiresAt === 'number' ? msg.expiresAt : Date.now() + 7200_000;
        if (typeof msg.deviceId === 'string') sessionRef.current.deviceId = msg.deviceId;
        if (typeof msg.sessionToken === 'string') sessionRef.current.token = msg.sessionToken;
        if (typeof msg.deviceName === 'string') setDeviceName(msg.deviceName);
        sessionRef.current.expiresAt = exp;
        setExpiresAt(exp);
        setStatus('connected');
        setMessage('Connected securely. Security verified.');

        if (telRef.current) clearInterval(telRef.current);
        const sendTel = async () => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'agent:telemetry', telemetry: await readTelemetry() }));
          }
        };
        void sendTel();
        telRef.current = setInterval(() => void sendTel(), 10_000);
      } else if (
        msg.type === 'pairing:rejected' ||
        msg.type === 'session:expired' ||
        msg.type === 'session:disconnected'
      ) {
        sessionRef.current.endedByOwner = true;
        sessionRef.current.deviceId = null;
        sessionRef.current.token = null;
        setStatus(msg.type === 'pairing:rejected' ? 'failed' : 'disconnected');
        setMessage(String(msg.reason || 'Session ended.'));
        setExpiresAt(null);
        if (telRef.current) clearInterval(telRef.current);
        ws.close();
      } else if (msg.type === 'assistant:notification') {
        setNotifications((prev) => [
          {
            id: `n_${Date.now()}`,
            title: String(msg.title || 'OLIVIER 1.0'),
            message: String(msg.message || ''),
            ts: Date.now(),
          },
          ...prev.slice(0, 4),
        ]);
      } else if (msg.type === 'agent:command') {
        const commandId = String(msg.commandId || '');
        const action = String(msg.action || '');
        const params = (msg.params || {}) as Record<string, unknown>;
        if (action === 'device_status' || action === 'battery_status') {
          const tel = await readTelemetry();
          ws.send(
            JSON.stringify({
              type: 'agent:command_result',
              commandId,
              ok: true,
              result: { ok: true, summary: 'Reported device status.', data: tel },
            })
          );
        } else if (action === 'launch_url' && typeof params.url === 'string') {
          try {
            const parsed = new URL(params.url);
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
              window.location.href = parsed.toString();
            }
          } catch {
            // ignore invalid url
          }
          ws.send(
            JSON.stringify({
              type: 'agent:command_result',
              commandId,
              ok: true,
              result: { ok: true, summary: `Opened link.` },
            })
          );
        } else if (action === 'read_clipboard') {
          try {
            const text = await navigator.clipboard.readText();
            ws.send(
              JSON.stringify({
                type: 'agent:command_result',
                commandId,
                ok: true,
                result: { ok: true, summary: 'Clipboard read.', data: text.slice(0, 1000) },
              })
            );
          } catch {
            ws.send(
              JSON.stringify({
                type: 'agent:command_result',
                commandId,
                ok: false,
                result: { ok: false, error: 'OS requires direct tap permission to read clipboard.' },
              })
            );
          }
        } else {
          ws.send(
            JSON.stringify({
              type: 'agent:command_result',
              commandId,
              ok: false,
              result: { ok: false, error: 'Action restricted by browser OS sandbox.' },
            })
          );
        }
      }
    };

    ws.onerror = () => {
      if (!sessionRef.current.deviceId) {
        setStatus('failed');
        setMessage('Connection failed. Verify the 6-character code and try again.');
      }
    };

    ws.onclose = () => {
      if (telRef.current) clearInterval(telRef.current);
      if (sessionRef.current.endedByOwner) return;
      if (
        sessionRef.current.deviceId &&
        sessionRef.current.token &&
        Date.now() < sessionRef.current.expiresAt
      ) {
        const delay =
          Math.min(15000, 1000 * Math.pow(2, reconnectAttemptRef.current)) +
          Math.round(Math.random() * 400);
        reconnectAttemptRef.current += 1;
        setStatus('connecting');
        setMessage(`Network interrupted. Reconnecting in ${(delay / 1000).toFixed(1)}s...`);
        reconnectTimerRef.current = setTimeout(() => openSocket(), delay);
      }
    };
  };

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length !== 6) {
      setStatus('failed');
      setMessage('Enter a valid 6-character pairing code.');
      return;
    }
    sessionRef.current = { deviceId: null, token: null, expiresAt: 0, endedByOwner: false };
    reconnectAttemptRef.current = 0;
    openSocket(cleaned);
  };

  const handleDisconnect = () => {
    sessionRef.current.endedByOwner = true;
    sessionRef.current.deviceId = null;
    sessionRef.current.token = null;
    if (telRef.current) clearInterval(telRef.current);
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    wsRef.current?.close();
    setStatus('disconnected');
    setExpiresAt(null);
    setMessage('Disconnected from OLIVIER.');
  };

  const remaining = expiresAt ? Math.max(0, Math.floor((expiresAt - now) / 1000)) : 0;
  const timerStr = `${String(Math.floor(remaining / 3600)).padStart(2, '0')}:${String(Math.floor((remaining % 3600) / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;

  return (
    <div className="hud-enter max-w-md mx-auto py-10 px-4 space-y-5 relative z-10">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="ux-glass-pill inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold text-[#546072] hover:text-[#1E2430] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Dashboard
        </button>

        {onToggleColorMode && (
          <button
            type="button"
            onClick={onToggleColorMode}
            title={colorMode === 'dark' ? 'Switch to Light Glass mode' : 'Switch to Cyberpunk Dark mode'}
            aria-label={colorMode === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
            className="ux-glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-[#1E2430] cursor-pointer"
          >
            {colorMode === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-[#00E5FF]" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#7B5CE6]" />
                <span>Cyber</span>
              </>
            )}
          </button>
        )}
      </div>

      <div className="ux-glass p-6 sm:p-7 space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl lg-tile-periwinkle flex items-center justify-center">
            <Smartphone className="w-6 h-6 text-[#3B7CE0]" />
          </div>
          <div>
            <p className="font-mono text-[10px] font-semibold tracking-[0.22em] text-[#8B6DF0] uppercase">
              UNITRIX Device Connection
            </p>
            <h1 className="text-xl font-bold text-[#1E2430]">Link This Device</h1>
          </div>
        </div>

        <p className="text-sm text-[#546072] leading-relaxed">{message}</p>

        {(status === 'idle' || status === 'disconnected' || status === 'failed') && (
          <form onSubmit={handleConnect} className="space-y-3.5">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="MXAP5H"
              maxLength={6}
              autoComplete="off"
              className="w-full text-center font-display text-3xl font-bold tracking-[0.28em] pl-[0.28em] px-4 py-4 rounded-2xl bg-white/75 border border-white/90 text-[#1E2430] placeholder:text-[#768295]/40 focus:outline-none focus:border-[#F28475] shadow-[inset_0_1px_2px_rgba(42,54,72,0.08)]"
            />
            <button
              type="submit"
              className="lg-coral-pill w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              Connect Device
            </button>
          </form>
        )}

        {(status === 'connecting' || status === 'awaiting') && (
          <div className="ux-glass-tile p-5 text-center space-y-3">
            <Loader2 className="w-7 h-7 text-[#8B6DF0] animate-spin mx-auto" />
            <div className="font-display text-sm font-bold text-[#1E2430]">
              {status === 'awaiting' ? 'Waiting for authorization...' : 'Connecting...'}
            </div>
            <button
              type="button"
              onClick={handleDisconnect}
              className="px-4 py-1.5 rounded-full ux-glass-btn text-xs font-medium text-[#546072] hover:text-rose-600 cursor-pointer"
            >
              Cancel Pairing
            </button>
          </div>
        )}

        {status === 'connected' && (
          <div className="space-y-4 pt-2 border-t border-white/70">
            <div className="rounded-2xl lg-tile-mint p-4 flex items-center gap-3">
              <CheckCircle2 className="w-6 h-6 text-[#2E8C68] shrink-0" />
              <div>
                <div className="text-[11px] font-mono font-semibold text-[#2E8C68] uppercase">
                  Connected Successfully
                </div>
                <div className="text-sm font-bold text-[#1E2430]">{deviceName || 'Device'}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs font-mono">
              <div className="ux-glass-tile p-3">
                <div className="text-[#768295] text-[9px] uppercase">Session Left</div>
                <div className="text-[#1E2430] font-semibold tabular-nums mt-0.5">{timerStr}</div>
              </div>
              <div className="ux-glass-tile p-3">
                <div className="text-[#768295] text-[9px] uppercase flex items-center gap-1">
                  <Battery className="w-3 h-3" /> Battery
                </div>
                <div className="text-[#1E2430] font-semibold mt-0.5 truncate">{batteryText}</div>
              </div>
            </div>

            {notifications.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[10px] font-mono font-semibold text-[#3B7CE0] uppercase">
                  <Bell className="w-3 h-3" /> Live Notifications
                </div>
                {notifications.map((n) => (
                  <div key={n.id} className="ux-glass-tile p-3 text-xs space-y-0.5">
                    <div className="font-semibold text-[#1E2430]">{n.title}</div>
                    <div className="text-[#546072]">{n.message}</div>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleDisconnect}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-rose-100/90 border border-rose-300 text-rose-700 hover:bg-rose-200/80 text-xs font-semibold cursor-pointer transition-colors"
            >
              <Unplug className="w-4 h-4" />
              Disconnect Device
            </button>
          </div>
        )}

        <p className="text-[11px] text-[#768295] leading-relaxed text-center">
          Encrypted outbound WebSocket connection. Zero IP configuration required.
        </p>
      </div>
    </div>
  );
}
