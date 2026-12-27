import { auth } from './firebase';
import type {
  BridgeDevice,
  ChatSource,
  DeviceCapability,
  DeviceCategory,
  PendingConfirmation,
  PendingPairing,
  AuditLogEntry,
  ThinkingDepth,
} from '../types/olivier';

export async function getAuthHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  try {
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

export async function getIdTokenOrEmpty(): Promise<string> {
  const user = auth.currentUser;
  if (!user) return '';
  try {
    return await user.getIdToken();
  } catch {
    return '';
  }
}

export interface StreamChatParams {
  prompt: string;
  mode?: 'voice' | 'intelligence' | 'research' | 'coding' | 'vision';
  enableSearch?: boolean;
  thinkingDepth?: ThinkingDepth;
  language?: string;
  personalityNotes?: string;
  userName?: string;
  memories?: Array<{ category: string; label: string; content: string }>;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  attachment?: {
    mimeType: string;
    data: string;
    name?: string;
  };
  onDelta: (chunk: string) => void;
  onStatus?: (state: 'EXECUTING' | 'THINKING') => void;
  onSources?: (sources: ChatSource[]) => void;
  onBridgeRefresh?: () => void;
  onError: (message: string) => void;
  onDone: () => void;
}

export async function streamOlivierChat(params: StreamChatParams): Promise<void> {
  const authHeader = await getAuthHeader();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader,
    },
    body: JSON.stringify({
      prompt: params.prompt,
      mode: params.mode ?? 'intelligence',
      enableSearch: params.enableSearch ?? false,
      thinkingDepth: params.thinkingDepth ?? 'low',
      language: params.language ?? 'en-US',
      personalityNotes: params.personalityNotes ?? '',
      userName: params.userName ?? '',
      memories: params.memories ?? [],
      history: params.history ?? [],
      attachment: params.attachment,
    }),
  });

  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    params.onError(errData.error || `Request failed (${res.status}).`);
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    params.onError('Streaming response unavailable.');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() ?? '';

    for (const block of lines) {
      const dataLine = block
        .split('\n')
        .find((l) => l.startsWith('data:'));
      if (!dataLine) continue;
      const rawJson = dataLine.slice(5).trim();
      if (!rawJson) continue;
      try {
        const evt = JSON.parse(rawJson) as {
          type: string;
          text?: string;
          state?: 'EXECUTING' | 'THINKING';
          sources?: ChatSource[];
          error?: string;
        };
        if (evt.type === 'delta' && evt.text) {
          params.onDelta(evt.text);
        } else if (evt.type === 'status' && evt.state) {
          params.onStatus?.(evt.state);
        } else if (evt.type === 'sources' && evt.sources) {
          params.onSources?.(evt.sources);
        } else if (evt.type === 'bridge_refresh') {
          params.onBridgeRefresh?.();
        } else if (evt.type === 'error') {
          params.onError(evt.error || 'AI service error.');
        } else if (evt.type === 'done') {
          params.onDone();
        }
      } catch {
        // skip malformed SSE event
      }
    }
  }
}

export async function synthesizeSpeech(
  text: string,
  voiceName: string,
  language: string
): Promise<{ audioBase64: string; mimeType: string }> {
  const authHeader = await getAuthHeader();
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify({ text, voiceName, language }),
  });
  const data = (await res.json()) as {
    audioBase64?: string;
    mimeType?: string;
    error?: string;
  };
  if (!res.ok || !data.audioBase64) {
    throw new Error(data.error || 'Voice synthesis failed.');
  }
  return { audioBase64: data.audioBase64, mimeType: data.mimeType || 'audio/wav' };
}

export interface BridgeStatePayload {
  devices: BridgeDevice[];
  pendingPairings: PendingPairing[];
  pendingConfirmations: PendingConfirmation[];
  auditLogs: AuditLogEntry[];
}

export async function fetchBridgeState(): Promise<BridgeStatePayload> {
  const authHeader = await getAuthHeader();
  const res = await fetch('/api/bridge/state', { headers: authHeader });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Unable to load device bridge state.');
  }
  return (await res.json()) as BridgeStatePayload;
}

export async function createPairingRequest(payload: {
  name?: string;
  category?: DeviceCategory;
  localIpHint?: string;
}): Promise<{ pairing: PendingPairing; relayUrl: string }> {
  const authHeader = await getAuthHeader();
  const res = await fetch('/api/bridge/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    pairing?: PendingPairing;
    relayUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.pairing) {
    throw new Error(data.error || 'Failed to generate pairing code.');
  }
  return { pairing: data.pairing, relayUrl: data.relayUrl || '' };
}

export async function approvePairingRequest(
  code: string,
  capabilities: DeviceCapability[]
) {
  const authHeader = await getAuthHeader();
  const res = await fetch('/api/bridge/pair/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify({ code, capabilities }),
  });
  const data = (await res.json()) as { device?: BridgeDevice; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to approve device.');
  }
  return data;
}

export async function cancelPairingRequest(code: string) {
  const authHeader = await getAuthHeader();
  await fetch(`/api/bridge/pair/${encodeURIComponent(code)}`, {
    method: 'DELETE',
    headers: authHeader,
  });
}

export async function disconnectBridgeDevice(deviceId: string) {
  const authHeader = await getAuthHeader();
  const res = await fetch(`/api/bridge/devices/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
    headers: authHeader,
  });
  if (!res.ok) {
    throw new Error('Failed to disconnect device.');
  }
}

export async function removeBridgeDevice(deviceId: string) {
  const authHeader = await getAuthHeader();
  const res = await fetch(`/api/bridge/devices/${encodeURIComponent(deviceId)}/remove`, {
    method: 'DELETE',
    headers: authHeader,
  });
  if (!res.ok) {
    throw new Error('Failed to remove device.');
  }
}

export async function sendDeviceNotification(
  deviceId: string,
  title: string,
  message: string,
  level: 'info' | 'success' | 'warning' = 'info'
) {
  const authHeader = await getAuthHeader();
  const res = await fetch('/api/bridge/devices/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify({ deviceId, title, message, level }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to send notification.');
  }
  return data;
}

export async function runDeviceAction(
  deviceId: string,
  action: DeviceCapability,
  params: Record<string, unknown> = {}
) {
  const authHeader = await getAuthHeader();
  const res = await fetch('/api/bridge/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify({ deviceId, action, params }),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error || 'Device action failed.'));
  }
  return data;
}

export async function resolveDeviceConfirmation(
  confirmationId: string,
  approved: boolean
) {
  const authHeader = await getAuthHeader();
  const res = await fetch('/api/bridge/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify({ confirmationId, approved }),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error || 'Confirmation request failed.'));
  }
  return data;
}
