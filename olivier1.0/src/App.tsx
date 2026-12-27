import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  increment,
} from 'firebase/firestore';
import {
  LayoutDashboard,
  MessageSquare,
  Mic,
  Brain,
  Wrench,
  Settings,
  Bell,
  Minus,
  Square,
  X,
  BadgeCheck,
  Sparkles,
  LogIn,
  ChevronRight,
  Sun,
  Moon,
} from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  fetchBridgeState,
  getIdTokenOrEmpty,
  resolveDeviceConfirmation,
  streamOlivierChat,
  synthesizeSpeech,
} from './lib/api';
import { MicCapture, PcmPlaybackQueue } from './lib/pcmAudio';
import { HomeView } from './components/HomeView';
import { DeviceBridgeView } from './components/DeviceBridgeView';
import { IntelligenceView } from './components/IntelligenceView';
import { MemoryView } from './components/MemoryView';
import { SettingsView } from './components/SettingsView';
import { MobileCompanionView } from './components/MobileCompanionView';
import { ActionConfirmModal } from './components/ActionConfirmModal';
import { LandingPage3D } from './components/LandingPage3D';
import { VoiceView } from './components/VoiceView';
import type {
  AuditLogEntry,
  BridgeDevice,
  ChatMessage,
  ColorMode,
  ConversationMeta,
  MemoryCategory,
  MemoryItem,
  NavSection,
  PendingConfirmation,
  PendingPairing,
  ReactorState,
  UserPreferences,
  UxThemeId,
  VoiceName,
} from './types/olivier';

const DEFAULT_PREFS: UserPreferences = {
  uid: 'guest',
  displayName: '',
  voiceName: 'Charon',
  speechSpeed: 1.0,
  language: 'en-US',
  personalityNotes: '',
  thinkingDepth: 'low',
  memoryEnabled: true,
  autoSpeak: false,
};

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'intelligence', label: 'Assistant', icon: MessageSquare },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'bridge', label: 'Tools', icon: Wrench },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const GUEST_CHAT_KEY = 'olivier_guest_chat_v1';
const THEME_KEY = 'olivier_ux_theme_v1';
const COLOR_MODE_KEY = 'olivier_color_mode_v1';
const THEME_ORDER: UxThemeId[] = ['violet', 'cyan', 'magenta'];

