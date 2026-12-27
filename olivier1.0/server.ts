import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import rateLimit from 'express-rate-limit';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import {
  InteractionStatus,
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';
import {
  extractBearerToken,
  verifyFirebaseIdToken,
  type VerifiedUser,
} from './server/auth.ts';
import {
  ai,
  audioAi,
  liveAi,
  buildOlivierSystemInstruction,
  formatGeminiError,
  INTERACTION_DEVICE_TOOLS,
  LIVE_DEVICE_DECLARATIONS,
} from './server/gemini.ts';
import {
  deviceBridge,
  CapabilitySchema,
  DeviceNotificationSchema,
  ExecuteActionSchema,
  PairingApproveSchema,
  PairingStartSchema,
} from './server/deviceBridge.ts';
import {
  generateDesktopAgentScript,
  generateWindowsLauncherBat,
} from './server/companionTemplates.ts';

declare global {
  namespace Express {
    interface Request {
      user?: VerifiedUser | null;
    }
  }
}

const ALLOWED_VOICES = new Set([
  'Charon',
  'Puck',
  'Kore',
  'Fenrir',
  'Zephyr',
  'Orus',
  'Aoede',
]);

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
]);

const SECRET_GUARD =
  /(sk-[a-zA-Z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[a-zA-Z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

const ChatRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(16000),
  mode: z
    .enum(['voice', 'intelligence', 'research', 'coding', 'vision'])
    .optional()
    .default('intelligence'),
  enableSearch: z.boolean().optional().default(false),
  thinkingDepth: z.enum(['minimal', 'low', 'medium', 'high']).optional().default('low'),
  language: z.string().max(16).optional().default('en-US'),
  personalityNotes: z.string().max(600).optional().default(''),
  userName: z.string().max(80).optional().default(''),
  memories: z
    .array(
      z.object({
        category: z.string().max(32),
        label: z.string().max(80),
        content: z.string().max(600),
      })
    )
    .max(30)
    .optional()
    .default([]),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(6000),
      })
    )
    .max(16)
    .optional()
    .default([]),
  attachment: z
    .object({
      mimeType: z.string().max(80),
      data: z.string().max(10_000_000), // ~7.5MB binary base64 cap
      name: z.string().max(120).optional(),
    })
    .optional(),
});

const TtsRequestSchema = z.object({
  text: z.string().trim().min(1).max(4000),
  voiceName: z.string().optional().default('Charon'),
  language: z.string().max(16).optional().default('en-US'),
});

const TranscribeRequestSchema = z.object({
  data: z.string().min(10).max(8_000_000),
  mimeType: z.string().max(64).default('audio/webm'),
});

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));

// Security headers suitable for AI Studio iframe preview
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down briefly.' },
});

const bridgeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Device Bridge rate limit reached.' },
});

const pairingLimiter = rateLimit({
  windowMs: 2 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many pairing requests. Please wait briefly before trying again.' },
});

app.use('/api/', apiLimiter);
app.use('/api/bridge/', bridgeLimiter);
app.use('/api/bridge/pair', pairingLimiter);

async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = extractBearerToken(req.headers.authorization);
  if (token) {
    req.user = await verifyFirebaseIdToken(token);
  } else {
    req.user = null;
  }
  next();
}

async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }
  const verified = await verifyFirebaseIdToken(token);
  if (!verified || !verified.emailVerified) {
    res.status(401).json({ error: 'Invalid or unverified session token.' });
    return;
  }
  req.user = verified;
  next();
}

function getRelayWsUrl(req: Request): string {
  const envUrl = process.env.APP_URL;
  if (envUrl && envUrl.startsWith('http')) {
    return `${envUrl.replace(/^http/i, 'ws').replace(/\/$/, '')}/ws/agent`;
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  const wsProto = proto === 'https' ? 'wss' : 'ws';
  return `${wsProto}://${host}/ws/agent`;
}

// Health endpoint
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'OLIVIER 1.0' });
});

// Companion Agent Downloads (real scripts, zero fake stubs)
app.get('/api/agents/windows', (req, res) => {
  const script = generateDesktopAgentScript(getRelayWsUrl(req), 'windows');
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="olivier-windows-agent.mjs"');
  res.send(script);
});

app.get('/api/agents/windows-launcher', (_req, res) => {
  const bat = generateWindowsLauncherBat();
  res.setHeader('Content-Type', 'application/x-bat; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="start-windows-agent.bat"');
  res.send(bat);
});

app.get('/api/agents/unix', (req, res) => {
  const script = generateDesktopAgentScript(getRelayWsUrl(req), 'unix');
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="olivier-unix-agent.mjs"');
  res.send(script);
});

