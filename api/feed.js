import { buildFeed, resolveRateUrl } from '../lib/feed.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Metod stöds inte.' });
  }
  try {
    const feed = await buildFeed({
      rateUrl: resolveRateUrl(req, '/rate'),
      sseSupported: false,
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(feed);
  } catch (error) {
    console.error('[LiveRecension:api/feed]', error);
    return res.status(error.status || 500).json({ error: error.message || 'Något gick fel.' });
  }
}
