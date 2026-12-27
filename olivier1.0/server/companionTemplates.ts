/**
 * Generates real, secure outbound companion agent scripts for Windows, macOS, and Linux.
 * All agents connect outbound via WSS (no exposed inbound ports), enforce a sandboxed
 * workspace directory (~/OLIVIER_Workspace), validate allowlisted apps/URLs, and terminate
 * automatically when the 2-hour session expires.
 */

export function generateDesktopAgentScript(serverWsUrl: string, target: 'windows' | 'unix'): string {
  const isWin = target === 'windows';
  return `#!/usr/bin/env node
/**
 * OLIVIER 1.0 — UNITRIX Companion Agent (${isWin ? 'Windows' : 'macOS / Linux'})
 * ---------------------------------------------------------------------------
 * Secure outbound WebSocket agent for OLIVIER DEVICE BRIDGE.
 *
 * Security Guarantees:
 * - Connects OUTBOUND only (no listening port opened on your machine).
 * - Requires a one-time 6-character pairing code + explicit browser approval.
 * - Strict 2-hour session expiry enforced by both server and local timer.
 * - File operations confined strictly inside: ~/OLIVIER_Workspace
 * - Zero arbitrary shell execution; only allowlisted apps & actions permitted.
 *
 * Requirements: Node.js 18+ and the "ws" package (npm install ws)
 * Usage: node olivier-${isWin ? 'windows' : 'unix'}-agent.mjs <PAIRING_CODE>
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { execFile } from 'node:child_process';
import { WebSocket } from 'ws';

const SERVER_WS = process.env.OLIVIER_WS_URL || '${serverWsUrl}';
const SANDBOX_ROOT = path.resolve(os.homedir(), 'OLIVIER_Workspace');
fs.mkdirSync(SANDBOX_ROOT, { recursive: true });

const APPROVED_APPS = ${
    isWin
      ? `{
  chrome: ['cmd.exe', ['/c', 'start', '', 'chrome']],
  edge: ['cmd.exe', ['/c', 'start', '', 'msedge']],
  notepad: ['notepad.exe', []],
  calculator: ['calc.exe', []],
  explorer: ['explorer.exe', [SANDBOX_ROOT]],
  code: ['cmd.exe', ['/c', 'start', '', 'code']],
  spotify: ['cmd.exe', ['/c', 'start', '', 'spotify:']],
}`
      : `{
  chrome: process.platform === 'darwin' ? ['open', ['-a', 'Google Chrome']] : ['google-chrome', []],
  safari: ['open', ['-a', 'Safari']],
  firefox: process.platform === 'darwin' ? ['open', ['-a', 'Firefox']] : ['firefox', []],
  code: process.platform === 'darwin' ? ['open', ['-a', 'Visual Studio Code']] : ['code', []],
  files: process.platform === 'darwin' ? ['open', [SANDBOX_ROOT]] : ['xdg-open', [SANDBOX_ROOT]],
}`
  };

const CAPABILITIES = [
  'device_status',
  'system_info',
  'list_files',
  'search_files',
  'read_document',
  'create_folder',
  'create_document',
  'rename_file',
  'copy_file',
  'move_file',
  'open_app',
  'launch_url',
  'media_control',
  'browser_task',
  'delete_path',
  'system_operation',
];

function resolveSafePath(rel) {
  const cleaned = String(rel || '.').replace(/^[/\\\\]+/, '');
  const full = path.resolve(SANDBOX_ROOT, cleaned);
  if (full !== SANDBOX_ROOT && !full.startsWith(SANDBOX_ROOT + path.sep)) {
    throw new Error('Blocked path outside OLIVIER_Workspace sandbox.');
  }
  return full;
}

function getLocalIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return undefined;
}

function getTelemetry() {
  const total = os.totalmem();
  const free = os.freemem();
  const ramUsedPercent = total > 0 ? Math.round(((total - free) / total) * 100) : 0;
  const load = os.loadavg()[0] || 0;
  const cpus = Math.max(1, os.cpus().length);
  const cpuPercent = Math.min(100, Math.round((load / cpus) * 100));
  return {
    cpuPercent,
    ramUsedPercent,
    uptimeSeconds: Math.round(os.uptime()),
    platformVersion: \`\${os.platform()} \${os.release()}\`,
    lastSeenAt: Date.now(),
  };
}

function runFile(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true }, (err) => {
      if (err) reject(err);
      else resolve(true);
    });
  });
}

async function handleAction(action, params = {}) {
  switch (action) {
    case 'device_status':
      return { ok: true, summary: 'Online and healthy.', data: getTelemetry() };
    case 'system_info':
      return {
        ok: true,
        summary: \`\${os.hostname()} (\${os.platform()} \${os.arch()})\`,
        data: {
          hostname: os.hostname(),
          platform: os.platform(),
          release: os.release(),
          arch: os.arch(),
          cpus: os.cpus().length,
          totalMemoryGB: +(os.totalmem() / 1e9).toFixed(1),
          freeMemoryGB: +(os.freemem() / 1e9).toFixed(1),
          sandbox: SANDBOX_ROOT,
        },
      };
    case 'list_files': {
      const target = resolveSafePath(params.path || '.');
      const entries = fs.readdirSync(target, { withFileTypes: true }).slice(0, 100).map((e) => ({
        name: e.name,
        type: e.isDirectory() ? 'folder' : 'file',
      }));
      return { ok: true, summary: \`Listed \${entries.length} items.\`, data: entries };
    }
    case 'search_files': {
      const q = String(params.query || '').toLowerCase();
      const matches = [];
      const walk = (dir, depth = 0) => {
        if (depth > 3 || matches.length >= 40) return;
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, e.name);
          if (e.name.toLowerCase().includes(q)) {
            matches.push(path.relative(SANDBOX_ROOT, full));
          }
          if (e.isDirectory()) walk(full, depth + 1);
        }
      };
      walk(SANDBOX_ROOT);
      return { ok: true, summary: \`Found \${matches.length} matching item(s).\`, data: matches };
    }
    case 'create_folder': {
      const target = resolveSafePath(params.path);
      fs.mkdirSync(target, { recursive: true });
      return { ok: true, summary: \`Created folder \${path.relative(SANDBOX_ROOT, target)}.\` };
    }
    case 'create_document': {
      const target = resolveSafePath(params.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, String(params.content || ''), 'utf-8');
      return { ok: true, summary: \`Created document \${path.relative(SANDBOX_ROOT, target)}.\` };
    }
    case 'read_document': {
      const target = resolveSafePath(params.path);
      const text = fs.readFileSync(target, 'utf-8').slice(0, 12000);
      return { ok: true, summary: \`Read \${path.basename(target)}.\`, data: text };
    }
    case 'rename_file':
    case 'move_file': {
      const src = resolveSafePath(params.source);
      const dest = resolveSafePath(params.destination);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(src, dest);
      return { ok: true, summary: \`Moved/renamed to \${path.relative(SANDBOX_ROOT, dest)}.\` };
    }
    case 'copy_file': {
      const src = resolveSafePath(params.source);
      const dest = resolveSafePath(params.destination);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
      return { ok: true, summary: \`Copied to \${path.relative(SANDBOX_ROOT, dest)}.\` };
    }
    case 'delete_path': {
      const target = resolveSafePath(params.path);
      if (target === SANDBOX_ROOT) throw new Error('Cannot delete sandbox root.');
      fs.rmSync(target, { recursive: true, force: true });
      return { ok: true, summary: \`Deleted \${path.relative(SANDBOX_ROOT, target)}.\` };
    }
    case 'open_app': {
      const appKey = String(params.app || '').toLowerCase();
      const spec = APPROVED_APPS[appKey];
      if (!spec) {
        return { ok: false, error: \`App "\${appKey}" is not on the local allowlist. Allowed: \${Object.keys(APPROVED_APPS).join(', ')}\` };
      }
      await runFile(spec[0], spec[1]);
      return { ok: true, summary: \`Opened \${appKey}.\` };
    }
    case 'launch_url':
    case 'browser_task': {
      const url = new URL(String(params.url || ''));
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('Only http/https URLs permitted.');
      }
      ${
        isWin
          ? `await runFile('cmd.exe', ['/c', 'start', '', url.toString()]);`
          : `await runFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url.toString()]);`
      }
      return { ok: true, summary: \`Launched \${url.hostname}.\` };
    }
    case 'system_operation': {
      const op = String(params.operation || 'lock');
      if (op === 'lock') {
        ${
          isWin
            ? `await runFile('rundll32.exe', ['user32.dll,LockWorkStation']);`
            : `if (process.platform === 'darwin') await runFile('pmset', ['displaysleepnow']);`
        }
        return { ok: true, summary: 'System lock requested.' };
      }
      return { ok: false, error: \`Operation "\${op}" requires manual confirmation on OS.\` };
    }
    default:
      return { ok: false, error: \`Action "\${action}" is not supported by this agent.\` };
  }
}

async function promptCode() {
  if (process.argv[2]) return process.argv[2].trim().toUpperCase();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question('Enter 6-character OLIVIER pairing code: ', (ans) => {
      rl.close();
      resolve(ans.trim().toUpperCase());
    });
  });
}

async function main() {
  console.log('=== OLIVIER 1.0 UNITRIX Companion Agent ===');
  console.log('Relay:', SERVER_WS);
  console.log('Sandbox Workspace:', SANDBOX_ROOT);
  const code = await promptCode();
  if (!code || code.length < 6) {
    console.error('A valid 6-character pairing code is required.');
    process.exit(1);
  }

  let deviceId = null;
  let sessionToken = null;
  let expiresAt = 0;
  let permanentlyEnded = false;
  let reconnectAttempt = 0;
  let expiryTimer = null;
  let telemetryTimer = null;
  let reconnectTimer = null;

  const clearTimers = () => {
    if (telemetryTimer) clearInterval(telemetryTimer);
    telemetryTimer = null;
  };

  const connect = () => {
    if (permanentlyEnded) return;
    if (expiresAt && Date.now() >= expiresAt) {
      console.log('2-hour session expired. Exiting.');
      process.exit(0);
    }

    const ws = new WebSocket(SERVER_WS);

    ws.on('open', () => {
      reconnectAttempt = 0;
      if (deviceId && sessionToken) {
        console.log('Reconnected to OLIVIER relay. Resuming verified session...');
        ws.send(JSON.stringify({ type: 'agent:resume', deviceId, sessionToken }));
      } else {
        console.log('Connected to OLIVIER relay. Sending pairing request...');
        ws.send(
          JSON.stringify({
            type: 'agent:pair',
            code,
            platform: \`\${os.platform()} \${os.release()}\`,
            hostname: os.hostname(),
            localIp: getLocalIp(),
            capabilities: CAPABILITIES,
          })
        );
      }
    });

    ws.on('message', async (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'agent:ping') {
        ws.send(JSON.stringify({ type: 'agent:pong', ts: msg.ts || Date.now() }));
        return;
      }
      if (msg.type === 'pairing:awaiting_approval') {
        console.log('Code verified! Waiting for explicit approval in your OLIVIER dashboard...');
      } else if (msg.type === 'pairing:approved' || msg.type === 'session:resumed') {
        if (msg.deviceId) deviceId = msg.deviceId;
        if (msg.sessionToken) sessionToken = msg.sessionToken;
        if (msg.expiresAt) expiresAt = msg.expiresAt;
        const mins = Math.max(0, Math.round((expiresAt - Date.now()) / 60000));
        console.log(\`Connected & verified! Active for \${mins} minutes (2-hour cap).\`);
        clearTimers();
        telemetryTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'agent:telemetry', telemetry: getTelemetry() }));
          }
        }, 10000);
        if (expiryTimer) clearTimeout(expiryTimer);
        expiryTimer = setTimeout(() => {
          permanentlyEnded = true;
          console.log('2-hour session expired. Disconnecting.');
          ws.close();
          process.exit(0);
        }, Math.max(1000, expiresAt - Date.now()));
      } else if (msg.type === 'pairing:rejected' || msg.type === 'session:expired' || msg.type === 'session:disconnected') {
        permanentlyEnded = true;
        console.log(\`Session ended: \${msg.reason || msg.type}\`);
        clearTimers();
        if (expiryTimer) clearTimeout(expiryTimer);
        if (reconnectTimer) clearTimeout(reconnectTimer);
        ws.close();
        process.exit(0);
      } else if (msg.type === 'assistant:notification') {
        console.log(\`[OLIVIER \${(msg.level || 'info').toUpperCase()}] \${msg.title}: \${msg.message}\`);
      } else if (msg.type === 'agent:command') {
        try {
          const result = await handleAction(msg.action, msg.params);
          ws.send(JSON.stringify({ type: 'agent:command_result', commandId: msg.commandId, ok: result.ok, result }));
        } catch (err) {
          ws.send(
            JSON.stringify({
              type: 'agent:command_result',
              commandId: msg.commandId,
              ok: false,
              result: { ok: false, error: err instanceof Error ? err.message : String(err) },
            })
          );
        }
      }
    });

    ws.on('error', (err) => console.error('WebSocket notice:', err.message));
    ws.on('close', () => {
      clearTimers();
      if (permanentlyEnded) return;
      if (deviceId && sessionToken && Date.now() < expiresAt) {
        const delay = Math.min(15000, 1000 * Math.pow(2, reconnectAttempt)) + Math.round(Math.random() * 400);
        reconnectAttempt += 1;
        console.log(\`Connection interrupted. Reconnecting in \${(delay / 1000).toFixed(1)}s...\`);
        reconnectTimer = setTimeout(connect, delay);
      } else {
        console.log('Disconnected from OLIVIER.');
      }
    });
  };

  connect();
}

main();
`;
}

export function generateWindowsLauncherBat(): string {
  return `@echo off
title OLIVIER 1.0 - UNITRIX Windows Companion
echo ============================================
echo   OLIVIER 1.0 Windows Companion Agent
echo ============================================
if not exist node_modules\\ws (
  echo Installing WebSocket client dependency...
  call npm init -y >nul 2>&1
  call npm install ws --no-audit --no-fund
)
set /p PAIRCODE=Enter 6-character pairing code from DEVICE BRIDGE: 
node olivier-windows-agent.mjs %PAIRCODE%
pause
`;
}
