import http from 'node:http';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';

import { place } from './lib/place.js';
import { listLocal, addLocal, resetLocal } from './lib/store.js';
import { googleConfigured, getGooglePlace, fetchGooglePhoto } from './lib/google.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

try {
  process.loadEnvFile?.(path.join(ROOT, '.env'));
} catch {
  /* .env är frivillig */
}

const PUBLIC = path.join(ROOT, 'public');
const UPLOAD_DIR = path.join(PUBLIC, 'uploads');
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.HOST || '127.0.0.1';

function lanAddress() {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return '127.0.0.1';
}

const onLan = HOST === '0.0.0.0' || HOST === '::';
const BASE_URL = (
  process.env.PUBLIC_URL || `http://${onLan ? lanAddress() : 'localhost'}:${PORT}`
).replace(/\/+$/, '');
const RATE_URL = `${BASE_URL}/rate`;
const SLIDE_SECONDS = Math.max(5, Number(process.env.SLIDE_SECONDS || 11));

/* -------------------------------------------------------------------------- */
/* Hjälpare                                                                    */
/* -------------------------------------------------------------------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function fail(res, status, message) {
  json(res, status, { ok: false, error: message });
}

function initials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function relativeSv(iso) {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return 'nyligen';

  const minutes = Math.max(0, Math.round((Date.now() - time) / 60000));
  if (minutes < 1) return 'just nu';
  if (minutes < 60) return `${minutes} min sedan`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} tim sedan`;

  const days = Math.round(hours / 24);
  if (days === 1) return 'igår';
  if (days < 7) return `${days} dagar sedan`;

  const weeks = Math.round(days / 7);
  if (weeks < 5) return `${weeks} ${weeks === 1 ? 'vecka' : 'veckor'} sedan`;

  const months = Math.round(days / 30);
  return `${months} ${months === 1 ? 'månad' : 'månader'} sedan`;
}

function clean(value, max) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function detectImageType(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length > 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    buffer.length > 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

async function saveUploadedImage(dataUrl) {
  if (!dataUrl) return null;
  if (typeof dataUrl !== 'string' || dataUrl.length > 6_000_000) {
    throw Object.assign(new Error('Bilden är för stor. Välj en mindre bild.'), { status: 413 });
  }

  const match = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) {
    throw Object.assign(
      new Error('Bilden kunde inte läsas. Välj en JPG-, PNG- eller WebP-bild.'),
      { status: 400 },
    );
  }

  const buffer = Buffer.from(match[1], 'base64');
  if (!buffer.length) {
    throw Object.assign(new Error('Bilden är tom.'), { status: 400 });
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw Object.assign(new Error('Bilden är för stor. Välj en mindre bild.'), { status: 413 });
  }

  // Lita inte på filändelsen – kontrollera bildens magiska bytes.
  const type = detectImageType(buffer);
  if (!type) {
    throw Object.assign(new Error('Filen är inte en giltig bild.'), { status: 400 });
  }

  const extension = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  await fsp.mkdir(UPLOAD_DIR, { recursive: true });

  const filename = `qr-${Date.now()}-${randomUUID().slice(0, 8)}.${extension}`;
  await fsp.writeFile(path.join(UPLOAD_DIR, filename), buffer);
  return `/uploads/${filename}`;
}

async function clearUploads() {
  try {
    const files = await fsp.readdir(UPLOAD_DIR);
    await Promise.all(
      files
        .filter((file) => file.startsWith('qr-'))
        .map((file) => fsp.unlink(path.join(UPLOAD_DIR, file)).catch(() => {})),
    );
  } catch {
    /* mappen finns inte ännu */
  }
}

function readJson(req, limit = 32_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('För stor förfrågan.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Ogiltig JSON.'), { status: 400 }));
      }
    });

    req.on('error', reject);
  });
}

/* -------------------------------------------------------------------------- */
/* Recensionsflöde                                                             */
/* -------------------------------------------------------------------------- */

