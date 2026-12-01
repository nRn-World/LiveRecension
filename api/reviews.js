import {
  allowSubmission,
  buildFeed,
  createReviewEntry,
  resolveRateUrl,
  validateDataImage,
} from '../lib/feed.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const rateUrl = resolveRateUrl(req, '/rate');

  if (req.method === 'GET') {
    try {
      return res.status(200).json(await buildFeed({ rateUrl, sseSupported: false }));
    } catch (error) {
      return res.status(error.status || 500).json({ error: error.message || 'Något gick fel.' });
    }
  }

  if (req.method === 'POST') {
    const forwarded = req.headers['x-forwarded-for'];
    const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded || '').split(',')[0].trim() || 'unknown';
    if (!allowSubmission(ip)) {
      return res.status(429).json({ error: 'För många recensioner just nu. Försök igen om en stund.' });
    }

    try {
      const result = await createReviewEntry({
        body: req.body || {},
        rateUrl,
        sseSupported: false,
        saveImage: async (raw) => {
          const parsed = validateDataImage(raw, 2 * 1024 * 1024);
          return parsed ? parsed.dataUrl : null;
        },
      });
      return res.status(201).json(result.payload);
    } catch (error) {
      if ((error.status || 500) >= 500) console.error('[LiveRecension:api/reviews]', error);
      return res.status(error.status || 500).json({ error: error.message || 'Något gick fel.' });
    }
  }

  return res.status(405).json({ error: 'Metod stöds inte.' });
}