export default function App() {
  const [section, setSection] = useState<NavSection>('home');
  const [showLanding, setShowLanding] = useState(true);
  const [colorMode, setColorMode] = useState<ColorMode>(() => {
    try {
      const saved = window.localStorage.getItem(COLOR_MODE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });
  const [theme, setTheme] = useState<UxThemeId>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'violet' || saved === 'cyan' || saved === 'magenta') return saved;
    } catch {
      // ignore
    }
    return 'violet';
  });
  const [browserOnline, setBrowserOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [topClock, setTopClock] = useState(() => new Date());
  const [notifOpen, setNotifOpen] = useState(false);
  const [compactSidebar, setCompactSidebar] = useState(false);

  const [mobileMode, setMobileMode] = useState(() =>
    typeof window !== 'undefined' && window.location.hash === '#/mobile'
  );
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFS);

  // Cloud-synced state (with localStorage fallback for guest chat history)
  const [conversations, setConversations] = useState<ConversationMeta[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const raw = window.localStorage.getItem(GUEST_CHAT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatMessage[];
        if (Array.isArray(parsed)) return parsed.slice(-40);
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [memories, setMemories] = useState<MemoryItem[]>([]);

  // Device Bridge live state
  const [devices, setDevices] = useState<BridgeDevice[]>([]);
  const [pendingPairings, setPendingPairings] = useState<PendingPairing[]>([]);
  const [pendingConfirmations, setPendingConfirmations] = useState<PendingConfirmation[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [bridgeStatus, setBridgeStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'failed'>('disconnected');
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Voice & Reactor live state
  const [reactorState, setReactorState] = useState<ReactorState>('IDLE');
  const [liveActive, setLiveActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState({ user: '', assistant: '' });

  // Audio & mouse refs (no React re-renders per frame!)
  const levelsRef = useRef<Float32Array>(new Float32Array(32));
  const amplitudeRef = useRef<number>(0);
  const mouseRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const micRef = useRef<MicCapture | null>(null);
  const playbackRef = useRef<PcmPlaybackQueue | null>(null);
  const liveWsRef = useRef<WebSocket | null>(null);
  const bridgeWsRef = useRef<WebSocket | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const liveSpeakingRef = useRef(false);
  const liveTranscriptRef = useRef({ user: '', assistant: '' });

  // Apply custom accent theme attribute on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-ux-theme', theme);
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Apply Cyberpunk Dark / Liquid Glass Light mode on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-color-mode', colorMode);
    root.classList.toggle('dark', colorMode === 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', colorMode === 'dark' ? '#05030C' : '#C7D0DC');
    }
    try {
      window.localStorage.setItem(COLOR_MODE_KEY, colorMode);
    } catch {
      // ignore
    }
  }, [colorMode]);

  // Persist guest chat history in localStorage
  useEffect(() => {
    if (user) return;
    try {
      const compact = messages.slice(-40).map((m) => ({
        ...m,
        attachmentPreview: undefined,
      }));
      window.localStorage.setItem(GUEST_CHAT_KEY, JSON.stringify(compact));
    } catch {
      // ignore
    }
  }, [messages, user]);

  // Live header clock + online status + mouse parallax tracking
  useEffect(() => {
    const id = window.setInterval(() => setTopClock(new Date()), 1000);
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    const onMove = (e: MouseEvent) => {
      mouseRef.current = {
        x: Math.max(0, Math.min(1, e.clientX / Math.max(1, window.innerWidth))),
        y: Math.max(0, Math.min(1, e.clientY / Math.max(1, window.innerHeight))),
      };
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('mousemove', onMove);
    };
  }, []);

  // Startup Firestore connection check
  useEffect(() => {
    void testConnection();
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setPrefs(DEFAULT_PREFS);
        setConversations([]);
        setActiveConvId(null);
        setMemories([]);
        setDevices([]);
        setPendingPairings([]);
        setPendingConfirmations([]);
        setAuditLogs([]);
      }
    });
    return unsub;
  }, []);

  // Sync audio playback rate when user changes speech speed
  useEffect(() => {
    playbackRef.current?.setPlaybackRate(prefs.speechSpeed);
  }, [prefs.speechSpeed]);

  // Real-time 60fps FFT level bridge for Reactor & Waveform
  useEffect(() => {
    let rafId = 0;
    const tempMic = new Float32Array(32);
    const tempOut = new Float32Array(32);

    const tick = () => {
      const outAmp = playbackRef.current?.getFrequencyLevels(tempOut) ?? 0;
      const micAmp = micRef.current?.getFrequencyLevels(tempMic) ?? 0;
      const useOut = outAmp > 0.015;
      const target = useOut ? tempOut : tempMic;
      const levels = levelsRef.current;
      for (let i = 0; i < levels.length; i++) {
        levels[i] = levels[i] * 0.65 + (target[i] || 0) * 0.35;
      }
      amplitudeRef.current = useOut ? outAmp : micAmp;
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Load or initialize user profile in Firestore
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    const userDocRef = doc(db, 'users', uid);

    void (async () => {
      try {
        const snap = await getDoc(userDocRef);
        if (snap.exists()) {
          const data = snap.data() as Partial<UserPreferences>;
          setPrefs({
            uid,
            displayName: data.displayName || user.displayName || 'Owner',
            email: data.email || user.email || undefined,
            voiceName: data.voiceName || 'Charon',
            speechSpeed: typeof data.speechSpeed === 'number' ? data.speechSpeed : 1.0,
            language: data.language || 'en-US',
            personalityNotes: data.personalityNotes || '',
            thinkingDepth: data.thinkingDepth || 'low',
            memoryEnabled: data.memoryEnabled ?? true,
            autoSpeak: data.autoSpeak ?? false,
          });
        } else {
          const initial: UserPreferences = {
            uid,
            displayName: (user.displayName || 'Owner').slice(0, 80),
            email: user.email || undefined,
            voiceName: 'Charon',
            speechSpeed: 1.0,
            language: 'en-US',
            personalityNotes: '',
            thinkingDepth: 'low',
            memoryEnabled: true,
            autoSpeak: false,
          };
          setPrefs(initial);
          if (user.emailVerified) {
            await setDoc(userDocRef, {
              ...initial,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        console.error('Profile sync issue:', err);
      }
    })();
  }, [authReady, user]);

  // Live Firestore listeners for memories & conversations (strictly owner-scoped + bounded)
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;

    const memQuery = query(
      collection(db, 'users', uid, 'memories'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const unsubMem = onSnapshot(
      memQuery,
      (snap) => {
        const items = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || uid),
            category: data.category as MemoryCategory,
            label: String(data.label || ''),
            content: String(data.content || ''),
            createdAt: data.createdAt?.toMillis?.() ?? undefined,
            updatedAt: data.updatedAt?.toMillis?.() ?? undefined,
          };
        });
        items.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        setMemories(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/memories`)
    );

    const convQuery = query(
      collection(db, 'users', uid, 'conversations'),
      where('ownerId', '==', uid),
      limit(30)
    );
    const unsubConv = onSnapshot(
      convQuery,
      (snap) => {
        const items = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || uid),
            title: String(data.title || 'Conversation'),
            mode: data.mode || 'intelligence',
            messageCount: Number(data.messageCount || 0),
            createdAt: data.createdAt?.toDate?.() ?? null,
            updatedAt: data.updatedAt?.toDate?.() ?? null,
          };
        });
        items.sort((a, b) => (b.updatedAt?.getTime?.() ?? 0) - (a.updatedAt?.getTime?.() ?? 0));
        setConversations(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/conversations`)
    );

    return () => {
      unsubMem();
      unsubConv();
    };
  }, [authReady, user]);

  // Connect real-time Device Bridge WebSocket when signed in
  const refreshBridge = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const state = await fetchBridgeState();
      setDevices(state.devices);
      setPendingPairings(state.pendingPairings);
      setPendingConfirmations(state.pendingConfirmations);
      setAuditLogs(state.auditLogs);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setBridgeStatus('disconnected');
      return;
    }
    let active = true;
    let reconnectAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connect = async () => {
      if (!active) return;
      setBridgeStatus('connecting');
      await refreshBridge();
      const token = await getIdTokenOrEmpty();
      if (!active || !token) {
        setBridgeStatus('failed');
        return;
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      // Zero tokens exposed in URL query strings — authenticate strictly via first in-band frame
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/bridge`);
      bridgeWsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'bridge:auth', token }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            state?: {
              devices: BridgeDevice[];
              pendingPairings: PendingPairing[];
              pendingConfirmations: PendingConfirmation[];
              auditLogs: AuditLogEntry[];
            };
          };
          if (msg.type === 'bridge:auth_ok') {
            reconnectAttempt = 0;
            setBridgeStatus('connected');
            if (pingTimer) clearInterval(pingTimer);
            pingTimer = setInterval(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'bridge:ping', ts: Date.now() }));
              }
            }, 20_000);
          } else if (msg.type === 'bridge:auth_error') {
            setBridgeStatus('failed');
          } else if (msg.type === 'bridge:sync' && msg.state) {
            setDevices(msg.state.devices);
            setPendingPairings(msg.state.pendingPairings);
            setPendingConfirmations(msg.state.pendingConfirmations);
            setAuditLogs(msg.state.auditLogs);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        if (active) setBridgeStatus('failed');
      };

      ws.onclose = () => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!active) return;
        setBridgeStatus('disconnected');
        const delay =
          Math.min(15_000, 1000 * Math.pow(2, reconnectAttempt)) +
          Math.round(Math.random() * 450);
        reconnectAttempt += 1;
        reconnectTimer = setTimeout(() => void connect(), delay);
      };
    };

    void connect();

    return () => {
      active = false;
      if (pingTimer) clearInterval(pingTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      bridgeWsRef.current?.close();
      bridgeWsRef.current = null;
    };
  }, [authReady, user, refreshBridge]);

  // Load messages for selected conversation
  const loadConversationMessages = useCallback(
    async (convId: string) => {
      if (!user) return;
      const path = `users/${user.uid}/conversations/${convId}/messages`;
      try {
        const q = query(
          collection(db, path),
          where('ownerId', '==', user.uid),
          limit(100)
        );
        const snap = await getDocs(q);
        const items = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || user.uid),
            role: data.role,
            content: String(data.content || ''),
            channel: data.channel || 'text',
            attachmentName: data.attachmentName,
            createdAt: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        });
        items.sort((a, b) => a.createdAt - b.createdAt);
        setMessages(items);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
    [user]
  );

  // Save a message turn to Firestore when authenticated
  const persistMessage = useCallback(
    async (
      convId: string,
      role: 'user' | 'assistant',
      content: string,
      channel: 'voice' | 'text' | 'vision' | 'device',
      attachmentName?: string
    ) => {
      if (!user || !user.emailVerified || !content.trim()) return;
      const msgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const msgPath = `users/${user.uid}/conversations/${convId}/messages`;
      try {
        await setDoc(doc(db, msgPath, msgId), {
          ownerId: user.uid,
          role,
          content: content.slice(0, 16000),
          channel,
          ...(attachmentName ? { attachmentName: attachmentName.slice(0, 120) } : {}),
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'users', user.uid, 'conversations', convId), {
          messageCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.error('Failed to persist message:', err);
      }
    },
    [user]
  );

  const ensureConversation = useCallback(
    async (
      seedTitle: string,
      mode: 'voice' | 'intelligence' | 'research' | 'coding' | 'vision'
    ): Promise<string | null> => {
      if (activeConvId) return activeConvId;
      if (!user || !user.emailVerified) return null;
      const id = `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'conversations', id), {
          ownerId: user.uid,
          title: seedTitle.trim().slice(0, 80) || 'New Conversation',
          mode,
          messageCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActiveConvId(id);
        return id;
      } catch (err) {
        console.error('Create conversation error:', err);
        return null;
      }
    },
    [activeConvId, user]
  );

  // Play TTS via server-side gemini-3.8-flash-lite-tts
  const handleSpeakMessage = useCallback(
    async (text: string, voiceOverride?: VoiceName) => {
      try {
        if (ttsAudioRef.current) {
          ttsAudioRef.current.pause();
          ttsAudioRef.current = null;
        }
        playbackRef.current?.stop();
        const plain = text.replace(/```[\s\S]*?```/g, 'Code block omitted.').replace(/[#*_`]/g, '').slice(0, 1500);
        setReactorState('SPEAKING');
        const { audioBase64, mimeType } = await synthesizeSpeech(
          plain,
          voiceOverride || prefs.voiceName,
          prefs.language
        );
        const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
        audio.playbackRate = prefs.speechSpeed;
        ttsAudioRef.current = audio;
        audio.onended = () => {
          setReactorState(liveActive ? 'LISTENING' : 'IDLE');
        };
        audio.onerror = () => {
          setReactorState(liveActive ? 'LISTENING' : 'IDLE');
        };
        await audio.play();
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to synthesize speech.');
        setReactorState('ERROR');
      }
    },
    [prefs.voiceName, prefs.language, prefs.speechSpeed, liveActive]
  );

  // Send typed / multimodal message via /api/chat SSE
  const handleSendChat = useCallback(
    async (
      prompt: string,
      mode: 'voice' | 'intelligence' | 'research' | 'coding' | 'vision' = 'intelligence',
      enableSearch = false,
      attachment?: { file: File; base64: string; preview?: string }
    ) => {
      setErrorBanner(null);
      setChatBusy(true);
      setReactorState('THINKING');

      const channel = attachment ? 'vision' : 'text';
      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: prompt,
        channel,
        attachmentName: attachment?.file.name,
        attachmentPreview: attachment?.preview,
        createdAt: Date.now(),
      };
      const assistantId = `a_${Date.now() + 1}`;
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        channel,
        createdAt: Date.now(),
      };

      const priorHistory = messages.slice(-10).map((m) => ({
        role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg, assistantMsg]);

      const convId = await ensureConversation(prompt, mode);
      if (convId) {
        void persistMessage(convId, 'user', prompt, channel, attachment?.file.name);
      }

      let fullReply = '';
      await streamOlivierChat({
        prompt,
        mode,
        enableSearch,
        thinkingDepth: prefs.thinkingDepth,
        language: prefs.language,
        personalityNotes: prefs.personalityNotes,
        userName: prefs.displayName,
        memories: prefs.memoryEnabled
          ? memories.map((m) => ({
              category: m.category,
              label: m.label,
              content: m.content,
            }))
          : [],
        history: priorHistory,
        attachment: attachment
          ? {
              mimeType: attachment.file.type || 'application/octet-stream',
              data: attachment.base64,
              name: attachment.file.name,
            }
          : undefined,
        onStatus: (state) => setReactorState(state),
        onDelta: (chunk) => {
          fullReply += chunk;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: fullReply } : m))
          );
        },
        onSources: (sources) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, sources } : m))
          );
        },
        onBridgeRefresh: () => void refreshBridge(),
        onError: (errMsg) => {
          setErrorBanner(errMsg);
          setReactorState('ERROR');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId && !m.content
                ? { ...m, content: `Unable to respond: ${errMsg}` }
                : m
            )
          );
          setChatBusy(false);
        },
        onDone: () => {
          setChatBusy(false);
          setReactorState(liveActive ? 'LISTENING' : 'IDLE');
          if (convId && fullReply) {
            void persistMessage(convId, 'assistant', fullReply, channel);
          }
          if (prefs.autoSpeak && fullReply && !liveActive) {
            void handleSpeakMessage(fullReply);
          }
        },
      });
    },
    [
      messages,
      prefs,
      memories,
      ensureConversation,
      persistMessage,
      refreshBridge,
      liveActive,
      handleSpeakMessage,
    ]
  );

  // Stop screen sharing
  const stopScreenShare = useCallback(() => {
    if (screenTimerRef.current) {
      clearInterval(screenTimerRef.current);
      screenTimerRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setScreenSharing(false);
  }, []);

  // Stop live duplex voice session
  const stopLiveVoice = useCallback(() => {
    stopScreenShare();
    micRef.current?.stop();
    micRef.current = null;
    playbackRef.current?.stop();
    liveWsRef.current?.close();
    liveWsRef.current = null;
    setLiveActive(false);
    setMicMuted(false);
    setLiveTranscript({ user: '', assistant: '' });
    liveTranscriptRef.current = { user: '', assistant: '' };
    setReactorState('IDLE');
  }, [stopScreenShare]);

  // Start real-time Gemini Live duplex voice session
  const startLiveVoice = useCallback(async () => {
    setErrorBanner(null);
    stopLiveVoice();

    try {
      if (!playbackRef.current) {
        playbackRef.current = new PcmPlaybackQueue((speaking) => {
          liveSpeakingRef.current = speaking;
          setReactorState((prev) => {
            if (prev === 'EXECUTING' || prev === 'ERROR') return prev;
            return speaking ? 'SPEAKING' : liveWsRef.current ? 'LISTENING' : 'IDLE';
          });
        });
      }
      playbackRef.current.setPlaybackRate(prefs.speechSpeed);

      const token = await getIdTokenOrEmpty();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        voice: prefs.voiceName,
        lang: prefs.language,
      });
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/live?${qs.toString()}`);
      liveWsRef.current = ws;

      ws.addEventListener(
        'open',
        () => {
          if (token) {
            ws.send(JSON.stringify({ type: 'live:auth', token }));
          }
        },
        { once: true }
      );

      const mic = new MicCapture();
      micRef.current = mic;

      setReactorState('THINKING');

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            data?: string;
            text?: string;
            state?: ReactorState;
            error?: string;
          };
          if (msg.type === 'ready') {
            setLiveActive(true);
            setReactorState('LISTENING');
          } else if (msg.type === 'audio' && msg.data) {
            playbackRef.current?.enqueuePcm24k(msg.data);
          } else if (msg.type === 'interrupted') {
            playbackRef.current?.stop();
            setReactorState('LISTENING');
          } else if (msg.type === 'status' && msg.state) {
            if (!liveSpeakingRef.current) {
              setReactorState(msg.state);
            }
            if (msg.state === 'LISTENING') {
              const snapshot = liveTranscriptRef.current;
              if (snapshot.user.trim() || snapshot.assistant.trim()) {
                const u = snapshot.user.trim();
                const a = snapshot.assistant.trim();
                if (u) {
                  setMessages((prev) => [
                    ...prev,
                    { id: `vu_${Date.now()}`, role: 'user', content: u, channel: 'voice', createdAt: Date.now() },
                  ]);
                }
                if (a) {
                  setMessages((prev) => [
                    ...prev,
                    { id: `va_${Date.now() + 1}`, role: 'assistant', content: a, channel: 'voice', createdAt: Date.now() },
                  ]);
                }
                liveTranscriptRef.current = { user: '', assistant: '' };
                setLiveTranscript({ user: '', assistant: '' });
              }
            }
          } else if (msg.type === 'input_transcript' && msg.text) {
            liveTranscriptRef.current.user = `${liveTranscriptRef.current.user}${msg.text}`;
            setLiveTranscript({ ...liveTranscriptRef.current });
          } else if (msg.type === 'output_transcript' && msg.text) {
            liveTranscriptRef.current.assistant = `${liveTranscriptRef.current.assistant}${msg.text}`;
            setLiveTranscript({ ...liveTranscriptRef.current });
          } else if (msg.type === 'error') {
            setErrorBanner(msg.error || 'Voice channel error.');
            setReactorState('ERROR');
          } else if (msg.type === 'closed') {
            stopLiveVoice();
          }
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        setErrorBanner('Could not establish live voice connection.');
        setReactorState('ERROR');
      };

      await mic.start((base64Pcm) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ audio: base64Pcm }));
        }
      });
    } catch (err) {
      stopLiveVoice();
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Microphone access denied. Please allow microphone permissions.'
      );
      setReactorState('ERROR');
    }
  }, [prefs.voiceName, prefs.language, prefs.speechSpeed, stopLiveVoice]);

  const handleToggleMute = useCallback(() => {
    const mic = micRef.current;
    if (!mic) return;
    const next = !mic.isMuted();
    mic.setMuted(next);
    setMicMuted(next);
  }, []);

  // Screen share frame streaming (<= 1 FPS JPEG to Live API, or screenshot analysis fallback)
  const handleToggleScreenShare = useCallback(async () => {
    if (screenSharing) {
      stopScreenShare();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 2 },
        audio: false,
      });
      screenStreamRef.current = stream;
      setScreenSharing(true);

      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      const canvas = document.createElement('canvas');
      stream.getVideoTracks()[0].onended = () => stopScreenShare();

      if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
        // Stream frames at 1 FPS to active Gemini Live voice session
        screenTimerRef.current = setInterval(() => {
          if (!liveWsRef.current || liveWsRef.current.readyState !== WebSocket.OPEN) return;
          const w = Math.min(960, video.videoWidth || 960);
          const h = Math.round(((video.videoHeight || 540) / (video.videoWidth || 960)) * w);
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
          const base64 = dataUrl.split(',')[1];
          if (base64) {
            liveWsRef.current.send(JSON.stringify({ video: base64 }));
          }
        }, 1200);
      } else {
        // One-shot screen inspection sent to Intelligence vision
        const w = Math.min(1280, video.videoWidth || 1280);
        const h = Math.round(((video.videoHeight || 720) / (video.videoWidth || 1280)) * w);
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          const base64 = dataUrl.split(',')[1];
          const fakeFile = new File([], 'screen-capture.jpg', { type: 'image/jpeg' });
          void handleSendChat(
            'Inspect this shared screen capture and explain concisely what is displayed.',
            'vision',
            false,
            { file: fakeFile, base64, preview: dataUrl }
          );
        }
        stopScreenShare();
      }
    } catch {
      stopScreenShare();
    }
  }, [screenSharing, stopScreenShare, handleSendChat]);

  // Memory CRUD (Firestore)
  const handleAddMemory = async (category: MemoryCategory, label: string, content: string) => {
    if (!user || !user.emailVerified) return;
    const id = `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const path = `users/${user.uid}/memories`;
    try {
      await setDoc(doc(db, path, id), {
        ownerId: user.uid,
        category,
        label,
        content,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleUpdateMemory = async (
    id: string,
    category: MemoryCategory,
    label: string,
    content: string
  ) => {
    if (!user || !user.emailVerified) return;
    const path = `users/${user.uid}/memories/${id}`;
    try {
      await updateDoc(doc(db, path), {
        category,
        label,
        content,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    if (!user || !user.emailVerified) return;
    const path = `users/${user.uid}/memories/${id}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleClearMemories = async () => {
    if (!user || !user.emailVerified) return;
    await Promise.all(memories.map((m) => deleteDoc(doc(db, `users/${user.uid}/memories/${m.id}`))));
  };

  // Preferences update (Firestore)
  const handleUpdatePrefs = async (patch: Partial<UserPreferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (!user || !user.emailVerified) return;
    const path = `users/${user.uid}`;
    const ref = doc(db, path);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          displayName: (next.displayName || user.displayName || 'Owner').slice(0, 80),
          ...(user.email ? { email: user.email } : {}),
          voiceName: next.voiceName,
          speechSpeed: next.speechSpeed,
          language: next.language,
          ...(next.personalityNotes ? { personalityNotes: next.personalityNotes.slice(0, 600) } : {}),
          thinkingDepth: next.thinkingDepth,
          memoryEnabled: next.memoryEnabled,
          autoSpeak: next.autoSpeak,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          uid: user.uid,
          displayName: (next.displayName || user.displayName || 'Owner').slice(0, 80),
          ...(user.email ? { email: user.email } : {}),
          voiceName: next.voiceName,
          speechSpeed: next.speechSpeed,
          language: next.language,
          ...(next.personalityNotes ? { personalityNotes: next.personalityNotes.slice(0, 600) } : {}),
          thinkingDepth: next.thinkingDepth,
          memoryEnabled: next.memoryEnabled,
          autoSpeak: next.autoSpeak,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleResolveConfirmation = async (id: string, approved: boolean) => {
    setConfirmBusy(true);
    try {
      await resolveDeviceConfirmation(id, approved);
      await refreshBridge();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Confirmation error.');
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, `users/${user.uid}/conversations/${convId}`));
      if (activeConvId === convId) {
        setActiveConvId(null);
        setMessages([]);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/conversations/${convId}`);
    }
  };

  const handleSignIn = async () => {
    setErrorBanner(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Sign-in cancelled or blocked.');
    }
  };

  const cycleTheme = useCallback(() => {
    setTheme((prev) => {
      const idx = THEME_ORDER.indexOf(prev);
      return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    });
  }, []);

  const toggleColorMode = useCallback(() => {
    setColorMode((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Instant navigation (loading video removed as requested)
  const navigateWithVideo = useCallback((next: NavSection) => {
    setNotifOpen(false);
    setShowLanding(false);
    setSection(next);
  }, []);

  const goToLandingWithVideo = useCallback(() => {
    setNotifOpen(false);
    setShowLanding(true);
  }, []);

  const handleQuickAction = useCallback(
    (action: 'search' | 'apps' | 'script' | 'note') => {
      if (action === 'search') {
        navigateWithVideo('intelligence');
        void handleSendChat('Search the web for the latest AI and technology breakthroughs.', 'research', true);
      } else if (action === 'apps') {
        navigateWithVideo('bridge');
      } else if (action === 'script') {
        navigateWithVideo('intelligence');
        void handleSendChat('Help me write a clean automation script in TypeScript.', 'coding', false);
      } else if (action === 'note') {
        navigateWithVideo('memory');
      }
    },
    [navigateWithVideo, handleSendChat]
  );

  const handleToggleFullscreen = useCallback(() => {
    try {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.();
      } else {
        void document.exitFullscreen?.();
      }
    } catch {
      // ignore if restricted by browser/iframe
    }
  }, []);

  if (mobileMode) {
    return (
      <div className="relative min-h-screen ux-backdrop overflow-hidden">
        <div aria-hidden="true" className="ux-aurora-orb ux-aurora-orb-1" />
        <div aria-hidden="true" className="ux-aurora-orb ux-aurora-orb-2" />
        <MobileCompanionView
          colorMode={colorMode}
          onToggleColorMode={toggleColorMode}
          onBack={() => {
            window.location.hash = '';
            setMobileMode(false);
          }}
        />
      </div>
    );
  }

  // Dual-mode Cyberpunk Dark / Sunlit Liquid Glass 3D Homepage
  if (showLanding) {
    return (
      <LandingPage3D
        theme={theme}
        colorMode={colorMode}
        reactorState={reactorState}
        amplitudeRef={amplitudeRef}
        mouseRef={mouseRef}
        onToggleColorMode={toggleColorMode}
        onEnterDashboard={() => navigateWithVideo('home')}
        onLaunchVoice={() => {
          navigateWithVideo('voice');
          void startLiveVoice();
        }}
      />
    );
  }

  const totalAlerts = pendingPairings.length + pendingConfirmations.length;
  const statusText = liveActive
    ? micMuted
      ? 'Mic muted'
      : reactorState === 'LISTENING'
        ? 'Listening...'
        : reactorState === 'SPEAKING'
          ? 'Speaking...'
          : 'Voice active'
    : reactorState === 'THINKING'
      ? 'Thinking...'
      : reactorState === 'ERROR'
        ? 'Check alert'
        : 'Ready to assist...';

  const clockString = topClock.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const dateString = topClock.toLocaleDateString([], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const sectionTitle =
    section === 'home'
      ? 'Dashboard'
      : section === 'intelligence'
        ? 'Assistant'
        : section === 'voice'
          ? 'Voice Studio'
          : section === 'memory'
            ? 'Memory'
            : section === 'bridge'
              ? 'Device Bridge'
              : 'Settings';

  return (
    <div className="relative min-h-screen ux-backdrop text-[#1E2430] p-0 sm:p-4 lg:p-6 flex flex-col">
      {/* Ambient sunlit pearlescent spheres behind every frosted glass surface */}
      <div aria-hidden="true" className="ux-aurora-orb ux-aurora-orb-1" />
      <div aria-hidden="true" className="ux-aurora-orb ux-aurora-orb-2" />
      <div aria-hidden="true" className="ux-aurora-orb ux-aurora-orb-3" />

      {/* FLOATING CRYSTAL LIQUID GLASS WINDOW */}
      <div className="relative z-10 flex-1 flex w-full max-w-[1440px] mx-auto lg-shell min-h-screen sm:min-h-[calc(100vh-2rem)] lg:min-h-[calc(100vh-3rem)] rounded-none sm:rounded-[32px] overflow-x-clip">
        {/* LEFT TRANSLUCENT GLASS SIDEBAR */}
        <aside
          className={`cyber-sidebar hidden md:flex flex-col justify-between gap-4 border-r border-white/60 bg-gradient-to-b from-white/25 via-white/12 to-white/20 p-4 shrink-0 transition-[width] duration-200 ${
            compactSidebar ? 'w-[84px]' : 'w-[232px]'
          }`}
        >
          <div className="flex flex-col gap-6">
            {/* Brand Header with official UNITRIX logo inside jewel badge */}
            <button
              type="button"
              onClick={goToLandingWithVideo}
              title="Return to 3D Homepage"
              className={`flex items-center gap-3 cursor-pointer hover:opacity-90 transition-opacity ${
                compactSidebar ? 'justify-center' : 'px-1'
              }`}
            >
              <div className="unitrix-jewel-badge w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                <img
                  src="/assets/aistudio/unitrix_logo_03f60afb.png"
                  alt="UNITRIX logo"
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 object-contain unitrix-logo-blend"
                />
              </div>
              {!compactSidebar && (
                <div className="flex flex-col items-start leading-tight min-w-0">
                  <span className="flex items-center gap-1.5 font-display text-[15px] font-bold text-[#1E2430] tracking-tight">
                    Olivier 1.0
                    <BadgeCheck className="w-4 h-4 text-[#8B6DF0] shrink-0" />
                  </span>
                  <span className="font-mono text-[9.5px] tracking-[0.14em] uppercase text-[#768295] mt-0.5">
                    UNITRIX
                  </span>
                </div>
              )}
            </button>

            {/* Primary Navigation Links */}
            <nav className="flex flex-col gap-1.5" aria-label="Primary sidebar navigation">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                const alertDot = item.id === 'bridge' && totalAlerts > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateWithVideo(item.id)}
                    title={item.label}
                    className={`group relative flex items-center gap-3 px-3.5 py-2.5 text-[13px] font-medium transition-all cursor-pointer ${
                      compactSidebar ? 'justify-center rounded-2xl' : 'rounded-full'
                    } ${
                      active
                        ? 'lg-coral-pill text-white font-semibold'
                        : 'text-[#546072] hover:bg-white/55 hover:text-[#1E2430]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!compactSidebar && (
                      <>
                        <span className="truncate">{item.label}</span>
                        {alertDot ? (
                          <span className="ml-auto w-2 h-2 rounded-full bg-amber-400" />
                        ) : (
                          <ChevronRight
                            className={`ml-auto w-3.5 h-3.5 transition-transform ${
                              active
                                ? 'text-white/90 translate-x-0.5'
                                : 'text-[#768295]/65 group-hover:text-[#1E2430] group-hover:translate-x-0.5'
                            }`}
                          />
                        )}
                      </>
                    )}
                    {compactSidebar && alertDot && (
                      <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-amber-400" />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Compact Live Status Pill */}
            {!compactSidebar && (
              <div className="ux-glass-tile px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#546072]">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      reactorState === 'ERROR'
                        ? '#E54861'
                        : reactorState === 'THINKING'
                          ? '#8B6DF0'
                          : '#48B88C',
                  }}
                />
                <span className="truncate font-medium text-[#1E2430]">{statusText}</span>
              </div>
            )}
          </div>

          {/* Bottom Utility Orbs: Accent Theme, Dark/Light Mode, Voice, 3D Home */}
          <div
            className={`flex items-center gap-2 pt-2 ${
              compactSidebar ? 'flex-col' : 'px-1'
            }`}
          >
            <button
              type="button"
              onClick={cycleTheme}
              title={`Accent: ${theme} (click to switch)`}
              aria-label="Switch glass theme"
              className="w-9 h-9 rounded-full lg-coral-pill flex items-center justify-center cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-white" />
            </button>
            <button
              type="button"
              onClick={toggleColorMode}
              title={colorMode === 'dark' ? 'Switch to Light Glass mode' : 'Switch to Cyberpunk Dark mode'}
              aria-label={colorMode === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                colorMode === 'dark'
                  ? 'bg-[#00E5FF]/15 border border-[#00E5FF]/55 text-[#00E5FF] shadow-[0_0_16px_-4px_rgba(0,229,255,0.55)] hover:bg-[#00E5FF]/25'
                  : 'ux-glass-btn text-[#1E2430]'
              }`}
            >
              {colorMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => navigateWithVideo('voice')}
              title="Open Voice Studio"
              aria-label="Open Voice Studio"
              className="w-9 h-9 rounded-full bg-gradient-to-br from-[#A78BFA] to-[#7B5CE6] border border-white/60 text-white shadow-[0_8px_18px_-8px_rgba(123,92,230,0.55)] flex items-center justify-center hover:brightness-105 hover:-translate-y-0.5 transition-all cursor-pointer"
            >
              <Mic className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goToLandingWithVideo}
              title="3D Homepage"
              aria-label="Open 3D Homepage"
              className="w-9 h-9 rounded-full ux-glass-btn text-[#1E2430] flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </aside>

        {/* RIGHT COLUMN: HEADER + ACTIVE WORKSPACE */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* TOP FROSTED HEADER BAR */}
          <header className="cyber-header sticky top-0 z-30 h-[68px] shrink-0 px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-white/55 bg-white/25 backdrop-blur-xl">
            {/* Left: Mobile brand + Active View Title */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={goToLandingWithVideo}
                title="Return to 3D Homepage"
                className="md:hidden unitrix-jewel-badge w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer"
              >
                <img
                  src="/assets/aistudio/unitrix_logo_03f60afb.png"
                  alt="UNITRIX logo"
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 object-contain unitrix-logo-blend"
                />
              </button>
              <div className="min-w-0">
                <h1 className="font-display text-lg sm:text-xl font-bold text-[#1E2430] tracking-tight truncate">
                  {sectionTitle}
                </h1>
              </div>
            </div>

            {/* Center: Frosted Clock Pill */}
            <div className="hidden lg:flex ux-clock-notch items-center gap-3 px-5 py-1.5">
              <span className="font-display text-sm font-bold text-[#1E2430] tabular-nums">
                {clockString}
              </span>
              <span className="w-px h-3.5 bg-[#546072]/25" />
              <span className="text-[11px] font-medium text-[#546072] whitespace-nowrap">
                {dateString}
              </span>
            </div>

            {/* Right: Online pill, Bell, Settings, Sign In, Window Controls */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Cyberpunk Dark / Liquid Glass Light Toggle */}
              <button
                type="button"
                onClick={toggleColorMode}
                title={colorMode === 'dark' ? 'Switch to Light Glass mode' : 'Switch to Cyberpunk Dark mode'}
                aria-label={colorMode === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[11px] font-semibold cursor-pointer transition-all ${
                  colorMode === 'dark'
                    ? 'bg-[#120C2C]/85 border border-[#00E5FF]/50 text-[#00E5FF] shadow-[0_0_16px_-6px_rgba(0,229,255,0.55)] hover:border-[#B44CFF]'
                    : 'ux-glass-btn text-[#1E2430]'
                }`}
              >
                {colorMode === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-[#7B5CE6]" />
                    <span className="hidden sm:inline">Cyber</span>
                  </>
                )}
              </button>

              <span
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold border ${
                  browserOnline
                    ? 'bg-[#48B88C]/15 border-[#48B88C]/35 text-[#2E8C68]'
                    : 'bg-rose-500/12 border-rose-500/35 text-rose-700'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    browserOnline ? 'bg-[#48B88C]' : 'bg-rose-500'
                  }`}
                />
                {browserOnline ? 'Online' : 'Offline'}
              </span>

              {/* Notification Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label="Notifications"
                  className="relative w-9 h-9 rounded-full ux-glass-btn flex items-center justify-center text-[#546072] hover:text-[#1E2430] cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  {totalAlerts > 0 && (
                    <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#F28475]" />
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-64 ux-glass p-4 space-y-2 z-50">
                    <div className="font-display text-xs font-bold tracking-[0.12em] uppercase text-[#1E2430]">
                      Alerts ({totalAlerts})
                    </div>
                    {totalAlerts === 0 ? (
                      <p className="text-xs text-[#546072]">
                        All systems nominal. No pending approvals.
                      </p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigateWithVideo('bridge')}
                        className="w-full text-left p-2.5 rounded-xl bg-[#F28475]/15 border border-[#F28475]/35 text-xs font-medium text-[#1E2430] cursor-pointer"
                      >
                        {totalAlerts} Device Bridge item(s) awaiting approval →
                      </button>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => navigateWithVideo('settings')}
                aria-label="Settings"
                className="w-9 h-9 rounded-full ux-glass-btn flex items-center justify-center text-[#546072] hover:text-[#1E2430] cursor-pointer"
              >
                <Settings className="w-4 h-4" />
              </button>

              {!user && (
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 lg-coral-pill text-[11px] font-display font-bold tracking-[0.06em] uppercase cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign In
                </button>
              )}

              {/* Subtle Desktop-Style Window Controls */}
              <div className="hidden xl:flex items-center gap-1 pl-2 ml-1 border-l border-[#546072]/18">
                <button
                  type="button"
                  onClick={() => setCompactSidebar((c) => !c)}
                  title="Toggle compact sidebar"
                  aria-label="Toggle compact sidebar"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[#768295] hover:bg-white/60 hover:text-[#1E2430] cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  title="Toggle fullscreen"
                  aria-label="Toggle fullscreen"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[#768295] hover:bg-white/60 hover:text-[#1E2430] cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={goToLandingWithVideo}
                  title="Return to 3D Homepage"
                  aria-label="Return to 3D Homepage"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[#768295] hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </header>

          {/* MAIN WORKSPACE */}
          <main className="flex-1 min-w-0 p-4 sm:p-5 lg:p-6 pb-24 md:pb-6 overflow-x-clip">
            {section === 'home' && (
              <HomeView
                reactorState={reactorState}
                theme={theme}
                colorMode={colorMode}
                liveActive={liveActive}
                micMuted={micMuted}
                screenSharing={screenSharing}
                liveTranscript={liveTranscript}
                messages={messages}
                devices={devices}
                auditLogs={auditLogs}
                userName={prefs.displayName || user?.displayName || ''}
                signedIn={Boolean(user)}
                errorBanner={errorBanner}
                levelsRef={levelsRef}
                amplitudeRef={amplitudeRef}
                mouseRef={mouseRef}
                onStartVoice={() => void startLiveVoice()}
                onStopVoice={stopLiveVoice}
                onToggleMute={handleToggleMute}
                onToggleScreenShare={() => void handleToggleScreenShare()}
                onSendText={(txt, att) =>
                  void handleSendChat(txt, att ? 'vision' : 'intelligence', false, att)
                }
                onSpeakMessage={(txt) => void handleSpeakMessage(txt)}
                onNavigate={navigateWithVideo}
                onQuickAction={handleQuickAction}
                onCycleTheme={cycleTheme}
                onToggleColorMode={toggleColorMode}
                onDismissError={() => setErrorBanner(null)}
              />
            )}

            {section === 'voice' && (
              <VoiceView
                reactorState={reactorState}
                theme={theme}
                liveActive={liveActive}
                micMuted={micMuted}
                screenSharing={screenSharing}
                liveTranscript={liveTranscript}
                messages={messages}
                voiceName={prefs.voiceName}
                speechSpeed={prefs.speechSpeed}
                levelsRef={levelsRef}
                amplitudeRef={amplitudeRef}
                mouseRef={mouseRef}
                onStartVoice={() => void startLiveVoice()}
                onStopVoice={stopLiveVoice}
                onToggleMute={handleToggleMute}
                onToggleScreenShare={() => void handleToggleScreenShare()}
                onChangeVoice={(v) => void handleUpdatePrefs({ voiceName: v })}
                onChangeSpeed={(s) => void handleUpdatePrefs({ speechSpeed: s })}
                onSendDictation={(txt) => void handleSendChat(txt, 'voice', false)}
                onSpeakMessage={(txt) => void handleSpeakMessage(txt)}
              />
            )}

            {section === 'bridge' && (
              <DeviceBridgeView
                signedIn={Boolean(user)}
                devices={devices}
                pendingPairings={pendingPairings}
                auditLogs={auditLogs}
                bridgeStatus={bridgeStatus}
                onRefresh={() => void refreshBridge()}
                onSignIn={() => void handleSignIn()}
                onOpenMobileCompanion={() => {
                  window.location.hash = '#/mobile';
                  setMobileMode(true);
                }}
              />
            )}

            {section === 'intelligence' && (
              <IntelligenceView
                conversations={conversations}
                activeConversationId={activeConvId}
                messages={messages}
                busy={chatBusy}
                signedIn={Boolean(user)}
                onSelectConversation={(id) => {
                  setActiveConvId(id);
                  void loadConversationMessages(id);
                }}
                onNewConversation={() => {
                  setActiveConvId(null);
                  setMessages([]);
                }}
                onDeleteConversation={(id) => void handleDeleteConversation(id)}
                onSend={(prompt, mode, search, att) =>
                  void handleSendChat(prompt, mode, search, att)
                }
                onSpeakMessage={(txt) => void handleSpeakMessage(txt)}
              />
            )}

            {section === 'memory' && (
              <MemoryView
                signedIn={Boolean(user)}
                memories={memories}
                onSignIn={() => void handleSignIn()}
                onAdd={handleAddMemory}
                onUpdate={handleUpdateMemory}
                onDelete={handleDeleteMemory}
                onClearAll={handleClearMemories}
              />
            )}

            {section === 'settings' && (
              <SettingsView
                signedIn={Boolean(user)}
                userEmail={user?.email}
                prefs={prefs}
                deviceCount={devices.filter((d) => d.status === 'connected').length}
                colorMode={colorMode}
                theme={theme}
                onToggleColorMode={toggleColorMode}
                onSelectTheme={setTheme}
                onUpdatePrefs={handleUpdatePrefs}
                onPreviewVoice={(v) =>
                  void handleSpeakMessage('Good day. I am OLIVIER, developed by UNITRIX.', v)
                }
                onSignIn={() => void handleSignIn()}
                onSignOut={() => void signOutUser()}
                onGoToBridge={() => navigateWithVideo('bridge')}
              />
            )}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Frosted Glass Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="cyber-mobile-nav md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-white/80 bg-white/75 backdrop-blur-2xl px-1 py-1.5 flex items-center justify-around shadow-[0_-8px_24px_-12px_rgba(42,54,72,0.18)]"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateWithVideo(item.id)}
              className={`relative flex flex-col items-center gap-0.5 min-w-[48px] px-2 py-1 rounded-2xl text-[9.5px] font-semibold cursor-pointer transition-colors ${
                active ? 'text-[#F28475] bg-[#F28475]/12' : 'text-[#546072]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label === 'Dashboard' ? 'Home' : item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Explicit Destructive Action Confirmation Modal */}
      <ActionConfirmModal
        confirmation={pendingConfirmations[0] ?? null}
        busy={confirmBusy}
        onConfirm={(id, approved) => void handleResolveConfirmation(id, approved)}
      />
    </div>
  );
}