async function buildFeed() {
  const locals = await listLocal();
  const google = await getGooglePlace();
  const now = Date.now();

  const localReviews = locals
    // Dolda recensioner får aldrig synas på skärmen eller räknas in.
    .filter((review) => !review.hidden)
    // När Google är kopplat tar riktiga recensioner över helt.
    .filter((review) => !(google && review.seed))
    .map((review) => {
      const publishTime =
        review.publishTime ||
        new Date(now - (Number(review.hoursAgo) || 0) * 3600_000).toISOString();

      return {
        id: review.id,
        source: review.source === 'qr' ? 'qr' : 'google',
        author: review.author,
        initials: initials(review.author),
        authorMeta: review.authorMeta || 'Recension via QR · på plats',
        authorPhoto: review.authorPhoto || null,
        rating: Number(review.rating) || 0,
        text: review.text,
        photos: Array.isArray(review.photos) ? review.photos : [],
        publishTime,
        relative: relativeSv(publishTime),
        googleMapsUri: null,
      };
    });

  const googleReviews = (google?.reviews || []).map((review) => ({
    ...review,
    initials: initials(review.author),
    relative: relativeSv(review.publishTime),
  }));

  const reviews = [...localReviews, ...googleReviews].sort(
    (a, b) => Date.parse(b.publishTime) - Date.parse(a.publishTime),
  );

  const baseRating = google?.rating || place.rating;
  const baseCount = google?.userRatingCount || place.userRatingCount;
  const qrReviews = localReviews.filter((review) => review.source === 'qr');
  const count = baseCount + qrReviews.length;
  const rating =
    (baseRating * baseCount + qrReviews.reduce((sum, review) => sum + review.rating, 0)) / count;

  return {
    place: {
      name: place.name,
      nameAccent: place.nameAccent,
      tagline: place.tagline,
      address: google?.address || place.address,
      website: place.website,
      mapsUrl: google?.mapsUrl || place.mapsUrl,
      reviewUrl: place.googleReviewUrl || null,
    },
    stats: {
      rating: Math.round(rating * 10) / 10,
      count,
      google: googleConfigured,
    },
    reviews,
    rateUrl: RATE_URL,
    slideSeconds: SLIDE_SECONDS,
  };
}

/* -------------------------------------------------------------------------- */
/* Live-uppdateringar (SSE)                                                    */
/* -------------------------------------------------------------------------- */

const clients = new Set();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(payload);
}

setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 25_000).unref();

/* -------------------------------------------------------------------------- */
/* QR-kod                                                                      */
/* -------------------------------------------------------------------------- */

let qrCache = { key: '', buffer: null };

async function qrBuffer() {
  if (qrCache.buffer && qrCache.key === RATE_URL) return qrCache.buffer;
  const buffer = await QRCode.toBuffer(RATE_URL, {
    type: 'png',
    width: 720,
    margin: 1,
    errorCorrectionLevel: 'Q',
    color: { dark: '#141519', light: '#ffffff' },
  });
  qrCache = { key: RATE_URL, buffer };
  return buffer;
}

/* -------------------------------------------------------------------------- */
/* Enkel skydd mot spam                                                        */
/* -------------------------------------------------------------------------- */

const submissions = new Map();

function allowSubmission(ip) {
  const now = Date.now();
  const recent = (submissions.get(ip) || []).filter((time) => now - time < 10 * 60_000);
  if (recent.length >= 6) return false;
  recent.push(now);
  submissions.set(ip, recent);
  return true;
}

/* -------------------------------------------------------------------------- */
/* Statisk servering                                                           */
/* -------------------------------------------------------------------------- */

