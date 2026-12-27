import crypto from 'crypto';
import type { WebSocket } from 'ws';
import { z } from 'zod';

export const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
export const PAIRING_CODE_TTL_MS = 2 * 60 * 1000; // Strict 2-minute expiry
const CONFIRMATION_TTL_MS = 2 * 60 * 1000;
const COMMAND_TIMEOUT_MS = 18_000;
const MAX_AUDIT_LOGS_PER_USER = 100;
const HEARTBEAT_INTERVAL_MS = 15_000;
const HEARTBEAT_STALE_MS = 45_000;

// Brute-force protection for pairing-code verification over WebSocket
const MAX_PAIR_ATTEMPTS_PER_WINDOW = 6;
const PAIR_ATTEMPT_WINDOW_MS = 2 * 60 * 1000;
const PAIR_LOCKOUT_MS = 5 * 60 * 1000;

export const DeviceCategorySchema = z.enum([
  'windows',
  'macos',
  'linux',
  'android',
  'ios',
  'tablet',
]);
export type DeviceCategory = z.infer<typeof DeviceCategorySchema>;

export const CapabilitySchema = z.enum([
  'device_status',
  'system_info',
  'list_files',
  'search_files',
  'open_app',
  'launch_url',
  'create_folder',
  'create_document',
  'rename_file',
  'copy_file',
  'move_file',
  'read_document',
  'take_screenshot',
  'media_control',
  'browser_task',
  'delete_path',
  'system_operation',
  'battery_status',
  'get_notifications',
  'camera_snapshot',
  'read_clipboard',
]);
export type DeviceCapability = z.infer<typeof CapabilitySchema>;

export const DESTRUCTIVE_ACTIONS = new Set<DeviceCapability>([
  'delete_path',
  'system_operation',
  'camera_snapshot',
]);

export const PairingStartSchema = z.object({
  name: z.string().trim().min(1).max(80).optional().default('New Device'),
  category: DeviceCategorySchema.optional().default('windows'),
  localIpHint: z.string().trim().max(64).optional(),
});

export const PairingApproveSchema = z.object({
  code: z.string().trim().min(6).max(8),
  capabilities: z.array(CapabilitySchema).min(1).max(21),
});

export const ExecuteActionSchema = z.object({
  deviceId: z.string().trim().min(1).max(128),
  action: CapabilitySchema,
  params: z.record(z.string(), z.unknown()).optional().default({}),
});

export const DeviceNotificationSchema = z.object({
  deviceId: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(80),
  message: z.string().trim().min(1).max(500),
  level: z.enum(['info', 'success', 'warning']).optional().default('info'),
});

export function isValidLocalIpOrEmpty(ip?: string): boolean {
  if (!ip) return true;
  const ipv4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  const ipv6 = /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/;
  return ipv4.test(ip) || ipv6.test(ip);
}

export type ConnectionQuality = 'excellent' | 'good' | 'fair' | 'poor' | 'offline';

function computeConnectionQuality(online: boolean, latencyMs?: number): ConnectionQuality {
  if (!online) return 'offline';
  if (typeof latencyMs !== 'number') return 'good';
  if (latencyMs < 90) return 'excellent';
  if (latencyMs < 220) return 'good';
  if (latencyMs < 500) return 'fair';
  return 'poor';
}

interface PendingPairingInternal {
  code: string;
  deviceId: string;
  ownerId: string;
  name: string;
  category: DeviceCategory;
  localIpHint?: string;
  createdAt: number;
  codeExpiresAt: number;
  agentWs?: WebSocket;
  agentInfo?: {
    platform: string;
    hostname: string;
    reportedIp?: string;
    requestedCapabilities: DeviceCapability[];
  };
}

interface ActiveDeviceInternal {
  id: string;
  ownerId: string;
  name: string;
  category: DeviceCategory;
  platform: string;
  hostname?: string;
  localIp?: string;
  sessionTokenHash: string;
  status: 'connected' | 'expired' | 'disconnected';
  capabilities: DeviceCapability[];
  pairedAt: number;
  expiresAt: number;
  lastSeenAt: number;
  lastPingSentAt?: number;
  latencyMs?: number;
  ws?: WebSocket;
  telemetry?: {
    cpuPercent?: number;
    ramUsedPercent?: number;
    uptimeSeconds?: number;
    batteryPercent?: number;
    charging?: boolean;
    platformVersion?: string;
    networkType?: string;
    screenSize?: string;
    lastSeenAt: number;
  };
}

interface PendingConfirmationInternal {
  id: string;
  ownerId: string;
  deviceId: string;
  deviceName: string;
  action: DeviceCapability;
  params: Record<string, unknown>;
  reason: string;
  createdAt: number;
  expiresAt: number;
}

export interface AuditLogItem {
  id: string;
  action: string;
  deviceName?: string;
  outcome:
    | 'allowed'
    | 'denied'
    | 'expired'
    | 'confirmed'
    | 'cancelled'
    | 'paired'
    | 'disconnected';
  details: string;
  createdAt: number;
}