// Server-side Intelligence & Multimodal Chat (gemini-helium via Interactions API)
app.post('/api/chat', optionalAuth, async (req, res) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat request.', details: parsed.error.flatten() });
    return;
  }

  const body = parsed.data;
  if (body.attachment && !ALLOWED_MIME_TYPES.has(body.attachment.mimeType)) {
    res.status(400).json({ error: `Unsupported attachment MIME type: ${body.attachment.mimeType}` });
    return;
  }

  // Filter out accidental secrets from passed memory list
  const safeMemories = body.memories.filter((m) => !SECRET_GUARD.test(m.content));
  const ownerId = req.user?.emailVerified ? req.user.uid : null;
  const devices = ownerId ? deviceBridge.getPromptDeviceSummaries(ownerId) : [];

  const systemInstruction = buildOlivierSystemInstruction({
    userName: body.userName || req.user?.name || undefined,
    personalityNotes: body.personalityNotes,
    language: body.language,
    memories: safeMemories,
    devices,
  });

  // Build stateless input preserving multi-turn context
  const contentBlocks: Array<Record<string, unknown>> = [];
  if (body.attachment) {
    if (body.attachment.mimeType.startsWith('image/')) {
      contentBlocks.push({
        type: 'image',
        mime_type: body.attachment.mimeType,
        data: body.attachment.data,
      });
    } else if (body.attachment.mimeType === 'application/pdf') {
      contentBlocks.push({
        type: 'document',
        mime_type: body.attachment.mimeType,
        data: body.attachment.data,
      });
    } else {
      const decoded = Buffer.from(body.attachment.data, 'base64').toString('utf-8').slice(0, 14000);
      contentBlocks.push({
        type: 'text',
        text: `[Attached file: ${body.attachment.name || 'document'}]\n${decoded}`,
      });
    }
  }
  contentBlocks.push({ type: 'text', text: body.prompt });

  const inputSteps: Array<Record<string, unknown>> = [];
  for (const h of body.history.slice(-12)) {
    inputSteps.push({
      type: h.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: h.content }],
    });
  }
  inputSteps.push({
    type: 'user_input',
    content: contentBlocks,
  });

  const hasUrl = /https?:\/\/\S+/i.test(body.prompt);
  const tools: Array<Record<string, unknown>> = [];
  if (body.enableSearch || body.mode === 'research') {
    tools.push({ type: 'google_search' });
  }
  if (hasUrl) {
    tools.push({ type: 'url_context' });
  }
  if (ownerId) {
    tools.push(...INTERACTION_DEVICE_TOOLS);
  }

  // SSE streaming response
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  try {
    const firstTurn = await ai.interactions.create({
      model: 'gemini-helium',
      input: inputSteps as never,
      system_instruction: systemInstruction,
      ...(tools.length > 0 ? { tools: tools as never } : {}),
      generation_config: {
        thinking_level: body.thinkingDepth,
      },
      store: false,
    });

    // Check for device function calls
    const functionCalls = (firstTurn.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call'
    );

    let finalInteraction = firstTurn;
    const sources: Array<{ url: string; title?: string }> = [];

    if (functionCalls.length > 0) {
      const resultSteps = await Promise.all(
        functionCalls.map(async (call) => {
          let output: Record<string, unknown>;
          if (!ownerId) {
            output = { ok: false, error: 'Please sign in with Google to use DEVICE BRIDGE.' };
          } else if (call.name === 'list_connected_devices') {
            output = { ok: true, devices: deviceBridge.getPromptDeviceSummaries(ownerId) };
          } else if (call.name === 'disconnect_device') {
            const args = (call.arguments || {}) as Record<string, unknown>;
            const deviceId = String(args.deviceId || '');
            const ok = deviceBridge.disconnectDevice(ownerId, deviceId);
            output = ok
              ? { ok: true, message: 'Device disconnected and session token revoked.' }
              : { ok: false, error: 'Device not found or already disconnected.' };
            sendEvent({ type: 'bridge_refresh' });
          } else if (call.name === 'execute_device_action') {
            const args = (call.arguments || {}) as Record<string, unknown>;
            const cap = CapabilitySchema.safeParse(args.action);
            if (!cap.success) {
              output = { ok: false, error: 'Requested action is not in the allowlist.' };
            } else {
              sendEvent({ type: 'status', state: 'EXECUTING' });
              const params =
                args.params && typeof args.params === 'object'
                  ? (args.params as Record<string, unknown>)
                  : {};
              output = await deviceBridge.executeAction(
                ownerId,
                String(args.deviceId || ''),
                cap.data,
                params
              );
              sendEvent({ type: 'bridge_refresh' });
            }
          } else {
            output = { ok: false, error: `Unknown tool: ${call.name}` };
          }
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(output),
          };
        })
      );

      finalInteraction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          ...inputSteps,
          ...(firstTurn.steps ?? []),
          ...resultSteps,
        ] as never,
        system_instruction: systemInstruction,
        ...(tools.length > 0 ? { tools: tools as never } : {}),
        generation_config: { thinking_level: 'low' },
        store: false,
      });
    }

    // Extract grounded citations if present
    for (const step of finalInteraction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                if (!sources.some((s) => s.url === ann.url)) {
                  sources.push({ url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }
    }

    const fullText =
      finalInteraction.output_text ||
      'I processed your request, though no text output was returned. Please try again.';

    // Emit text progressively in smooth chunks for immediate visual feedback
    const chunkSize = 48;
    for (let i = 0; i < fullText.length; i += chunkSize) {
      sendEvent({ type: 'delta', text: fullText.slice(i, i + chunkSize) });
    }
    if (sources.length > 0) {
      sendEvent({ type: 'sources', sources });
    }
    sendEvent({ type: 'done' });
    res.end();
  } catch (err) {
    const formatted = formatGeminiError(err);
    sendEvent({ type: 'error', error: formatted.message });
    res.end();
  }
});

