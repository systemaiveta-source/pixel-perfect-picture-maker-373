import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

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
// Supabase Auth JWT Verification
// ---------------------------------------------------------------------------
async function verifySupabaseAccessToken(token: string): Promise<VerifiedAuthUser> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const publishableKey = process.env.SUPABASE_ANON_KEY?.trim() || process.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !publishableKey) {
    throw new Error('La autenticación de Supabase no está configurada en el servidor.');
  }
  const response = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
    headers: { apikey: publishableKey, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('Token de Supabase inválido o vencido.');
  const user = await response.json() as {
    id?: string;
    email?: string;
    email_confirmed_at?: string | null;
    phone?: string;
    phone_confirmed_at?: string | null;
  };
  if (!user.id) throw new Error('Usuario de Supabase inválido.');
  return {
    uid: user.id,
    email: user.email || '',
    emailVerified: Boolean(user.email_confirmed_at || user.phone_confirmed_at),
  };
}

async function requireSupabaseAuth(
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
    req.authUser = await verifySupabaseAccessToken(token);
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
  console.log('WhatsShop startup: initializing Express');
  const app = express();
  const portArgumentIndex = process.argv.indexOf('--port');
  const argumentPort = portArgumentIndex >= 0 ? process.argv[portArgumentIndex + 1] : undefined;
  const PORT = Number.parseInt(argumentPort || process.env.PORT || '3000', 10);
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error('La variable PORT debe contener un puerto TCP válido.');
  }

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // The public app shell is delivered by a static CDN. This CORS policy lets
  // its service worker forward authenticated API/media requests to this server.
  // Authentication continues to rely on Supabase bearer tokens and RLS.
  app.use((req, res, next) => {
    const allowedOrigins = new Set([
      'https://whatsshop.app',
      'https://www.whatsshop.app',
      'https://whatsshop-app-shell.onrender.com',
      'http://localhost:5173',
      'http://localhost:3000',
    ]);
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || 'Authorization, Content-Type, Range');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  const generalApiLimiter = createRateLimiter(60_000, 90);
  const otpRequestLimiter = createRateLimiter(5 * 60_000, 6);
  const otpVerifyLimiter = createRateLimiter(5 * 60_000, 12);
  const uploadLimiter = createRateLimiter(60_000, 25);

  app.use('/api', generalApiLimiter);


  // -------------------------------------------------------------------------
  // Same-origin public catalog media proxy (only the public catalog-media bucket)
  // -------------------------------------------------------------------------
  // Public product/store images can use https://whatsshop.app/storage/... while
  // private order-payment-proofs remain inaccessible through this endpoint.
  app.all('/storage/v1/object/public/:bucket/*', async (req: Request, res: Response) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return res.status(405).end();
    }

    const bucket = String(req.params.bucket || '');
    const rawObjectPath = String(req.params[0] || '');
    const segments = rawObjectPath.split('/');

    // Deliberately allow-list one public bucket. Never turn this into an
    // arbitrary Storage proxy or allow private proof/document buckets.
    if (
      bucket !== 'catalog-media' ||
      !rawObjectPath ||
      segments.length > 12 ||
      segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.includes(String.fromCharCode(92)) || Array.from(segment).some((character) => character.charCodeAt(0) < 32))
    ) {
      return res.status(404).end();
    }

    const supabaseUrl = 'https://uozukxwezkqpfhjlzwjz.supabase.co';
    const encodedPath = segments.map((segment) => encodeURIComponent(segment)).join('/');
    const upstreamUrl = `${supabaseUrl}/storage/v1/object/public/catalog-media/${encodedPath}`;

    try {
      const headers = new Headers();
      const range = req.header('range');
      if (range) headers.set('Range', range);

      const upstream = await fetch(upstreamUrl, {
        method: req.method,
        headers,
        signal: AbortSignal.timeout(15000),
      });

      if (!upstream.ok) {
        return res.status(upstream.status === 404 ? 404 : upstream.status).end();
      }

      const contentType = (upstream.headers.get('content-type') || '').split(';')[0].toLowerCase();
      const allowedTypes = new Set([
        'image/jpeg', 'image/png', 'image/webp', 'image/gif',
        'image/avif', 'image/svg+xml',
      ]);
      if (!allowedTypes.has(contentType)) return res.status(415).end();

      const contentLength = Number(upstream.headers.get('content-length') || 0);
      if (contentLength > 20 * 1024 * 1024) return res.status(413).end();

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      const etag = upstream.headers.get('etag');
      const lastModified = upstream.headers.get('last-modified');
      const responseLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (etag) res.setHeader('ETag', etag);
      if (lastModified) res.setHeader('Last-Modified', lastModified);
      if (responseLength) res.setHeader('Content-Length', responseLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (req.method === 'HEAD' || !upstream.body) return res.end();

      const bytes = Buffer.from(await upstream.arrayBuffer());
      if (bytes.length > 20 * 1024 * 1024) return res.status(413).end();
      return res.end(bytes);
    } catch (error) {
      console.warn('Public catalog media proxy failed:', error);
      if (!res.headersSent) return res.status(502).end();
      return res.end();
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // WhatsApp / SMS OTP Verification Endpoints (Authenticated + Rate-Limited)
  // -------------------------------------------------------------------------
  app.post(
    '/api/otp/request',
    otpRequestLimiter,
    requireSupabaseAuth,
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
    requireSupabaseAuth,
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
    requireSupabaseAuth,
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

    // Serve a store-branded SVG app icon with the uploaded logo embedded.
    // Never advertise a JPG/WebP logo as fictitious 192px and 512px raster icons.
    app.get('/tienda/:slug/pwa-icon.svg', async (req: Request, res: Response) => {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      if (!/^[a-z0-9-]{3,60}$/.test(slug)) return res.status(404).end();
      try {
        const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://uozukxwezkqpfhjlzwjz.supabase.co').replace(/\/+$/, '');
        const publishableKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_HMSqQOlYtofYn2LRufUrbw_iYlnrVMO';
        const query = new URLSearchParams({ select: 'logo_url,published,status,subscription_expires_at', slug: `eq.${slug}`, published: 'eq.true', status: 'eq.active', limit: '1' });
        const response = await fetch(`${supabaseUrl}/rest/v1/stores?${query.toString()}`, { headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` }, signal: AbortSignal.timeout(4500) });
        if (!response.ok) return res.status(503).end();
        const rows = await response.json() as Array<{ logo_url?: string; published?: boolean; status?: string; subscription_expires_at?: string | null }>;
        const store = rows[0];
        if (!store || !store.published || store.status !== 'active' || (store.subscription_expires_at && new Date(store.subscription_expires_at).getTime() <= Date.now())) return res.status(404).end();

        let embeddedImage = '';
        const logoUrl = String(store.logo_url || '').trim();
        if (logoUrl && /^https:\/\//i.test(logoUrl)) {
          const logoResponse = await fetch(logoUrl, { signal: AbortSignal.timeout(4000), headers: { Accept: 'image/png,image/jpeg,image/webp,image/svg+xml' } });
          const mime = (logoResponse.headers.get('content-type') || '').split(';')[0].toLowerCase();
          if (logoResponse.ok && ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(mime)) {
            const bytes = Buffer.from(await logoResponse.arrayBuffer());
            if (bytes.length > 0 && bytes.length <= 2 * 1024 * 1024) embeddedImage = `data:${mime};base64,${bytes.toString('base64')}`;
          }
        }
        const inner = embeddedImage
          ? `<image href="${embeddedImage}" x="48" y="48" width="416" height="416" preserveAspectRatio="xMidYMid meet"/>`
          : '<text x="256" y="300" text-anchor="middle" font-family="Arial,sans-serif" font-size="210" font-weight="700" fill="#ffffff">W</text>';
        res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#1B5E3A"/>${inner}</svg>`);
      } catch (error) {
        console.warn('Store PWA icon could not be rendered:', error);
        res.status(503).end();
      }
    });

    // Serve a store-specific manifest in the initial HTTP response. This is
    // available before React loads, so Android Chrome never evaluates the
    // generic WhatsShop manifest while a store logo is still downloading.
    app.get('/tienda/:slug/manifest.webmanifest', async (req: Request, res: Response) => {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      if (!/^[a-z0-9-]{3,60}$/.test(slug)) return res.status(404).end();
      try {
        const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://uozukxwezkqpfhjlzwjz.supabase.co').replace(/\/+$/, '');
        const publishableKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_HMSqQOlYtofYn2LRufUrbw_iYlnrVMO';
        const query = new URLSearchParams({ select: 'id,store_name,slug,tagline,logo_url,published,status,subscription_expires_at', slug: `eq.${slug}`, published: 'eq.true', status: 'eq.active', limit: '1' });
        const response = await fetch(`${supabaseUrl}/rest/v1/stores?${query.toString()}`, { headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` }, signal: AbortSignal.timeout(4500) });
        if (!response.ok) return res.status(503).json({ error: 'No se pudo cargar la identidad de la tienda.' });
        const rows = await response.json() as Array<{ id?: string; store_name?: string; slug?: string; tagline?: string; logo_url?: string; published?: boolean; status?: string; subscription_expires_at?: string | null }>;
        const store = rows[0];
        if (!store || !store.published || store.status !== 'active' || (store.subscription_expires_at && new Date(store.subscription_expires_at).getTime() <= Date.now())) return res.status(404).end();
        const name = String(store.store_name || 'Tienda WhatsShop').trim().slice(0, 80);
        const startUrl = `/tienda/${encodeURIComponent(slug)}/`;
        const iconUrl = `/tienda/${encodeURIComponent(slug)}/pwa-icon.svg`;
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.json({ id: startUrl, name, short_name: name.slice(0, 24), description: String(store.tagline || `Catálogo digital de ${name} con pedidos por WhatsApp.`).slice(0, 200), lang: 'es', start_url: startUrl, scope: startUrl, display: 'standalone', display_override: ['standalone'], orientation: 'portrait-primary', background_color: '#FAF9F6', theme_color: '#1B5E3A', icons: [{ src: iconUrl, sizes: 'any', type: 'image/svg+xml', purpose: 'any' }], prefer_related_applications: false });
      } catch (error) {
        console.warn('Store PWA manifest could not be rendered:', error);
        res.status(503).json({ error: 'No se pudo preparar la aplicación de la tienda.' });
      }
    });

    // Social crawlers do not execute the React application. Render store-specific
    // Open Graph/Twitter metadata into the initial HTML so every store link previews
    // with that store's own name, tagline and logo.
    app.get('/tienda/:slug', async (req: Request, res: Response, next: NextFunction) => {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      if (!/^[a-z0-9-]{3,60}$/.test(slug)) return next();

      try {
        const supabaseUrl = (
          process.env.SUPABASE_URL ||
          process.env.VITE_SUPABASE_URL ||
          'https://uozukxwezkqpfhjlzwjz.supabase.co'
        ).replace(/\/+$/, '');
        const publishableKey =
          process.env.SUPABASE_ANON_KEY ||
          process.env.VITE_SUPABASE_ANON_KEY ||
          'sb_publishable_HMSqQOlYtofYn2LRufUrbw_iYlnrVMO';

        const query = new URLSearchParams({
          select: 'id,parent_store_id,store_name,slug,tagline,logo_url,published,status,subscription_expires_at',
          slug: `eq.${slug}`,
          published: 'eq.true',
          status: 'eq.active',
          limit: '1',
        });
        const storeResponse = await fetch(`${supabaseUrl}/rest/v1/stores?${query.toString()}`, {
          headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` },
          signal: AbortSignal.timeout(4500),
        });
        if (!storeResponse.ok) return next();

        const rows = await storeResponse.json() as Array<{
          id?: string;
          parent_store_id?: string | null;
          store_name?: string;
          slug?: string;
          tagline?: string;
          logo_url?: string;
          published?: boolean;
          status?: string;
          subscription_expires_at?: string | null;
        }>;
        const store = rows[0];
        if (!store || !store.published || store.status !== 'active') return next();
        if (store.subscription_expires_at && new Date(store.subscription_expires_at).getTime() <= Date.now()) {
          return next();
        }

        const htmlPath = path.join(distPath, 'index.html');
        if (!fs.existsSync(htmlPath)) return next();
        let html = fs.readFileSync(htmlPath, 'utf8');
        html = html.replace(/<link\s+rel=["']manifest["'][^>]*>/i, `<link rel="manifest" href="/tienda/${encodeURIComponent(slug)}/manifest.webmanifest" />`);
        const escapeHtml = (value: string) =>
          value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const storeName = String(store.store_name || 'Tienda WhatsShop').trim().slice(0, 80);
        const basePageUrl = `https://whatsshop.app/tienda/${encodeURIComponent(slug)}`;
        const catalogStoreId = String(store.parent_store_id || store.id || '');
        // Accept the canonical Spanish parameter and common aliases used by shared links.
        const productId = String(req.query.producto || req.query.product || req.query.productId || '').trim();
        const isProductShare = Boolean(productId);
        type PreviewProduct = { id?: string; store_id?: string; is_public?: boolean; name?: string; description?: string; price?: number | string; image_url?: string; gallery_urls?: string[]; updated_at?: string };
        let product: PreviewProduct | null = null;

        if (productId && productId.length <= 128) {
          const productQuery = new URLSearchParams({
            select: 'id,store_id,is_public,name,description,price,image_url,gallery_urls,updated_at',
            id: `eq.${productId}`,
            store_id: `eq.${catalogStoreId}`,
            is_public: 'eq.true',
            limit: '1',
          });
          const productResponse = await fetch(`${supabaseUrl}/rest/v1/products?${productQuery.toString()}`, {
            headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` },
            signal: AbortSignal.timeout(3500),
          });
          if (productResponse.ok) {
            const productRows = await productResponse.json() as PreviewProduct[];
            product = productRows[0] || null;
          }

          // Some older catalog records were stored against the storefront ID
          // rather than its parent catalog ID. Retry by product ID, then enforce
          // ownership locally so a public URL can never expose another store's item.
          if (!product) {
            const fallbackQuery = new URLSearchParams({
              select: 'id,store_id,is_public,name,description,price,image_url,gallery_urls,updated_at',
              id: `eq.${productId}`,
              is_public: 'eq.true',
              limit: '1',
            });
            const fallbackResponse = await fetch(`${supabaseUrl}/rest/v1/products?${fallbackQuery.toString()}`, {
              headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` },
              signal: AbortSignal.timeout(2500),
            });
            if (fallbackResponse.ok) {
              const fallbackRows = await fallbackResponse.json() as PreviewProduct[];
              const candidate = fallbackRows[0];
              if (candidate && (candidate.store_id === catalogStoreId || candidate.store_id === String(store.id || ''))) {
                product = candidate;
              }
            }
          }
        }

        const previewProduct = product as {
          id?: string;
          name?: string;
          description?: string;
          image_url?: string;
          gallery_urls?: string[];
          updated_at?: string;
        } | null;
        const title = isProductShare
          ? String(previewProduct?.name || 'Producto').trim().slice(0, 100) + ' | ' + storeName
          : storeName + ' | WhatsShop';
        const productInvitation = isProductShare
          ? '¡Mira ' + String(previewProduct?.name || 'este producto').trim() + ' en la tienda de ' + storeName + '!' + (previewProduct?.description ? ' ' + String(previewProduct.description).trim() : '')
          : '';
        const description = isProductShare
          ? productInvitation.slice(0, 240)
          : String(store.tagline || 'Descubre el catálogo de ' + storeName + ' y realiza tus pedidos directamente por WhatsApp.').trim().slice(0, 240);
        // Keep the image revision supplied by the share link so each product photo
        // gets its own social-preview cache key. Fall back to the DB revision for old links.
        // Keep storage filenames and internal cache revisions out of the public
        // share URL. The product is resolved from Supabase using its public ID.
        const productVersion = String(previewProduct?.updated_at || productId || '').trim();
        const pageUrl = isProductShare
          ? basePageUrl + '?producto=' + encodeURIComponent(productId)
          : basePageUrl;
        // Cada URL conserva la identidad visual de su recurso: las tiendas
        // usan su propio logo y los productos únicamente su propia fotografía.
        // Nunca se reutiliza una imagen genérica ni el logo para un producto.
        const storeLogo = String(store.logo_url || '').trim();
        const productPhoto = String(
          previewProduct?.image_url ||
          previewProduct?.gallery_urls?.find((url) => typeof url === 'string' && url.trim()) ||
          ''
        ).trim();
        // A product URL must never fall back to the store logo or the platform landing image.
        // If the product lookup has no usable photo, omit the image metadata instead.
        let imageUrl = isProductShare ? productPhoto : storeLogo;
        // Open Graph and Twitter crawlers receive a same-origin image URL so the
        // WhatsShop domain, not the Supabase hostname, is visible in shared links.
        if (imageUrl) {
          try {
            const mediaUrl = new URL(imageUrl);
            if (
              mediaUrl.hostname.toLowerCase() === 'uozukxwezkqpfhjlzwjz.supabase.co' &&
              mediaUrl.pathname.startsWith('/storage/v1/object/public/catalog-media/')
            ) {
              imageUrl = `https://media.whatsshop.app${mediaUrl.pathname}${mediaUrl.search}`;
            }
          } catch {
            imageUrl = '';
          }
        }
        if (imageUrl.startsWith('/src/assets/')) {
          imageUrl = `https://raw.githubusercontent.com/systemaiveta-source/pixel-perfect-picture-maker-373/main${imageUrl}`;
        } else if (imageUrl && !/^https?:\/\//i.test(imageUrl)) {
          // Storage records may contain root-relative or path-relative URLs.
          imageUrl = new URL(imageUrl, 'https://media.whatsshop.app/').toString();
        }
        // Redirect old public media paths to the canonical WhatsShop host.
        if (imageUrl) {
          try {
            const parsedImageUrl = new URL(imageUrl);
            const legacyLovableHosts = new Set([
              'whatsshop.lovable.app',
              'whatsahop.lovable.app',
              'whatsappshop.lovable.app',
            ]);
            if (
              legacyLovableHosts.has(parsedImageUrl.hostname.toLowerCase()) &&
              (parsedImageUrl.pathname.startsWith('/product-images/') ||
                parsedImageUrl.pathname.startsWith('/uploads/'))
            ) {
              imageUrl = `https://media.whatsshop.app${parsedImageUrl.pathname}${parsedImageUrl.search}`;
            } else if (parsedImageUrl.protocol !== 'https:' && parsedImageUrl.protocol !== 'http:') {
              imageUrl = '';
            }
          } catch {
            imageUrl = '';
          }
        }
        if (isProductShare && imageUrl) {
          const versionedImageUrl = new URL(imageUrl);
          versionedImageUrl.searchParams.set('v', productVersion || productId);
          imageUrl = versionedImageUrl.toString();
        }
        const imagePath = imageUrl ? new URL(imageUrl).pathname.toLowerCase() : '';
        const imageMime = imagePath.endsWith('.png')
          ? 'image/png'
          : imagePath.endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';

        // Set the favicon for the exact shared URL as well as its Open Graph image.
        // Store links use the store logo; product links use that product's photo.
        const faviconUrl = imageUrl || 'https://media.whatsshop.app/favicon.svg';
        const replaceFavicon = (document: string, href: string, mime: string) => {
          const escapedHref = escapeHtml(href);
          const iconLinks = [
            `<link rel="icon" href="${escapedHref}" type="${mime}" />`,
            `<link rel="shortcut icon" href="${escapedHref}" type="${mime}" />`,
            `<link rel="apple-touch-icon" href="${escapedHref}" />`,
          ].join('\n  ');
          const withoutOldIcons = document.replace(/<link[^>]*rel=["'][^"']*icon[^"']*["'][^>]*>\s*/gi, '');
          return withoutOldIcons.replace('</head>', `  ${iconLinks}\n  </head>`);
        };
        const faviconPath = faviconUrl.split('?')[0].toLowerCase();
        const faviconMime = faviconPath.endsWith('.png')
          ? 'image/png'
          : faviconPath.endsWith('.webp')
            ? 'image/webp'
            : faviconPath.endsWith('.jpg') || faviconPath.endsWith('.jpeg')
              ? 'image/jpeg'
              : 'image/svg+xml';

        const replaceMeta = (source: string, attribute: 'name' | 'property', key: string, value: string) => {
          let replaced = false;
          const updated = source.replace(/<meta\b[^>]*>/gi, (tag) => {
            const identity = tag.match(/\b(name|property)\s*=\s*["']([^"']+)["']/i);
            if (!identity || identity[1].toLowerCase() !== attribute || identity[2].toLowerCase() !== key.toLowerCase()) return tag;
            replaced = true;
            return `<meta ${attribute}="${key}" content="${escapeHtml(value)}" />`;
          });
          return replaced ? updated : updated.replace('</head>', `  <meta ${attribute}="${key}" content="${escapeHtml(value)}" />\n  </head>`);
        };

        const titleStart = html.indexOf('<title>');
        const titleEnd = html.indexOf('</title>', titleStart);
        if (titleStart >= 0 && titleEnd >= 0) {
          html = html.slice(0, titleStart) + `<title>${escapeHtml(title)}</title>` + html.slice(titleEnd + '</title>'.length);
        }
        html = replaceFavicon(html, faviconUrl, faviconMime);
        html = replaceMeta(html, 'name', 'description', description);
        html = replaceMeta(html, 'property', 'og:type', isProductShare ? 'product' : 'website');
        html = replaceMeta(html, 'property', 'og:title', title);
        html = replaceMeta(html, 'property', 'og:description', description);
        if (imageUrl) {
          html = replaceMeta(html, 'property', 'og:image', imageUrl);
          html = replaceMeta(html, 'property', 'og:image:secure_url', imageUrl);
          html = replaceMeta(html, 'property', 'og:image:type', imageMime);
          html = replaceMeta(html, 'name', 'twitter:image', imageUrl);
        } else {
          html = html.replace(/<meta\s+(?:property|name)=[\"'](?:og:image|og:image:secure_url|twitter:image)[\"'][^>]*>\s*/gi, '');
        }
        html = replaceMeta(html, 'name', 'twitter:card', 'summary_large_image');
        const imageAlt = isProductShare
          ? String(previewProduct?.name || 'Fotografía del producto').trim().slice(0, 160)
          : 'Logotipo de ' + storeName;
        html = replaceMeta(html, 'property', 'og:image:alt', imageAlt);
        html = replaceMeta(html, 'property', 'og:url', pageUrl);
        html = replaceMeta(html, 'name', 'twitter:title', title);
        html = replaceMeta(html, 'name', 'twitter:description', description);
        if (imageUrl) html = replaceMeta(html, 'name', 'twitter:image', imageUrl);
        else html = html.replace(/<meta\s+name=["']twitter:image["'][^>]*>\s*/gi, '');
        html = replaceMeta(html, 'name', 'twitter:image:alt', imageAlt);
        // The platform landing declares its own 600x315 image dimensions. Those
        // values do not describe store logos or product photos and must not leak
        // into their metadata after replacing og:image.
        html = html.replace(/<meta\s+property=["']og:image:(?:width|height)["'][^>]*>\s*/gi, '');
        html = html.replace('</head>', `  <link rel="canonical" href="${escapeHtml(pageUrl)}" />\n  </head>`);

        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
        res.setHeader('Vary', 'Accept-Encoding');
        res.type('html').send(html);
      } catch (error) {
        console.warn('Store social preview could not be rendered:', error);
        next();
      }
    });

    app.use(express.static(distPath, {
      setHeaders(res, filePath) {
        const fileName = path.basename(filePath).toLowerCase();
        // HTML, the service worker and the web manifest must always be revalidated
        // after a deployment. Vite's fingerprinted assets remain cacheable.
        if (fileName === 'index.html' || fileName === 'sw.js' || fileName === 'manifest.webmanifest' || fileName === 'version.json') {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
          res.setHeader('Surrogate-Control', 'no-store');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          // Vite assets include content hashes in their filenames and are immutable.
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          // Every other public file (logos, icons, images, robots.txt, etc.) must
          // revalidate so replacing a file never requires users to clear browser/PWA cache.
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        }
      },
    }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('Surrogate-Control', 'no-store');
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

  console.log('WhatsShop startup: routes configured, binding port', PORT);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Catalog platform server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((error: unknown) => {
  console.error('WhatsShop server startup failed:', error);
  process.exit(1);
});