interface PendingCommand {
  resolve: (result: Record<string, unknown>) => void;
  timer: NodeJS.Timeout;
  ownerId: string;
  deviceId: string;
}

interface PairAttemptRecord {
  count: number;
  windowStart: number;
  lockedUntil: number;
}

function generatePairingCode(): string {
  // Unambiguous uppercase alphanumeric characters (excludes I, O, 0, 1)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function sanitizeActionParams(
  action: DeviceCapability,
  raw: Record<string, unknown>
): Record<string, unknown> {
  const str = (key: string, maxLen = 300): string | undefined => {
    const val = raw[key];
    return typeof val === 'string' ? val.trim().slice(0, maxLen) : undefined;
  };

  switch (action) {
    case 'launch_url': {
      const urlStr = str('url', 500) || str('target', 500) || '';
      if (!urlStr) throw new Error('A valid http/https URL is required.');
      const parsed = new URL(urlStr);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Only http and https URLs are permitted.');
      }
      return { url: parsed.toString() };
    }
    case 'open_app': {
      const app = (str('app', 64) || str('target', 64) || '').toLowerCase();
      if (!app || !/^[a-z0-9._ -]+$/i.test(app)) {
        throw new Error('Invalid application identifier.');
      }
      return { app };
    }
    case 'list_files':
    case 'search_files':
    case 'create_folder':
    case 'read_document':
    case 'delete_path': {
      const p = str('path', 260) || str('target', 260) || str('query', 120) || '';
      if (p.includes('\0') || p.includes('..')) {
        throw new Error('Path traversal sequences are blocked.');
      }
      if (action === 'search_files') {
        return { query: p || str('query', 120) || '' };
      }
      return { path: p || '.' };
    }
    case 'create_document': {
      const pathVal = str('path', 260) || str('name', 120) || str('target', 120) || '';
      const contentVal = str('content', 16000) || str('secondary', 16000) || '';
      if (!pathVal || pathVal.includes('\0') || pathVal.includes('..')) {
        throw new Error('A valid relative file name is required.');
      }
      return { path: pathVal, content: contentVal };
    }
    case 'rename_file':
    case 'copy_file':
    case 'move_file': {
      const source = str('source', 260) || str('path', 260) || str('target', 260) || '';
      const destination =
        str('destination', 260) || str('newName', 260) || str('secondary', 260) || '';
      if (
        !source ||
        !destination ||
        source.includes('..') ||
        destination.includes('..') ||
        source.includes('\0') ||
        destination.includes('\0')
      ) {
        throw new Error('Valid source and destination paths are required.');
      }
      return { source, destination };
    }
    case 'media_control': {
      const cmd = (str('command', 32) || str('target', 32) || 'play_pause').toLowerCase();
      const allowed = ['play_pause', 'next', 'previous', 'volume_up', 'volume_down', 'mute'];
      if (!allowed.includes(cmd)) {
        throw new Error(`Media command must be one of: ${allowed.join(', ')}`);
      }
      return { command: cmd };
    }
    case 'system_operation': {
      const op = (str('operation', 32) || str('target', 32) || 'lock').toLowerCase();
      const allowed = ['lock', 'sleep', 'restart', 'shutdown'];
      if (!allowed.includes(op)) {
        throw new Error(`System operation must be one of: ${allowed.join(', ')}`);
      }
      return { operation: op };
    }
    case 'browser_task': {
      const urlStr = str('url', 500) || str('target', 500) || '';
      const parsed = new URL(urlStr);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Only http/https browser tasks are permitted.');
      }
      return { url: parsed.toString() };
    }
    default:
      return {};
  }
}

export class DeviceBridgeManager {
  private pendingPairings = new Map<string, PendingPairingInternal>();
  private devices = new Map<string, ActiveDeviceInternal>();
  private confirmations = new Map<string, PendingConfirmationInternal>();
  private auditLogs = new Map<string, AuditLogItem[]>();
  private browserSockets = new Map<string, Set<WebSocket>>();
  private pendingCommands = new Map<string, PendingCommand>();
  private pairAttempts = new Map<string, PairAttemptRecord>();
  private sweepInterval: NodeJS.Timeout;
  private heartbeatInterval: NodeJS.Timeout;

  constructor() {
    this.sweepInterval = setInterval(() => this.sweepExpired(), 5_000);
    this.sweepInterval.unref?.();
    this.heartbeatInterval = setInterval(() => this.sendHeartbeats(), HEARTBEAT_INTERVAL_MS);
    this.heartbeatInterval.unref?.();
  }

  public destroy() {
    clearInterval(this.sweepInterval);
    clearInterval(this.heartbeatInterval);
  }

  private checkPairRateLimit(ipKey: string): { allowed: boolean; retryAfterSec?: number } {
    const now = Date.now();
    const rec = this.pairAttempts.get(ipKey);
    if (!rec) return { allowed: true };
    if (rec.lockedUntil > now) {
      return { allowed: false, retryAfterSec: Math.ceil((rec.lockedUntil - now) / 1000) };
    }
    if (now - rec.windowStart > PAIR_ATTEMPT_WINDOW_MS) {
      this.pairAttempts.delete(ipKey);
      return { allowed: true };
    }
    return { allowed: true };
  }

