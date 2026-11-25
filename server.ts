import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
const OTP_SECRET =
  process.env.OTP_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface AuthedRequest extends Request {
  authUser?: VerifiedAuthUser;
}

// ---------------------------------------------------------------------------
// Rate Limiter (Sliding Window per IP)
// ---------------------------------------------------------------------------
function createRateLimiter(windowMs: number, maxRequests: number) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.ip ||
      'unknown';
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      res.status(429).json({
        error: 'Demasiadas solicitudes. Por favor espera un momento e intenta de nuevo.',
      });
      return;
    }
    recent.push(now);
    hits.set(ip, recent);
    next();
  };
}

// ---------------------------------------------------------------------------
// Firebase ID Token Verification (RS256 against Google x509 public certs)
// ---------------------------------------------------------------------------
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('No se pudieron obtener los certificados de autenticación.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number.parseInt(maxAgeMatch[1], 10) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedAuthUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Token inválido.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritmo de token no válido.');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Certificado de firma no encontrado.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isSignatureValid = verifier.verify(certPem, decodeBase64Url(signatureB64));
  if (!isSignatureValid) {
    throw new Error('Firma de token inválida.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (
    payload.aud !== firebaseConfig.projectId ||
    payload.iss !== expectedIssuer ||
    !payload.sub ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300
  ) {
    throw new Error('Claims de token expirados o inválidos.');
  }

  if (!payload.email || payload.email_verified !== true) {
    throw new Error('El correo de la cuenta debe estar verificado.');
  }

  return {
    uid: payload.sub,
    email: payload.email,
    emailVerified: true,
  };
}

async function requireFirebaseAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesión requerida. Inicia sesión para continuar.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  try {
    req.authUser = await verifyFirebaseIdToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Sesión inválida o expirada.' });
  }
}

// ---------------------------------------------------------------------------
// OTP Verification Store (Rate-limited, HMAC-hashed, 5-min TTL)
// ---------------------------------------------------------------------------
interface OtpRecord {
  codeHash: string;
  fullPhone: string;
  expiresAt: number;
  attempts: number;
}

const otpStore = new Map<string, OtpRecord>();

function hashOtp(uid: string, fullPhone: string, code: string): string {
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`${uid}:${fullPhone}:${code}`)
    .digest('hex');
}

