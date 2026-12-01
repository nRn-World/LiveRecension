/**
 * Google Places API (New) – valfri källa för riktiga recensioner.
 *
 * Kräver GOOGLE_PLACES_API_KEY och GOOGLE_PLACE_ID. Utan dem används
 * exempelrecensionerna i data/seed-reviews.json.
 */

const KEY = (process.env.GOOGLE_PLACES_API_KEY || '').trim();
const PLACE_ID = (process.env.GOOGLE_PLACE_ID || '').trim();

export const googleConfigured = Boolean(KEY && PLACE_ID);

const FIELD_MASK = [
  'displayName',
  'formattedAddress',
  'rating',
  'userRatingCount',
  'reviews',
  'photos',
  'googleMapsUri',
].join(',');

const CACHE_MS = 5 * 60 * 1000;
let cache = { at: 0, data: null };

function safePhotoName(name) {
  return typeof name === 'string' && /^places\/[^/]+\/photos\/[^/]+$/.test(name);
}

export async function getGooglePlace() {
  if (!googleConfigured) return null;
  if (cache.data && Date.now() - cache.at < CACHE_MS) return cache.data;

  const url =
    `https://places.googleapis.com/v1/places/${encodeURIComponent(PLACE_ID)}` +
    '?languageCode=sv';

  try {
    const res = await fetch(url, {
      headers: {
        'X-Goog-Api-Key': KEY,
        'X-Goog-FieldMask': FIELD_MASK,
      },
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.warn(`[google] Places API svarade ${res.status}: ${detail.slice(0, 300)}`);
      return cache.data;
    }

    const data = await res.json();

    const photoPool = (data.photos || [])
      .slice(0, 10)
      .map((photo) => `/api/google-photo?name=${encodeURIComponent(photo.name)}`);

    const reviews = (data.reviews || [])
      .map((review, index) => {
        const text = review.text?.text || '';
        if (!text) return null;
        const author = review.authorAttribution?.displayName || 'Google-användare';
        return {
          id: `google-${review.publishTime || index}-${index}`,
          source: 'google',
          author,
          authorMeta: 'Google-recensent',
          authorPhoto: review.authorAttribution?.photoUri || null,
          rating: Number(review.rating) || 0,
          text,
          photos: photoPool[index] ? [photoPool[index]] : [],
          publishTime: review.publishTime || new Date().toISOString(),
          googleMapsUri: review.googleMapsUri || data.googleMapsUri || '',
        };
      })
      .filter(Boolean);

    const normalized = {
      name: data.displayName?.text || '',
      address: data.formattedAddress || '',
      mapsUrl: data.googleMapsUri || '',
      rating: Number(data.rating) || 0,
      userRatingCount: Number(data.userRatingCount) || 0,
      reviews,
    };

    cache = { at: Date.now(), data: normalized };
    return normalized;
  } catch (error) {
    console.warn('[google] Kunde inte hämta recensioner:', error.message);
    return cache.data;
  }
}

const photoCache = new Map();

/** Hämtar en Google-bild server-side så att API-nyckeln aldrig når webbläsaren. */
export async function fetchGooglePhoto(name) {
  if (!googleConfigured) {
    throw Object.assign(new Error('Google är inte konfigurerat.'), { status: 503 });
  }
  if (!safePhotoName(name)) {
    throw Object.assign(new Error('Ogiltig bildreferens.'), { status: 400 });
  }

  const hit = photoCache.get(name);
  if (hit && Date.now() - hit.at < 24 * 60 * 60 * 1000) return hit;

  const url = `https://places.googleapis.com/v1/${name}/media?maxHeightPx=1400&key=${KEY}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw Object.assign(new Error('Kunde inte hämta bilden.'), { status: 502 });
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  const type = res.headers.get('content-type') || 'image/jpeg';
  const entry = { buffer, type, at: Date.now() };

  photoCache.set(name, entry);
  if (photoCache.size > 40) {
    photoCache.delete(photoCache.keys().next().value);
  }
  return entry;
}
