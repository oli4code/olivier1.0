import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface VerifiedUser {
  uid: string;
  email?: string;
  name?: string;
  emailVerified: boolean;
}

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedKeys: Map<string, crypto.KeyObject> = new Map();
let cacheExpiresAt = 0;

function getProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID;
  }
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
    projectId?: string;
  };
  if (!raw.projectId) {
    throw new Error('Missing projectId in firebase-applet-config.json');
  }
  return raw.projectId;
}

const PROJECT_ID = getProjectId();

async function fetchJwks(): Promise<Map<string, crypto.KeyObject>> {
  if (cachedKeys.size > 0 && Date.now() < cacheExpiresAt) {
    return cachedKeys;
  }
  const res = await fetch(JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
  }
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 3600) : 1800;

  const data = (await res.json()) as { keys: JwkKey[] };
  const next = new Map<string, crypto.KeyObject>();
  for (const jwk of data.keys || []) {
    if (jwk.kid && jwk.kty === 'RSA' && jwk.n && jwk.e) {
      const keyObj = crypto.createPublicKey({
        key: { kty: 'RSA', n: jwk.n, e: jwk.e },
        format: 'jwk',
      });
      next.set(jwk.kid, keyObj);
    }
  }
  cachedKeys = next;
  cacheExpiresAt = Date.now() + maxAgeSec * 1000;
  return cachedKeys;
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

/**
 * Cryptographically verifies a Firebase Auth ID Token (RS256) against Google's
 * public JWKS certificates. Requires no IAM or Admin SDK credentials.
 */
export async function verifyFirebaseIdToken(
  token: string
): Promise<VerifiedUser | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf-8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    let keys = await fetchJwks();
    let pubKey = keys.get(header.kid);
    if (!pubKey) {
      cacheExpiresAt = 0;
      keys = await fetchJwks();
      pubKey = keys.get(header.kid);
    }
    if (!pubKey) return null;

    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf-8');
    const signature = base64UrlDecode(parts[2]);
    const valid = crypto.verify('RSA-SHA256', signingInput, pubKey, signature);
    if (!valid) return null;

    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf-8')) as {
      iss?: string;
      aud?: string;
      exp?: number;
      iat?: number;
      sub?: string;
      email?: string;
      name?: string;
      email_verified?: boolean;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${PROJECT_ID}`) {
      return null;
    }
    if (!payload.sub || payload.sub.length > 128) return null;
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (!payload.iat || payload.iat > nowSec + 300) return null;

    return {
      uid: payload.sub,
      email: payload.email,
      name: payload.name,
      emailVerified: payload.email_verified === true,
    };
  } catch {
    return null;
  }
}

export function extractBearerToken(headerValue?: string): string | null {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const match = headerValue.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}
