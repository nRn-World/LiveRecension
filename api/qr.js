import { createQrBuffer, resolveRateUrl } from '../lib/feed.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Metod stöds inte.' });
  }
  try {
    const rateUrl = resolveRateUrl(req, 'https://live-recension.vercel.app/rate');
    const buffer = await createQrBuffer(rateUrl);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(buffer);
  } catch (error) {
    console.error('[LiveRecension:api/qr]', error);
    return res.status(500).json({ error: 'Kunde inte skapa QR-kod.' });
  }
}
