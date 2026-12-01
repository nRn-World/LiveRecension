import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';

import { place } from './place.js';
import { listLocal, addLocal } from './store.js';
import { googleConfigured, getGooglePlace } from './google.js';

const SLIDE_SECONDS = Math.max(5, Number(process.env.SLIDE_SECONDS || 11));
const submissions = new Map();
let qrCache = { key: '', buffer: null };

export function clean(value, max) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function initials(name) {
  const parts = String(name || 'G').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function relativeSv(iso) {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 2) return 'Just nu';
  if (minutes < 60) return `${minutes} min sedan`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} tim sedan`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? 'dag' : 'dagar'} sedan`;
}

export function resolveRateUrl(req, fallbackUrl) {
  if (process.env.PUBLIC_URL) {
    return `${process.env.PUBLIC_URL.replace(/\/+$/, '')}/rate`;
  }
  const rawProto = req?.headers?.['x-forwarded-proto'];
  const proto = (Array.isArray(rawProto) ? rawProto[0] : rawProto || 'http').split(',')[0].trim();
  const rawHost = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  const host = (Array.isArray(rawHost) ? rawHost[0] : rawHost || '').split(',')[0].trim();
  if (host) return `${proto}://${host}/rate`;
  return fallbackUrl;
}

export async function createQrBuffer(rateUrl) {
  if (qrCache.buffer && qrCache.key === rateUrl) return qrCache.buffer;
  const buffer = await QRCode.toBuffer(rateUrl, {
    type: 'png',
    width: 720,
    margin: 1,
    errorCorrectionLevel: 'Q',
    color: { dark: '#141519', light: '#ffffff' },
  });
  qrCache = { key: rateUrl, buffer };
  return buffer;
}

export function allowSubmission(ip) {
  const now = Date.now();
  const recent = (submissions.get(ip) || []).filter((time) => now - time < 10 * 60_000);
  if (recent.length >= 6) return false;
  recent.push(now);
  submissions.set(ip, recent);
  return true;
}

export function clearSubmissions() {
  submissions.clear();
}

export async function buildFeed({ rateUrl, sseSupported = true } = {}) {
  const locals = await listLocal();
  const google = await getGooglePlace();
  const now = Date.now();

  const localReviews = locals
    .filter((review) => !review.hidden)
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
    rateUrl: rateUrl || '',
    slideSeconds: SLIDE_SECONDS,
    sseSupported,
  };
}

export function validateDataImage(dataUrl, maxBytes = 4 * 1024 * 1024) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw Object.assign(new Error('Ogiltigt bildformat. Välj JPG, PNG eller WebP.'), { status: 400 });
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > maxBytes) {
    throw Object.assign(new Error('Bilden är för stor (max 4 MB).'), { status: 400 });
  }
  return { mime: match[1] === 'image/jpg' ? 'image/jpeg' : match[1], buffer, dataUrl };
}

export async function createReviewEntry({ body, saveImage, rateUrl, sseSupported }) {
  const rating = Number(body?.rating);
  const author = clean(body?.name, 40) || 'Gäst';
  const text = clean(body?.text, 600);
  const hidden = body?.hidden === true;

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw Object.assign(new Error('Välj ett betyg mellan 1 och 5 stjärnor.'), { status: 400 });
  }
  if (text.length < 2) {
    throw Object.assign(new Error('Skriv några ord om din upplevelse.'), { status: 400 });
  }

  const imageUrl = hidden ? null : await saveImage(body?.image);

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
    return {
      hidden: true,
      payload: {
        ok: true,
        review: { id: review.id, author: review.author, rating: review.rating, hidden: true },
      },
    };
  }

  const feed = await buildFeed({ rateUrl, sseSupported });
  const published = feed.reviews.find((item) => item.id === review.id);
  return {
    hidden: false,
    published,
    stats: feed.stats,
    payload: { ok: true, review: published, stats: feed.stats },
  };
}
