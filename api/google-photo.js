import { fetchGooglePhoto } from '../lib/google.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Metod stöds inte.' });
  }
  try {
    const name = typeof req.query?.name === 'string' ? req.query.name : '';
    const photo = await fetchGooglePhoto(name);
    res.setHeader('Content-Type', photo.type);
    res.setHeader('Content-Length', photo.buffer.length);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(photo.buffer);
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Kunde inte hämta bild.' });
  }
}