  private recordFailedPairAttempt(ipKey: string) {
    const now = Date.now();
    const existing = this.pairAttempts.get(ipKey);
    if (!existing || now - existing.windowStart > PAIR_ATTEMPT_WINDOW_MS) {
      this.pairAttempts.set(ipKey, { count: 1, windowStart: now, lockedUntil: 0 });
      return;
    }
    existing.count += 1;
    if (existing.count >= MAX_PAIR_ATTEMPTS_PER_WINDOW) {
      existing.lockedUntil = now + PAIR_LOCKOUT_MS;
    }
  }

  private clearFailedPairAttempts(ipKey: string) {
    this.pairAttempts.delete(ipKey);
  }

  private sendHeartbeats() {
    const now = Date.now();
    let changedOwners = new Set<string>();

    for (const device of this.devices.values()) {
      if (device.status !== 'connected' || !device.ws) continue;
      if (device.expiresAt <= now) {
        this.expireDevice(device.id);
        continue;
      }
      if (device.ws.readyState !== device.ws.OPEN) {
        device.ws = undefined;
        changedOwners.add(device.ownerId);
        continue;
      }
      // Terminate silently dropped sockets
      if (now - device.lastSeenAt > HEARTBEAT_STALE_MS) {
        try {
          device.ws.terminate();
        } catch {
          // ignore
        }
        device.ws = undefined;
        device.latencyMs = undefined;
        changedOwners.add(device.ownerId);
        continue;
      }
      try {
        device.lastPingSentAt = now;
        device.ws.send(JSON.stringify({ type: 'agent:ping', ts: now }));
      } catch {
        device.ws = undefined;
        changedOwners.add(device.ownerId);
      }
    }

    for (const ownerId of changedOwners) {
      this.broadcastToOwner(ownerId, {
        type: 'bridge:sync',
        state: this.getOwnerState(ownerId),
      });
    }
  }

  private addAudit(ownerId: string, item: Omit<AuditLogItem, 'id' | 'createdAt'>) {
    const entry: AuditLogItem = {
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      ...item,
    };
    const list = this.auditLogs.get(ownerId) ?? [];
    list.unshift(entry);
    if (list.length > MAX_AUDIT_LOGS_PER_USER) {
      list.length = MAX_AUDIT_LOGS_PER_USER;
    }
    this.auditLogs.set(ownerId, list);
    this.broadcastToOwner(ownerId, { type: 'audit:new', entry });
  }

  public registerBrowserSocket(ownerId: string, ws: WebSocket) {
    let set = this.browserSockets.get(ownerId);
    if (!set) {
      set = new Set();
      this.browserSockets.set(ownerId, set);
    }
    set.add(ws);
    ws.send(JSON.stringify({ type: 'bridge:sync', state: this.getOwnerState(ownerId) }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; ts?: number };
        if (msg.type === 'bridge:ping') {
          ws.send(JSON.stringify({ type: 'bridge:pong', ts: msg.ts || Date.now() }));
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      const current = this.browserSockets.get(ownerId);
      if (current) {
        current.delete(ws);
        if (current.size === 0) this.browserSockets.delete(ownerId);
      }
    });
  }

  private broadcastToOwner(ownerId: string, payload: unknown) {
    const set = this.browserSockets.get(ownerId);
    if (!set) return;
    const encoded = JSON.stringify(payload);
    for (const ws of set) {
      if (ws.readyState === ws.OPEN) {
        ws.send(encoded);
      }
    }
  }

  public getOwnerState(ownerId: string) {
    const now = Date.now();
    const devices = Array.from(this.devices.values())
      .filter((d) => d.ownerId === ownerId)
      .sort((a, b) => b.pairedAt - a.pairedAt)
      .map((d) => {
        const online = Boolean(
          d.ws && d.ws.readyState === d.ws.OPEN && d.status === 'connected' && d.expiresAt > now
        );
        return {
          id: d.id,
          name: d.name,
          category: d.category,
          platform: d.platform,
          hostname: d.hostname,
          localIp: d.status === 'connected' && d.expiresAt > now ? d.localIp : undefined,
          status: d.status === 'connected' && d.expiresAt <= now ? 'expired' : d.status,
          capabilities: d.capabilities,
          pairedAt: d.pairedAt,
          expiresAt: d.expiresAt,
          lastSeenAt: d.lastSeenAt,
          latencyMs: online ? d.latencyMs : undefined,
          connectionQuality: computeConnectionQuality(online, d.latencyMs),
          telemetry: d.telemetry,
          online,
        };
      });

    const pendingPairings = Array.from(this.pendingPairings.values())
      .filter((p) => p.ownerId === ownerId && p.codeExpiresAt > now)
      .map((p) => ({
        code: p.code,
        deviceId: p.deviceId,
        name: p.name,
        category: p.category,
        localIpHint: p.localIpHint,
        createdAt: p.createdAt,
        codeExpiresAt: p.codeExpiresAt,
        agentConnected: Boolean(p.agentWs && p.agentWs.readyState === p.agentWs.OPEN),
        agentInfo: p.agentInfo,
      }));

    const pendingConfirmations = Array.from(this.confirmations.values())
      .filter((c) => c.ownerId === ownerId && c.expiresAt > now)
      .map((c) => ({
        id: c.id,
        deviceId: c.deviceId,
        deviceName: c.deviceName,
        action: c.action,
        params: c.params,
        reason: c.reason,
        createdAt: c.createdAt,
        expiresAt: c.expiresAt,
      }));

    return {
      devices,
      pendingPairings,
      pendingConfirmations,
      auditLogs: this.auditLogs.get(ownerId) ?? [],
    };
  }