// Server-side Text-to-Speech (gemini-3.8-flash-lite-tts, returns WAV)
app.post('/api/tts', optionalAuth, async (req, res) => {
  const parsed = TtsRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid TTS request.' });
    return;
  }
  const voice = ALLOWED_VOICES.has(parsed.data.voiceName)
    ? parsed.data.voiceName
    : 'Charon';

  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: parsed.data.text,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Calm, confident, polished personal AI assistant voice',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: parsed.data.language || 'en-US',
            voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'Voice synthesis returned no audio.' });
      return;
    }
    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Server-side Audio Transcription (gemini-3.5-transcribe)
app.post('/api/transcribe', optionalAuth, async (req, res) => {
  const parsed = TranscribeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid audio payload.' });
    return;
  }
  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: parsed.data.data,
          mime_type: parsed.data.mimeType,
        },
        {
          type: 'text',
          text: 'Transcribe this audio accurately without extra commentary.',
        },
      ],
      store: false,
    });
    res.json({ text: interaction.output_text?.trim() || '' });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Device Bridge Protected REST Routes (strict Firebase ID token auth required)
app.get('/api/bridge/state', requireAuth, (req, res) => {
  res.json(deviceBridge.getOwnerState(req.user!.uid));
});

app.post('/api/bridge/pair', requireAuth, (req, res) => {
  const parsed = PairingStartSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid pairing request details.' });
    return;
  }
  try {
    const pairing = deviceBridge.startPairing(req.user!.uid, parsed.data);
    res.status(201).json({ pairing, relayUrl: getRelayWsUrl(req) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start pairing.' });
  }
});

app.post('/api/bridge/pair/approve', requireAuth, (req, res) => {
  const parsed = PairingApproveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid approval payload.' });
    return;
  }
  try {
    const device = deviceBridge.approvePairing(
      req.user!.uid,
      parsed.data.code,
      parsed.data.capabilities
    );
    res.json({ device });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Approval failed.' });
  }
});

app.delete('/api/bridge/pair/:code', requireAuth, (req, res) => {
  const ok = deviceBridge.cancelPairing(req.user!.uid, String(req.params.code));
  res.json({ ok });
});

app.post('/api/bridge/execute', requireAuth, async (req, res) => {
  const parsed = ExecuteActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid device action payload.' });
    return;
  }
  const result = await deviceBridge.executeAction(
    req.user!.uid,
    parsed.data.deviceId,
    parsed.data.action,
    parsed.data.params
  );
  res.json(result);
});

