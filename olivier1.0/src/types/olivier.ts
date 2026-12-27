export type ReactorState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'SPEAKING'
  | 'EXECUTING'
  | 'ERROR';

export type NavSection =
  | 'home'
  | 'intelligence'
  | 'voice'
  | 'memory'
  | 'bridge'
  | 'settings';

export type UxThemeId = 'violet' | 'cyan' | 'magenta';

export type ColorMode = 'light' | 'dark';

export type VoiceName =
  | 'Charon'
  | 'Puck'
  | 'Kore'
  | 'Fenrir'
  | 'Zephyr'
  | 'Orus'
  | 'Aoede';

export type ThinkingDepth = 'minimal' | 'low' | 'medium' | 'high';

export type DeviceCategory =
  | 'windows'
  | 'macos'
  | 'linux'
  | 'android'
  | 'ios'
  | 'tablet';

export type DeviceCapability =
  | 'device_status'
  | 'system_info'
  | 'list_files'
  | 'search_files'
  | 'open_app'
  | 'launch_url'
  | 'create_folder'
  | 'create_document'
  | 'rename_file'
  | 'copy_file'
  | 'move_file'
  | 'read_document'
  | 'take_screenshot'
  | 'media_control'
  | 'browser_task'
  | 'delete_path'
  | 'system_operation'
  | 'battery_status'
  | 'get_notifications'
  | 'camera_snapshot'
  | 'read_clipboard';

export interface UserPreferences {
  uid: string;
  displayName: string;
  email?: string;
  voiceName: VoiceName;
  speechSpeed: number;
  language: string;
  personalityNotes: string;
  thinkingDepth: ThinkingDepth;
  memoryEnabled: boolean;
  autoSpeak: boolean;
}

export interface ConversationMeta {
  id: string;
  ownerId: string;
  title: string;
  mode: 'voice' | 'intelligence' | 'research' | 'coding' | 'vision';
  messageCount: number;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface ChatSource {
  url: string;
  title?: string;
}

export interface ChatMessage {
  id: string;
  ownerId?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  channel: 'voice' | 'text' | 'vision' | 'device';
  attachmentName?: string;
  attachmentPreview?: string;
  sources?: ChatSource[];
  createdAt: number;
}

export type MemoryCategory =
  | 'preference'
  | 'context'
  | 'command'
  | 'device'
  | 'profile';

export interface MemoryItem {
  id: string;
  ownerId: string;
  category: MemoryCategory;
  label: string;
  content: string;
  createdAt?: number;
  updatedAt?: number;
}

export type ConnectionQuality = 'excellent' | 'good' | 'fair' | 'poor' | 'offline';

export interface BridgeDevice {
  id: string;
  name: string;
  category: DeviceCategory;
  platform: string;
  hostname?: string;
  localIp?: string;
  status: 'connected' | 'pending' | 'expired' | 'disconnected';
  capabilities: DeviceCapability[];
  pairedAt?: number;
  expiresAt?: number;
  lastSeenAt?: number;
  latencyMs?: number;
  connectionQuality?: ConnectionQuality;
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
  online: boolean;
}

export interface PendingPairing {
  code: string;
  deviceId: string;
  name: string;
  category: DeviceCategory;
  localIpHint?: string;
  createdAt: number;
  codeExpiresAt: number;
  agentConnected: boolean;
  agentInfo?: {
    platform: string;
    hostname: string;
    reportedIp?: string;
    requestedCapabilities: DeviceCapability[];
  };
}

export interface PendingConfirmation {
  id: string;
  deviceId: string;
  deviceName: string;
  action: DeviceCapability;
  params: Record<string, unknown>;
  reason: string;
  createdAt: number;
  expiresAt: number;
}

export interface AuditLogEntry {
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

export const COMPUTER_CAPABILITIES: {
  id: DeviceCapability;
  label: string;
  sensitive?: boolean;
}[] = [
  { id: 'device_status', label: 'Device status' },
  { id: 'system_info', label: 'System information' },
  { id: 'list_files', label: 'List permitted files' },
  { id: 'search_files', label: 'Search files' },
  { id: 'read_document', label: 'Read permitted documents' },
  { id: 'create_folder', label: 'Create folders' },
  { id: 'create_document', label: 'Create documents' },
  { id: 'rename_file', label: 'Rename files' },
  { id: 'copy_file', label: 'Copy files' },
  { id: 'move_file', label: 'Move files' },
  { id: 'open_app', label: 'Open approved apps' },
  { id: 'launch_url', label: 'Launch websites' },
  { id: 'media_control', label: 'Media playback control' },
  { id: 'browser_task', label: 'Approved browser tasks' },
  { id: 'take_screenshot', label: 'Capture screenshot', sensitive: true },
  { id: 'delete_path', label: 'Delete files/folders (confirm)', sensitive: true },
  { id: 'system_operation', label: 'System power/lock (confirm)', sensitive: true },
];

export const MOBILE_CAPABILITIES: {
  id: DeviceCapability;
  label: string;
  sensitive?: boolean;
}[] = [
  { id: 'device_status', label: 'Device information' },
  { id: 'battery_status', label: 'Battery status' },
  { id: 'open_app', label: 'Open supported apps' },
  { id: 'launch_url', label: 'Launch web links' },
  { id: 'media_control', label: 'Media controls' },
  { id: 'list_files', label: 'Authorized file access' },
  { id: 'read_clipboard', label: 'Read clipboard (gesture)', sensitive: true },
  { id: 'get_notifications', label: 'Authorized notifications', sensitive: true },
  { id: 'camera_snapshot', label: 'Camera snapshot (confirm)', sensitive: true },
];

export const VOICE_OPTIONS: {
  id: VoiceName;
  label: string;
  tone: string;
}[] = [
  { id: 'Charon', label: 'Charon', tone: 'Calm, deep, authoritative' },
  { id: 'Orus', label: 'Orus', tone: 'Measured, crisp, executive' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Warm, grounded, composed' },
  { id: 'Puck', label: 'Puck', tone: 'Bright, agile, conversational' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Balanced, clear, modern' },
  { id: 'Kore', label: 'Kore', tone: 'Poised, articulate, neutral' },
  { id: 'Aoede', label: 'Aoede', tone: 'Smooth, expressive, serene' },
];

export const SECRET_PATTERN =
  /(sk-[a-zA-Z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[a-zA-Z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|password\s*[:=]|api[_\s-]?key\s*[:=]|bearer\s+[a-zA-Z0-9._-]{20,}|secret\s*[:=])/i;