  public getPromptDeviceSummaries(ownerId: string) {
    const now = Date.now();
    return Array.from(this.devices.values())
      .filter((d) => d.ownerId === ownerId && d.status === 'connected' && d.expiresAt > now)
      .map((d) => ({
        id: d.id,
        name: d.name,
        category: d.category,
        platform: d.platform,
        online: Boolean(d.ws && d.ws.readyState === d.ws.OPEN),
        capabilities: d.capabilities,
        minutesRemaining: Math.max(0, Math.round((d.expiresAt - now) / 60_000)),
      }));
  }

  public startPairing(
    ownerId: string,
    input: { name?: string; category?: DeviceCategory; localIpHint?: string }
  ) {
    if (!isValidLocalIpOrEmpty(input.localIpHint)) {
      throw new Error('Local IP must be a valid IPv4 or IPv6 address.');
    }
    let code = generatePairingCode();
    while (this.pendingPairings.has(code)) {
      code = generatePairingCode();
    }
    const now = Date.now();
    const deviceName = (input.name || '').trim() || 'Connected Device';
    const category: DeviceCategory = input.category || 'windows';
    const record: PendingPairingInternal = {
      code,
      deviceId: `dev_${crypto.randomBytes(8).toString('hex')}`,
      ownerId,
      name: deviceName,
      category,
      localIpHint: input.localIpHint || undefined,
      createdAt: now,
      codeExpiresAt: now + PAIRING_CODE_TTL_MS,
    };
    this.pendingPairings.set(code, record);
    this.addAudit(ownerId, {
      action: 'PAIRING_CODE_CREATED',
      deviceName,
      outcome: 'allowed',
      details: `Single-use 2-minute pairing code generated for ${category} device.`,
    });
    this.broadcastToOwner(ownerId, { type: 'bridge:sync', state: this.getOwnerState(ownerId) });
    return {
      code: record.code,
      deviceId: record.deviceId,
      name: record.name,
      category: record.category,
      localIpHint: record.localIpHint,
      createdAt: record.createdAt,
      codeExpiresAt: record.codeExpiresAt,
      agentConnected: false,
    };
  }

  public cancelPairing(ownerId: string, code: string) {
    const normalized = code.trim().toUpperCase();
    const rec = this.pendingPairings.get(normalized);
    if (!rec || rec.ownerId !== ownerId) return false;
    try {
      rec.agentWs?.send(JSON.stringify({ type: 'pairing:rejected', reason: 'Pairing cancelled by owner.' }));
      rec.agentWs?.close(4003, 'Cancelled');
    } catch {
      // ignore close error
    }
    this.pendingPairings.delete(normalized);
    this.addAudit(ownerId, {
      action: 'PAIRING_CANCELLED',
      deviceName: rec.name,
      outcome: 'cancelled',
      details: 'Owner cancelled pending pairing request.',
    });
    this.broadcastToOwner(ownerId, { type: 'bridge:sync', state: this.getOwnerState(ownerId) });
    return true;
  }

  public sendNotification(
    ownerId: string,
    deviceId: string,
    payload: { title: string; message: string; level: 'info' | 'success' | 'warning' }
  ) {
    const device = this.devices.get(deviceId);
    if (!device || device.ownerId !== ownerId) {
      return { ok: false, error: 'Device not found.' };
    }
    if (!device.ws || device.ws.readyState !== device.ws.OPEN || device.status !== 'connected') {
      return { ok: false, error: 'Device is currently offline.' };
    }
    device.ws.send(
      JSON.stringify({
        type: 'assistant:notification',
        title: payload.title,
        message: payload.message,
        level: payload.level,
        ts: Date.now(),
      })
    );
    this.addAudit(ownerId, {
      action: 'DEVICE_NOTIFICATION',
      deviceName: device.name,
      outcome: 'allowed',
      details: `Sent notification: ${payload.title}`.slice(0, 260),
    });
    return { ok: true };
  }

  public handleAgentSocket(ws: WebSocket, remoteIp?: string) {
    const ipKey = (remoteIp || 'unknown').replace('::ffff:', '');
    let boundDeviceId: string | null = null;
    let boundOwnerId: string | null = null;
    let pendingCode: string | null = null;

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON payload.' }));
        return;
      }