app.post('/api/bridge/confirm', requireAuth, async (req, res) => {
  const schema = z.object({
    confirmationId: z.string().min(1).max(128),
    approved: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid confirmation request.' });
    return;
  }
  try {
    const result = await deviceBridge.resolveConfirmation(
      req.user!.uid,
      parsed.data.confirmationId,
      parsed.data.approved
    );
    res.json(result);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Confirmation not found.' });
  }
});

app.delete('/api/bridge/devices/:deviceId', requireAuth, (req, res) => {
  const ok = deviceBridge.disconnectDevice(req.user!.uid, String(req.params.deviceId));
  res.json({ ok });
});

app.delete('/api/bridge/devices/:deviceId/remove', requireAuth, (req, res) => {
  const ok = deviceBridge.removeDevice(req.user!.uid, String(req.params.deviceId));
  res.json({ ok });
});

app.post('/api/bridge/devices/notify', requireAuth, (req, res) => {
  const parsed = DeviceNotificationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid notification payload.' });
    return;
  }
  const result = deviceBridge.sendNotification(req.user!.uid, parsed.data.deviceId, {
    title: parsed.data.title,
    message: parsed.data.message,
    level: parsed.data.level,
  });
  if (!result.ok) {
    res.status(404).json(result);
    return;
  }
  res.json(result);
});

// Create HTTP server & WebSocket upgrade router
const server = http.createServer(app);
const liveWss = new WebSocketServer({ noServer: true });
const bridgeWss = new WebSocketServer({ noServer: true });
const agentWss = new WebSocketServer({ noServer: true });

function isAllowedOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser clients (e.g. desktop companion agent) omit Origin
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const reqHost = String(req.headers.host || '').toLowerCase();
    const envHost = process.env.APP_URL ? new URL(process.env.APP_URL).host.toLowerCase() : '';
    return originHost === fwdHost || originHost === reqHost || (Boolean(envHost) && originHost === envHost);
  } catch {
    return false;
  }
}