// ---------------------------------------------------------------------------
// Image Magic Bytes Validator
// ---------------------------------------------------------------------------
function detectSafeImageFormat(
  buf: Buffer
): { ext: '.jpg' | '.png' | '.webp'; mime: string } | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { ext: '.png', mime: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  const generalApiLimiter = createRateLimiter(60_000, 90);
  const otpRequestLimiter = createRateLimiter(5 * 60_000, 6);
  const otpVerifyLimiter = createRateLimiter(5 * 60_000, 12);
  const uploadLimiter = createRateLimiter(60_000, 25);

  app.use('/api', generalApiLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // WhatsApp / SMS OTP Verification Endpoints (Authenticated + Rate-Limited)
  // -------------------------------------------------------------------------
  app.post(
    '/api/otp/request',
    otpRequestLimiter,
    requireFirebaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const uid = req.authUser!.uid;
      const countryCode = String(req.body?.countryCode || '').trim();
      const rawPhone = String(req.body?.phone || '').replace(/\D/g, '');

      if (!/^\+[0-9]{1,4}$/.test(countryCode) || !/^[0-9]{6,15}$/.test(rawPhone)) {
        res.status(400).json({
          error: 'Ingresa un código de país válido y un número de WhatsApp de 6 a 15 dígitos.',
        });
        return;
      }

      const fullPhone = `${countryCode} ${rawPhone}`;
      const digitsOnly = `${countryCode.replace(/\D/g, '')}${rawPhone}`;
      const code = String(crypto.randomInt(100000, 999999));

      otpStore.set(uid, {
        codeHash: hashOtp(uid, digitsOnly, code),
        fullPhone,
        expiresAt: Date.now() + 5 * 60_000,
        attempts: 0,
      });

      const waToken = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
      const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

      if (waToken && waPhoneId) {
        try {
          const waResp = await fetch(
            `https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${waToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: digitsOnly,
                type: 'text',
                text: {
                  body: `Tu código de verificación para Catálogo 505 es: ${code}. Expira en 5 minutos.`,
                },
              }),
            }
          );

          if (waResp.ok) {
            res.json({
              sent: true,
              deliveryMode: 'whatsapp_cloud',
              expiresInSeconds: 300,
            });
            return;
          }
        } catch {
          // Fall through to preview verification fallback if gateway is unreachable
        }
      }

      res.json({
        sent: true,
        deliveryMode: 'preview_otp',
        expiresInSeconds: 300,
        previewCode: code,
        whatsappCheckUrl: `https://wa.me/${digitsOnly}?text=${encodeURIComponent(
          `Código de verificación Catálogo 505: ${code}`
        )}`,
      });
    }
  );

  app.post(
    '/api/otp/verify',
    otpVerifyLimiter,
    requireFirebaseAuth,
    (req: AuthedRequest, res: Response) => {
      const uid = req.authUser!.uid;
      const countryCode = String(req.body?.countryCode || '').trim();
      const rawPhone = String(req.body?.phone || '').replace(/\D/g, '');
      const code = String(req.body?.code || '').trim();

      if (!/^[0-9]{6}$/.test(code)) {
        res.status(400).json({ error: 'El código OTP debe tener 6 dígitos.' });
        return;
      }

      const record = otpStore.get(uid);
      if (!record) {
        res.status(400).json({ error: 'Solicita un nuevo código de verificación.' });
        return;
      }

      if (Date.now() > record.expiresAt) {
        otpStore.delete(uid);
        res.status(400).json({ error: 'El código expiró. Solicita uno nuevo.' });
        return;
      }

      if (record.attempts >= 5) {
        otpStore.delete(uid);
        res.status(429).json({ error: 'Demasiados intentos fallidos. Solicita un nuevo código.' });
        return;
      }

      const digitsOnly = `${countryCode.replace(/\D/g, '')}${rawPhone}`;
      const expectedHash = Buffer.from(record.codeHash, 'hex');
      const incomingHash = Buffer.from(hashOtp(uid, digitsOnly, code), 'hex');

      if (
        expectedHash.length !== incomingHash.length ||
        !crypto.timingSafeEqual(expectedHash, incomingHash)
      ) {
        record.attempts += 1;
        res.status(400).json({ error: 'Código incorrecto. Verifica e intenta nuevamente.' });
        return;
      }

      otpStore.delete(uid);
      res.json({
        verified: true,
        fullPhone: record.fullPhone,
        countryCode,
      });
    }
  );

  // -------------------------------------------------------------------------
  // Authenticated, Magic-Byte Validated Image Upload & User-Scoped Storage
  // -------------------------------------------------------------------------
  app.post(
    '/api/media/upload',
    uploadLimiter,
    requireFirebaseAuth,
    (req: AuthedRequest, res: Response) => {
      const uid = req.authUser!.uid;
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(uid)) {
        res.status(400).json({ error: 'Identificador de usuario inválido.' });
        return;
      }

      const rawDataUrl = String(req.body?.dataUrl || '');
      const match = rawDataUrl.match(/^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        res.status(400).json({
          error: 'Formato inválido. Solo se permiten imágenes JPG, PNG o WebP.',
        });
        return;
      }

      const buf = Buffer.from(match[1], 'base64');
      const maxBytes = 2 * 1024 * 1024;
      if (buf.length === 0 || buf.length > maxBytes) {
        res.status(400).json({
          error: 'La imagen supera el tamaño máximo permitido de 2 MB.',
        });
        return;
      }

      const detected = detectSafeImageFormat(buf);
      if (!detected) {
        res.status(400).json({
          error: 'El archivo no corresponde a una imagen JPG, PNG o WebP válida.',
        });
        return;
      }

      const userDir = path.resolve(UPLOADS_DIR, uid);
      if (!userDir.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(403).json({ error: 'Ruta de almacenamiento no permitida.' });
        return;
      }
      if (!fs.existsSync(userDir)) {
        fs.mkdirSync(userDir, { recursive: true });
      }

      const fileName = `${crypto.randomUUID()}${detected.ext}`;
      const targetPath = path.resolve(userDir, fileName);
      if (!targetPath.startsWith(userDir + path.sep)) {
        res.status(403).json({ error: 'Nombre de archivo no permitido.' });
        return;
      }

      fs.writeFileSync(targetPath, buf);
      res.json({
        url: `/uploads/${uid}/${fileName}`,
        bytes: buf.length,
        mime: detected.mime,
      });
    }
  );

  app.get('/uploads/:uid/:filename', (req: Request, res: Response) => {
    const uid = String(req.params.uid || '');
    const filename = String(req.params.filename || '');

    if (
      !/^[a-zA-Z0-9_\-]{1,128}$/.test(uid) ||
      !/^[a-f0-9\-]+\.(jpg|png|webp)$/.test(filename)
    ) {
      res.status(400).end();
      return;
    }

    const userDir = path.resolve(UPLOADS_DIR, uid);
    const filePath = path.resolve(userDir, filename);
    if (
      !userDir.startsWith(UPLOADS_DIR + path.sep) ||
      !filePath.startsWith(userDir + path.sep) ||
      !fs.existsSync(filePath)
    ) {
      res.status(404).end();
      return;
    }

    const ext = path.extname(filename);
    const mime =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(filePath);
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Catalog platform server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
