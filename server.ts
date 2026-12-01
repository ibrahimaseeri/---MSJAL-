import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 4; // 4 hours

interface ClaimedCredential {
  salt: string;
  hash: string;
}

interface StudioPolicy {
  maxRecordingMinutes: number;
  allowImport: boolean;
  defaultBitrate: 96000 | 192000 | 320000;
  announcement: string;
  updatedAt: number;
}

let claimedCredential: ClaimedCredential | null = null;
const revokedTokens = new Set<string>();

let studioPolicy: StudioPolicy = {
  maxRecordingMinutes: 60,
  allowImport: true,
  defaultBitrate: 192000,
  announcement: '',
  updatedAt: Date.now(),
};

function getConfiguredPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function constantTimeMatchPlain(input: string, target: string): boolean {
  const a = crypto.createHash('sha256').update(input, 'utf8').digest();
  const b = crypto.createHash('sha256').update(target, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function hashPasscode(passcode: string, saltHex: string): string {
  return crypto.scryptSync(passcode, saltHex, 64).toString('hex');
}

function verifyClaimedPasscode(passcode: string, cred: ClaimedCredential): boolean {
  const derived = Buffer.from(hashPasscode(passcode, cred.salt), 'hex');
  const stored = Buffer.from(cred.hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function createAdminToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(
    JSON.stringify({ role: 'admin', exp: expiresAt, jti: nonce })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifyAdminToken(token: string): boolean {
  if (!token || revokedTokens.has(token)) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'جلسة الإدارة غير صالحة أو منتهية.' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Admin status endpoint
  app.get('/api/admin/status', (req, res) => {
    const configured = getConfiguredPasscode().length > 0;
    const claimed = claimedCredential !== null;
    const token = extractBearerToken(req);
    const authenticated = verifyAdminToken(token);
    res.json({ configured, claimed, authenticated });
  });

  // One-time bootstrap claim when ADMIN_PASSCODE is unset in preview
  app.post('/api/admin/claim', (req, res) => {
    if (getConfiguredPasscode().length > 0 || claimedCredential !== null) {
      res.status(409).json({
        error: 'تم تعيين رمز الإدارة مسبقاً. يرجى استخدام نموذج التحقق.',
      });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 6 || passcode.length > 128) {
      res.status(400).json({
        error: 'يجب أن يتكون رمز الإدارة من 6 أحرف على الأقل.',
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasscode(passcode, salt);
    claimedCredential = { salt, hash };

    const session = createAdminToken();
    res.json(session);
  });

  // Verify admin passcode
  app.post('/api/admin/verify', (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode || passcode.length > 128) {
      res.status(400).json({ error: 'يرجى إدخال رمز الدخول.' });
      return;
    }

    const envPasscode = getConfiguredPasscode();
    let valid = false;

    if (envPasscode.length > 0) {
      valid = constantTimeMatchPlain(passcode, envPasscode);
    } else if (claimedCredential !== null) {
      valid = verifyClaimedPasscode(passcode, claimedCredential);
    } else {
      res.status(409).json({
        error: 'لم يتم تعيين رمز الإدارة بعد.',
      });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'رمز الدخول غير صحيح.' });
      return;
    }

    const session = createAdminToken();
    res.json(session);
  });

  // Verify Google Firebase ID token for root admin email
  app.post('/api/admin/verify-google', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken || idToken.length > 8192) {
      res.status(400).json({ error: 'رمز التحقق من Google غير صالح.' });
      return;
    }

    try {
      const segments = idToken.split('.');
      if (segments.length !== 3) {
        res.status(401).json({ error: 'صيغة الرمز غير صالحة.' });
        return;
      }

      const [headerB64, payloadB64, sigB64] = segments;
      const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
        alg?: string;
        kid?: string;
      };
      const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
        aud?: string;
        iss?: string;
        exp?: number;
        iat?: number;
        sub?: string;
        email?: string;
        email_verified?: boolean;
      };

      const projectId = 'carbide-helper-xg33w';
      const nowSec = Math.floor(Date.now() / 1000);
      if (
        header.alg !== 'RS256' ||
        !header.kid ||
        payload.aud !== projectId ||
        payload.iss !== `https://securetoken.google.com/${projectId}` ||
        !payload.sub ||
        typeof payload.exp !== 'number' ||
        payload.exp <= nowSec
      ) {
        res.status(401).json({ error: 'تعذر التحقق من صلاحية جلسة Google.' });
        return;
      }

      const certsRes = await fetch(
        'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
      );
      if (!certsRes.ok) {
        res.status(502).json({ error: 'تعذر جلب مفاتيح التحقق من Google.' });
        return;
      }
      const certs = (await certsRes.json()) as Record<string, string>;
      const pem = certs[header.kid];
      if (!pem) {
        res.status(401).json({ error: 'مفتاح التوقيع غير معروف.' });
        return;
      }

      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${headerB64}.${payloadB64}`);
      const sigValid = verifier.verify(pem, Buffer.from(sigB64, 'base64url'));
      if (!sigValid) {
        res.status(401).json({ error: 'توقيع Google غير صالح.' });
        return;
      }

      if (
        payload.email?.toLowerCase() !== 'alaseeri07@gmail.com' ||
        payload.email_verified !== true
      ) {
        res.status(403).json({ error: 'هذا الحساب غير مخوّل بصلاحيات الإدارة.' });
        return;
      }

      const session = createAdminToken();
      res.json(session);
    } catch {
      res.status(401).json({ error: 'تعذر التحقق من حساب Google الإداري.' });
    }
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokedTokens.add(token);
    res.json({ ok: true });
  });

  // Public read of global studio policy
  app.get('/api/admin/settings', (_req, res) => {
    res.json(studioPolicy);
  });

  // Admin-protected update of studio policy
  app.put('/api/admin/settings', requireAdminAuth, (req, res) => {
    const body = req.body as Record<string, unknown>;
    const maxMinutes = Number(body?.maxRecordingMinutes);
    const allowImport = body?.allowImport;
    const defaultBitrate = Number(body?.defaultBitrate);
    const announcement = typeof body?.announcement === 'string' ? body.announcement.trim() : '';

    if (!Number.isFinite(maxMinutes) || maxMinutes < 1 || maxMinutes > 240) {
      res.status(400).json({ error: 'الحد الأقصى للمدة يجب أن يكون بين 1 و 240 دقيقة.' });
      return;
    }
    if (typeof allowImport !== 'boolean') {
      res.status(400).json({ error: 'قيمة السماح بالاستيراد غير صالحة.' });
      return;
    }
    if (defaultBitrate !== 96000 && defaultBitrate !== 192000 && defaultBitrate !== 320000) {
      res.status(400).json({ error: 'قيمة معدل البت الافتراضي غير صالحة.' });
      return;
    }
    if (announcement.length > 300) {
      res.status(400).json({ error: 'نص الإعلان يجب ألا يتجاوز 300 حرف.' });
      return;
    }

    studioPolicy = {
      maxRecordingMinutes: Math.round(maxMinutes),
      allowImport,
      defaultBitrate: defaultBitrate as 96000 | 192000 | 320000,
      announcement,
      updatedAt: Date.now(),
    };
    res.json(studioPolicy);
  });

  const isProd =
    process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE);
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