server.on('upgrade', async (req, socket, head) => {
  try {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = reqUrl.pathname;

    if (pathname === '/ws/agent') {
      agentWss.handleUpgrade(req, socket, head, (ws) => {
        agentWss.emit('connection', ws, req);
      });
      return;
    }

    if (pathname === '/ws/bridge') {
      if (!isAllowedOrigin(req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      bridgeWss.handleUpgrade(req, socket, head, (ws) => {
        bridgeWss.emit('connection', ws, req);
      });
      return;
    }

    if (pathname === '/ws/live') {
      if (!isAllowedOrigin(req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      liveWss.handleUpgrade(req, socket, head, (ws) => {
        liveWss.emit('connection', ws, req);
      });
      return;
    }

    socket.destroy();
  } catch {
    socket.destroy();
  }
});

// Companion Agent Outbound WSS
agentWss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
  const ip =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    undefined;
  deviceBridge.handleAgentSocket(ws, ip);
});

// Browser Device Bridge Realtime Sync WSS — authenticates strictly via in-band first message (never URL tokens)
bridgeWss.on('connection', (ws: WebSocket) => {
  let authenticated = false;
  const authTimer = setTimeout(() => {
    if (!authenticated) {
      try {
        ws.send(JSON.stringify({ type: 'bridge:auth_error', error: 'Authentication timeout.' }));
        ws.close(4001, 'Auth timeout');
      } catch {
        // ignore
      }
    }
  }, 6000);

  const onFirstMessage = async (raw: Buffer | ArrayBuffer | Buffer[]) => {
    if (authenticated) return;
    try {
      const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
      if (msg.type !== 'bridge:auth' || typeof msg.token !== 'string' || !msg.token) {
        ws.send(JSON.stringify({ type: 'bridge:auth_error', error: 'Authentication required.' }));
        ws.close(4001, 'Unauthorized');
        return;
      }
      const user = await verifyFirebaseIdToken(msg.token);
      if (!user || !user.emailVerified) {
        ws.send(JSON.stringify({ type: 'bridge:auth_error', error: 'Invalid or unverified session.' }));
        ws.close(4001, 'Unauthorized');
        return;
      }
      authenticated = true;
      clearTimeout(authTimer);
      ws.off('message', onFirstMessage);
      ws.send(JSON.stringify({ type: 'bridge:auth_ok' }));
      deviceBridge.registerBrowserSocket(user.uid, ws);
    } catch {
      ws.close(4001, 'Auth error');
    }
  };

  ws.on('message', onFirstMessage);
  ws.on('close', () => clearTimeout(authTimer));
});

// Real-time Gemini Live Duplex Voice & Vision WSS (gemini-4-live) — optional in-band token
liveWss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const requestedVoice = reqUrl.searchParams.get('voice') || 'Charon';
  const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Charon';
  const language = (reqUrl.searchParams.get('lang') || 'en-US').slice(0, 16);
  let user: VerifiedUser | null = null;
  let ownerId: string | null = null;
  const devices: ReturnType<typeof deviceBridge.getPromptDeviceSummaries> = [];

  const systemInstruction = buildOlivierSystemInstruction({
    userName: undefined,
    language,
    devices,
  });

  if (!process.env.GEMINI_API_KEY) {
    clientWs.send(
      JSON.stringify({
        type: 'error',
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable live voice.',
      })
    );
    clientWs.close();
    return;
  }

  let closed = false;
  let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

  const safeSend = (payload: Record<string, unknown>) => {
    if (!closed && clientWs.readyState === clientWs.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  try {
    liveSession = await liveAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } },
        },
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: ownerId ? [{ functionDeclarations: LIVE_DEVICE_DECLARATIONS }] : undefined,
        systemInstruction,
      },
      callbacks: {
        onmessage: async (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            safeSend({ type: 'input_transcript', text: content.inputTranscription.text });
          }
          if (content?.outputTranscription?.text) {
            safeSend({ type: 'output_transcript', text: content.outputTranscription.text });
          }
          if (content?.interrupted) {
            safeSend({ type: 'interrupted' });
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              safeSend({ type: 'audio', data: part.inlineData.data });
            }
          }
          if (content?.interactionStatus === InteractionStatus.IN_PROGRESS) {
            safeSend({ type: 'status', state: 'THINKING' });
          } else if (content?.interactionStatus === InteractionStatus.IDLE) {
            safeSend({ type: 'status', state: 'LISTENING' });
          }

          // Handle non-blocking live device tool calls (no scheduling field!)
          for (const call of message.toolCall?.functionCalls ?? []) {
            if (!liveSession) continue;
            let response: Record<string, unknown>;
            if (!ownerId) {
              response = { ok: false, error: 'Sign in with Google to use DEVICE BRIDGE.' };
            } else if (call.name === 'list_connected_devices') {
              response = { ok: true, devices: deviceBridge.getPromptDeviceSummaries(ownerId) };
            } else if (call.name === 'disconnect_device') {
              const args = (call.args || {}) as Record<string, unknown>;
              const ok = deviceBridge.disconnectDevice(ownerId, String(args.deviceId || ''));
              response = ok
                ? { ok: true, message: 'Device disconnected and session token revoked.' }
                : { ok: false, error: 'Device not found.' };
            } else if (call.name === 'execute_device_action') {
              const args = (call.args || {}) as Record<string, unknown>;
              const cap = CapabilitySchema.safeParse(args.action);
              if (!cap.success) {
                response = { ok: false, error: 'Action not permitted.' };
              } else {
                safeSend({ type: 'status', state: 'EXECUTING' });
                const params: Record<string, unknown> = {};
                if (typeof args.target === 'string') params.target = args.target;
                if (typeof args.secondary === 'string') params.secondary = args.secondary;
                response = await deviceBridge.executeAction(
                  ownerId,
                  String(args.deviceId || ''),
                  cap.data,
                  params
                );
              }
            } else {
              response = { ok: false, error: `Unknown tool: ${call.name}` };
            }
            liveSession.sendToolResponse({
              functionResponses: [
                {
                  id: call.id,
                  name: call.name,
                  response,
                },
              ],
            });
          }
        },
        onerror: (err) => {
          const msg = err instanceof Error ? err.message : 'Live voice stream error.';
          safeSend({ type: 'error', error: msg });
        },
        onclose: () => {
          safeSend({ type: 'closed' });
        },
      },
    });

    safeSend({ type: 'ready', voiceName });

    clientWs.on('message', async (raw) => {
      if (!liveSession || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          audio?: string;
          video?: string;
          text?: string;
          systemUpdate?: string;
        };
        if (msg.type === 'live:auth' && typeof msg.token === 'string' && msg.token && !ownerId) {
          const verified = await verifyFirebaseIdToken(msg.token);
          if (verified?.emailVerified) {
            user = verified;
            ownerId = verified.uid;
          }
          return;
        }
        if (msg.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.video) {
          liveSession.sendRealtimeInput({
            video: { data: msg.video, mimeType: 'image/jpeg' },
          });
        } else if (msg.text) {
          liveSession.sendRealtimeInput({ text: msg.text });
        } else if (msg.systemUpdate && typeof msg.systemUpdate === 'string') {
          liveSession.sendContextUpdate({ systemInstruction: `${systemInstruction}\n\n${msg.systemUpdate.slice(0, 1200)}` });
        }
      } catch {
        // ignore malformed frames
      }
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    safeSend({ type: 'error', error: formatted.message });
    clientWs.close();
  }

  clientWs.on('close', () => {
    closed = true;
    try {
      liveSession?.close();
    } catch {
      // ignore close errors
    }
    liveSession = null;
  });
});

// Mount Vite dev middleware or production static assets
const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`OLIVIER 1.0 server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start OLIVIER server:', err);
  process.exit(1);
});