async function serveStatic(req, res, pathname) {
  const routes = {
    '/': 'index.html',
    '/tablet': 'index.html',
    '/rate': 'rate.html',
  };

  let relative = routes[pathname];
  if (!relative) {
    try {
      relative = decodeURIComponent(pathname).replace(/^\/+/, '');
    } catch {
      return fail(res, 400, 'Ogiltig sökväg.');
    }
  }
  if (!relative) relative = 'index.html';

  const file = path.resolve(PUBLIC, relative);
  if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) {
    return fail(res, 403, 'Åtkomst nekad.');
  }

  try {
    let stat = await fsp.stat(file);
    let target = file;
    if (stat.isDirectory()) {
      target = path.join(file, 'index.html');
      stat = await fsp.stat(target);
    }

    const ext = path.extname(target).toLowerCase();
    const body = await fsp.readFile(target);
    const isCode = ['.html', '.css', '.js', '.json'].includes(ext);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': isCode ? 'no-store' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    res.end(body);
  } catch {
    fail(res, 404, 'Sidan hittades inte.');
  }
}

/* -------------------------------------------------------------------------- */
/* Router                                                                      */
/* -------------------------------------------------------------------------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;
  const ip = req.socket.remoteAddress || '';

  try {
    if (pathname === '/api/feed' && req.method === 'GET') {
      return json(res, 200, await buildFeed());
    }

    if (pathname === '/api/reviews' && req.method === 'GET') {
      return json(res, 200, await buildFeed());
    }

    if (pathname === '/api/reviews' && req.method === 'POST') {
      if (!allowSubmission(ip)) {
        return fail(res, 429, 'För många recensioner just nu. Försök igen om en stund.');
      }

      const body = await readJson(req, 8_000_000);
      const rating = Number(body.rating);
      const author = clean(body.name, 40) || 'Gäst';
      const text = clean(body.text, 600);
      const hidden = body.hidden === true;

      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return fail(res, 400, 'Välj ett betyg mellan 1 och 5 stjärnor.');
      }
      if (text.length < 2) {
        return fail(res, 400, 'Skriv några ord om din upplevelse.');
      }

      // Dolda recensioner sparas för restaurangen men visas aldrig på skärmen.
      const imageUrl = hidden ? null : await saveUploadedImage(body.image);

      const review = await addLocal({
        id: randomUUID(),
        source: 'qr',
        author,
        authorMeta: 'Recension via QR · på plats',
        authorPhoto: imageUrl,
        rating,
        text,
        photos: imageUrl ? [imageUrl] : [],
        hidden,
        publishTime: new Date().toISOString(),
      });

      if (hidden) {
        return json(res, 201, {
          ok: true,
          review: {
            id: review.id,
            author: review.author,
            rating: review.rating,
            hidden: true,
          },
        });
      }

      const feed = await buildFeed();
      const published = feed.reviews.find((item) => item.id === review.id);

      broadcast('review', { review: published, stats: feed.stats });
      return json(res, 201, { ok: true, review: published, stats: feed.stats });
    }

    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(': ansluten\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    if (pathname === '/api/qr' && req.method === 'GET') {
      const buffer = await qrBuffer();
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': buffer.length,
        'Cache-Control': 'no-store',
      });
      return res.end(buffer);
    }

    if (pathname === '/api/google-photo' && req.method === 'GET') {
      const photo = await fetchGooglePhoto(url.searchParams.get('name') || '');
      res.writeHead(200, {
        'Content-Type': photo.type,
        'Content-Length': photo.buffer.length,
        'Cache-Control': 'public, max-age=86400',
      });
      return res.end(photo.buffer);
    }

    if (pathname === '/api/reset' && req.method === 'POST') {
      const local = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
      if (!local) return fail(res, 403, 'Endast från servern.');

      await resetLocal();
      await clearUploads();
      submissions.clear();
      broadcast('reset', { ok: true });
      return json(res, 200, { ok: true });
    }

    if (pathname === '/api/health') {
      return json(res, 200, { ok: true, google: googleConfigured, rateUrl: RATE_URL });
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }

    return fail(res, 405, 'Metoden stöds inte.');
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    return fail(res, status, error.message || 'Något gick fel.');
  }
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  Bistro Sjöbris · Live Recensioner');
  console.log(`  Tablet:  http://localhost:${PORT}`);
  console.log(`  QR mål:  ${RATE_URL}`);
  console.log(`  Google:  ${googleConfigured ? 'anslutet' : 'demoläge (exempelrecensioner)'}`);
  console.log('');
});