      // Application-level heartbeat & RTT latency measurement
      if (msg.type === 'agent:pong' && boundDeviceId) {
        const device = this.devices.get(boundDeviceId);
        if (device && device.ws === ws) {
          const now = Date.now();
          device.lastSeenAt = now;
          const sentAt = typeof msg.ts === 'number' ? msg.ts : device.lastPingSentAt;
          if (typeof sentAt === 'number' && sentAt <= now) {
            device.latencyMs = Math.min(5000, Math.max(1, now - sentAt));
          }
          this.broadcastToOwner(device.ownerId, {
            type: 'bridge:sync',
            state: this.getOwnerState(device.ownerId),
          });
        }
        return;
      }

      if (msg.type === 'agent:ping') {
        if (boundDeviceId) {
          const device = this.devices.get(boundDeviceId);
          if (device && device.ws === ws) {
            device.lastSeenAt = Date.now();
          }
        }
        ws.send(JSON.stringify({ type: 'agent:pong', ts: msg.ts || Date.now() }));
        return;
      }

      if (msg.type === 'agent:pair') {
        const rl = this.checkPairRateLimit(ipKey);
        if (!rl.allowed) {
          ws.send(
            JSON.stringify({
              type: 'pairing:rejected',
              reason: `Too many invalid pairing attempts. Please try again in ${rl.retryAfterSec}s.`,
            })
          );
          ws.close(4029, 'Rate limited');
          return;
        }

        const code = String(msg.code || '')
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '');

        if (code.length !== 6) {
          this.recordFailedPairAttempt(ipKey);
          ws.send(
            JSON.stringify({
              type: 'pairing:rejected',
              reason: 'Pairing code must be exactly 6 characters.',
            })
          );
          ws.close(4001, 'Invalid pairing code');
          return;
        }

        const rec = this.pendingPairings.get(code);
        if (!rec || rec.codeExpiresAt <= Date.now()) {
          this.recordFailedPairAttempt(ipKey);
          if (rec && rec.codeExpiresAt <= Date.now()) {
            this.pendingPairings.delete(code);
          }
          ws.send(
            JSON.stringify({
              type: 'pairing:rejected',
              reason: 'Invalid or expired pairing code. Generate a fresh code on your dashboard.',
            })
          );
          ws.close(4001, 'Invalid pairing code');
          return;
        }

        // Prevent hijacking an already-attached pending code socket
        if (rec.agentWs && rec.agentWs !== ws && rec.agentWs.readyState === rec.agentWs.OPEN) {
          this.recordFailedPairAttempt(ipKey);
          ws.send(
            JSON.stringify({
              type: 'pairing:rejected',
              reason: 'This pairing code is already awaiting authorization by another device.',
            })
          );
          ws.close(4009, 'Code already in use');
          return;
        }

        this.clearFailedPairAttempts(ipKey);

        const platform = String(msg.platform || rec.category).slice(0, 60);
        const hostname = String(msg.hostname || rec.name).slice(0, 80);
        const reportedIpRaw = typeof msg.localIp === 'string' ? msg.localIp.trim() : undefined;
        const reportedIp = isValidLocalIpOrEmpty(reportedIpRaw) ? reportedIpRaw : undefined;
        const reqCapsRaw = Array.isArray(msg.capabilities) ? msg.capabilities : [];
        const requestedCapabilities: DeviceCapability[] = [];
        for (const c of reqCapsRaw) {
          const parsed = CapabilitySchema.safeParse(c);
          if (parsed.success && !requestedCapabilities.includes(parsed.data)) {
            requestedCapabilities.push(parsed.data);
          }
        }
        if (requestedCapabilities.length === 0) {
          requestedCapabilities.push('device_status');
        }

        // Adopt device name reported by the connecting device when the host used the default placeholder
        if (rec.name === 'Connected Device' || rec.name === 'New Device') {
          rec.name = hostname;
        }

        pendingCode = code;
        rec.agentWs = ws;
        rec.agentInfo = {
          platform,
          hostname,
          reportedIp: reportedIp || rec.localIpHint,
          requestedCapabilities,
        };

        ws.send(
          JSON.stringify({
            type: 'pairing:awaiting_approval',
            deviceName: rec.name,
            message: 'Code verified. Waiting for authorization in your OLIVIER dashboard...',
          })
        );
        this.addAudit(rec.ownerId, {
          action: 'PAIRING_AUTH_REQUEST',
          deviceName: rec.name,
          outcome: 'allowed',
          details: `${hostname} (${platform}) verified the 6-character code and is awaiting approval.`,
        });
        this.broadcastToOwner(rec.ownerId, {
          type: 'bridge:sync',
          state: this.getOwnerState(rec.ownerId),
        });
        return;
      }

      if (msg.type === 'agent:resume') {
        const deviceId = String(msg.deviceId || '');
        const token = String(msg.sessionToken || '');
        const device = this.devices.get(deviceId);
        if (
          !device ||
          device.status !== 'connected' ||
          device.expiresAt <= Date.now() ||
          !timingSafeHexEqual(hashToken(token), device.sessionTokenHash)
        ) {
          ws.send(
            JSON.stringify({
              type: 'session:expired',
              reason: 'Session expired or revoked. Please pair again with a new 6-character code.',
            })
          );
          ws.close(4002, 'Session invalid');
          return;
        }
        // Replace old socket if reconnecting
        if (device.ws && device.ws !== ws) {
          try {
            device.ws.close(4000, 'Replaced by reconnect');
          } catch {
            // ignore
          }
        }
        device.ws = ws;
        device.lastSeenAt = Date.now();
        boundDeviceId = device.id;
        boundOwnerId = device.ownerId;
        ws.send(
          JSON.stringify({
            type: 'session:resumed',
            deviceId: device.id,
            deviceName: device.name,
            expiresAt: device.expiresAt,
          })
        );
        this.addAudit(device.ownerId, {
          action: 'DEVICE_RECONNECTED',
          deviceName: device.name,
          outcome: 'allowed',
          details: 'Authorized device reconnected seamlessly via verified session.',
        });
        this.broadcastToOwner(device.ownerId, {
          type: 'bridge:sync',
          state: this.getOwnerState(device.ownerId),
        });
        return;
      }

      if (msg.type === 'agent:telemetry' && boundDeviceId) {
        const device = this.devices.get(boundDeviceId);
        if (!device || device.status !== 'connected' || device.expiresAt <= Date.now()) {
          this.expireDevice(boundDeviceId);
          return;
        }
        const now = Date.now();
        device.lastSeenAt = now;
        const t = (msg.telemetry || {}) as Record<string, unknown>;
        device.telemetry = {
          cpuPercent: typeof t.cpuPercent === 'number' ? Math.max(0, Math.min(100, t.cpuPercent)) : device.telemetry?.cpuPercent,
          ramUsedPercent: typeof t.ramUsedPercent === 'number' ? Math.max(0, Math.min(100, t.ramUsedPercent)) : device.telemetry?.ramUsedPercent,
          uptimeSeconds: typeof t.uptimeSeconds === 'number' ? Math.max(0, t.uptimeSeconds) : device.telemetry?.uptimeSeconds,
          batteryPercent: typeof t.batteryPercent === 'number' ? Math.max(0, Math.min(100, t.batteryPercent)) : device.telemetry?.batteryPercent,
          charging: typeof t.charging === 'boolean' ? t.charging : device.telemetry?.charging,
          platformVersion: typeof t.platformVersion === 'string' ? t.platformVersion.slice(0, 60) : device.telemetry?.platformVersion,
          networkType: typeof t.networkType === 'string' ? t.networkType.slice(0, 32) : device.telemetry?.networkType,
          screenSize: typeof t.screenSize === 'string' ? t.screenSize.slice(0, 32) : device.telemetry?.screenSize,
          lastSeenAt: now,
        };
        this.broadcastToOwner(device.ownerId, {
          type: 'bridge:sync',
          state: this.getOwnerState(device.ownerId),
        });
        return;
      }

      if (msg.type === 'agent:command_result') {
        const cmdId = String(msg.commandId || '');
        const pending = this.pendingCommands.get(cmdId);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pendingCommands.delete(cmdId);
        const resultObj =
          msg.result && typeof msg.result === 'object'
            ? (msg.result as Record<string, unknown>)
            : { ok: Boolean(msg.ok), data: msg.result };
        pending.resolve(resultObj);
      }
    });

    ws.on('close', () => {
      if (pendingCode) {
        const rec = this.pendingPairings.get(pendingCode);
        if (rec && rec.agentWs === ws) {
          rec.agentWs = undefined;
          this.broadcastToOwner(rec.ownerId, {
            type: 'bridge:sync',
            state: this.getOwnerState(rec.ownerId),
          });
        }
      }
      if (boundDeviceId) {
        const device = this.devices.get(boundDeviceId);
        if (device && device.ws === ws) {
          device.ws = undefined;
          device.latencyMs = undefined;
          if (boundOwnerId) {
            this.broadcastToOwner(boundOwnerId, {
              type: 'bridge:sync',
              state: this.getOwnerState(boundOwnerId),
            });
          }
        }
      }
    });
  }

  public approvePairing(
    ownerId: string,
    code: string,
    approvedCapabilities: DeviceCapability[]
  ) {
    const normalized = code.trim().toUpperCase();
    const rec = this.pendingPairings.get(normalized);
    if (!rec || rec.ownerId !== ownerId) {
      throw new Error('Pairing request not found.');
    }
    if (rec.codeExpiresAt <= Date.now()) {
      this.pendingPairings.delete(normalized);
      throw new Error('Pairing code has expired. Generate a new code.');
    }
    if (!rec.agentWs || rec.agentWs.readyState !== rec.agentWs.OPEN || !rec.agentInfo) {
      throw new Error('Waiting for the other device to enter this pairing code first.');
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const expiresAt = now + TWO_HOURS_MS;

    const device: ActiveDeviceInternal = {
      id: rec.deviceId,
      ownerId,
      name: rec.name,
      category: rec.category,
      platform: rec.agentInfo.platform,
      hostname: rec.agentInfo.hostname,
      localIp: rec.agentInfo.reportedIp || rec.localIpHint,
      sessionTokenHash: hashToken(sessionToken),
      status: 'connected',
      capabilities: approvedCapabilities,
      pairedAt: now,
      expiresAt,
      lastSeenAt: now,
      latencyMs: undefined,
      ws: rec.agentWs,
      telemetry: { lastSeenAt: now },
    };

    // Single-use code is deleted immediately upon verification & approval
    this.pendingPairings.delete(normalized);
    this.devices.set(device.id, device);

    // Notify companion agent with scoped session token over WSS
    device.ws?.send(
      JSON.stringify({
        type: 'pairing:approved',
        deviceId: device.id,
        deviceName: device.name,
        sessionToken,
        expiresAt,
        capabilities: approvedCapabilities,
      })
    );

    this.addAudit(ownerId, {
      action: 'DEVICE_PAIRED',
      deviceName: device.name,
      outcome: 'paired',
      details: `Connected and authorized with ${approvedCapabilities.length} capability permissions (2h session).`,
    });
    this.broadcastToOwner(ownerId, { type: 'bridge:sync', state: this.getOwnerState(ownerId) });
    return {
      id: device.id,
      deviceId: device.id,
      name: device.name,
      category: device.category,
      platform: device.platform,
      status: device.status,
      capabilities: device.capabilities,
      pairedAt: device.pairedAt,
      expiresAt: device.expiresAt,
      lastSeenAt: device.lastSeenAt,
      online: true,
      connectionQuality: 'good' as ConnectionQuality,
    };
  }

  public disconnectDevice(ownerId: string, deviceId: string, reason = 'Disconnected by owner.') {
    const device = this.devices.get(deviceId);
    if (!device || device.ownerId !== ownerId) return false;
    this.revokeDeviceInternal(device, 'disconnected', reason);
    return true;
  }

  public removeDevice(ownerId: string, deviceId: string) {
    const device = this.devices.get(deviceId);
    if (!device || device.ownerId !== ownerId) return false;
    if (device.status === 'connected') {
      this.revokeDeviceInternal(device, 'disconnected', 'Device removed and revoked by owner.');
    }
    this.devices.delete(deviceId);
    this.addAudit(ownerId, {
      action: 'DEVICE_REMOVED',
      deviceName: device.name,
      outcome: 'disconnected',
      details: 'Device permanently removed from authorized registry.',
    });
    this.broadcastToOwner(ownerId, {
      type: 'bridge:sync',
      state: this.getOwnerState(ownerId),
    });
    return true;
  }

  private expireDevice(deviceId: string) {
    const device = this.devices.get(deviceId);
    if (!device || device.status !== 'connected') return;
    this.revokeDeviceInternal(
      device,
      'expired',
      'Two-hour security session expired automatically. Token revoked.'
    );
  }

  private revokeDeviceInternal(
    device: ActiveDeviceInternal,
    status: 'expired' | 'disconnected',
    reason: string
  ) {
    device.status = status;
    device.sessionTokenHash = '';
    device.localIp = undefined;
    device.latencyMs = undefined;
    if (device.ws) {
      try {
        device.ws.send(JSON.stringify({ type: `session:${status}`, reason }));
        device.ws.close(status === 'expired' ? 4004 : 4005, status);
      } catch {
        // ignore close errors
      }
      device.ws = undefined;
    }

    for (const [confId, conf] of this.confirmations.entries()) {
      if (conf.deviceId === device.id) {
        this.confirmations.delete(confId);
      }
    }

    this.addAudit(device.ownerId, {
      action: status === 'expired' ? 'SESSION_EXPIRED' : 'DEVICE_DISCONNECTED',
      deviceName: device.name,
      outcome: status,
      details: reason,
    });
    this.broadcastToOwner(device.ownerId, {
      type: 'bridge:sync',
      state: this.getOwnerState(device.ownerId),
    });
  }

  public async executeAction(
    ownerId: string,
    deviceId: string,
    action: DeviceCapability,
    rawParams: Record<string, unknown> = {},
    bypassConfirmation = false
  ): Promise<Record<string, unknown>> {
    const device = this.devices.get(deviceId);
    if (!device || device.ownerId !== ownerId) {
      return { ok: false, error: 'Device not found or access denied.' };
    }
    if (device.status !== 'connected' || device.expiresAt <= Date.now()) {
      this.expireDevice(deviceId);
      return {
        ok: false,
        error: 'Device session has expired. Please re-pair the device in Device Bridge.',
      };
    }
    if (!device.capabilities.includes(action)) {
      this.addAudit(ownerId, {
        action: `DENIED_${action.toUpperCase()}`,
        deviceName: device.name,
        outcome: 'denied',
        details: `Action "${action}" is not permitted by this device's current authorization.`,
      });
      return {
        ok: false,
        error: `Permission denied: "${action}" is not enabled for ${device.name}.`,
      };
    }

    let params: Record<string, unknown>;
    try {
      params = sanitizeActionParams(action, rawParams);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid action parameters.',
      };
    }

    if (DESTRUCTIVE_ACTIONS.has(action) && !bypassConfirmation) {
      const confId = `conf_${crypto.randomBytes(6).toString('hex')}`;
      const reasonMap: Record<string, string> = {
        delete_path: `Permanently delete "${String(params.path || 'target')}" on ${device.name}`,
        system_operation: `Run "${String(params.operation || 'lock')}" operation on ${device.name}`,
        camera_snapshot: `Capture a single camera image on ${device.name}`,
      };
      const conf: PendingConfirmationInternal = {
        id: confId,
        ownerId,
        deviceId: device.id,
        deviceName: device.name,
        action,
        params,
        reason: reasonMap[action] || `Execute sensitive action ${action} on ${device.name}`,
        createdAt: Date.now(),
        expiresAt: Date.now() + CONFIRMATION_TTL_MS,
      };
      this.confirmations.set(confId, conf);
      this.broadcastToOwner(ownerId, {
        type: 'bridge:sync',
        state: this.getOwnerState(ownerId),
      });
      return {
        ok: true,
        requiresConfirmation: true,
        confirmationId: confId,
        message: `Confirmation required: ${conf.reason}. Please approve or deny in the confirmation prompt.`,
      };
    }

    if (!device.ws || device.ws.readyState !== device.ws.OPEN) {
      return {
        ok: false,
        error: `${device.name} is currently offline.`,
      };
    }

    const commandId = `cmd_${crypto.randomBytes(8).toString('hex')}`;
    const resultPromise = new Promise<Record<string, unknown>>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingCommands.delete(commandId);
        resolve({ ok: false, error: `${device.name} did not respond in time.` });
      }, COMMAND_TIMEOUT_MS);
      this.pendingCommands.set(commandId, {
        resolve,
        timer,
        ownerId,
        deviceId: device.id,
      });
    });

    device.ws.send(
      JSON.stringify({
        type: 'agent:command',
        commandId,
        action,
        params,
      })
    );

    const result = await resultPromise;
    this.addAudit(ownerId, {
      action: action.toUpperCase(),
      deviceName: device.name,
      outcome: result.ok === false ? 'denied' : bypassConfirmation ? 'confirmed' : 'allowed',
      details:
        typeof result.summary === 'string'
          ? result.summary.slice(0, 260)
          : typeof result.error === 'string'
            ? result.error.slice(0, 260)
            : `Executed ${action} on ${device.name}.`,
    });
    return result;
  }

  public async resolveConfirmation(
    ownerId: string,
    confirmationId: string,
    approved: boolean
  ) {
    const conf = this.confirmations.get(confirmationId);
    if (!conf || conf.ownerId !== ownerId) {
      throw new Error('Confirmation request not found or expired.');
    }
    this.confirmations.delete(confirmationId);
    this.broadcastToOwner(ownerId, { type: 'bridge:sync', state: this.getOwnerState(ownerId) });

    if (!approved || conf.expiresAt <= Date.now()) {
      this.addAudit(ownerId, {
        action: `CANCELLED_${conf.action.toUpperCase()}`,
        deviceName: conf.deviceName,
        outcome: 'cancelled',
        details: `Owner declined sensitive action: ${conf.reason}.`,
      });
      return { ok: true, cancelled: true, message: 'Action cancelled by owner.' };
    }

    return this.executeAction(ownerId, conf.deviceId, conf.action, conf.params, true);
  }

  private sweepExpired() {
    const now = Date.now();
    for (const [code, rec] of this.pendingPairings.entries()) {
      if (rec.codeExpiresAt <= now) {
        try {
          rec.agentWs?.send(JSON.stringify({ type: 'pairing:rejected', reason: 'Pairing code expired.' }));
          rec.agentWs?.close(4001, 'Expired');
        } catch {
          // ignore
        }
        this.pendingPairings.delete(code);
        this.addAudit(rec.ownerId, {
          action: 'PAIRING_EXPIRED',
          deviceName: rec.name,
          outcome: 'expired',
          details: 'Unused 2-minute pairing code expired automatically.',
        });
        this.broadcastToOwner(rec.ownerId, {
          type: 'bridge:sync',
          state: this.getOwnerState(rec.ownerId),
        });
      }
    }
    for (const [deviceId, device] of this.devices.entries()) {
      if (device.status === 'connected' && device.expiresAt <= now) {
        this.expireDevice(deviceId);
      }
    }
    for (const [confId, conf] of this.confirmations.entries()) {
      if (conf.expiresAt <= now) {
        this.confirmations.delete(confId);
        this.broadcastToOwner(conf.ownerId, {
          type: 'bridge:sync',
          state: this.getOwnerState(conf.ownerId),
        });
      }
    }
    for (const [ipKey, rec] of this.pairAttempts.entries()) {
      if (rec.lockedUntil < now && now - rec.windowStart > PAIR_ATTEMPT_WINDOW_MS) {
        this.pairAttempts.delete(ipKey);
      }
    }
  }
}

export const deviceBridge = new DeviceBridgeManager();
