# Fixes

Last updated: 2026-12-01

- **Överlappande förloppsindikator och QR-kort på mobil (`public/styles.css`)**: `.rail` hade `position: sticky; bottom: 0` kombinerat med `padding: 26vh 0 8px` på `.review`, vilket gjorde att bottenraden och guldlinjen flöt ovanpå QR-kortet. Ändrade `.rail` till `position: static`, minskade top-padding på `.review` och justerade `.rail-meta` / `.live` för smala skärmar.
- **Publik drift & QR-kod utanför Wi-Fi (`api/*.js`, `lib/store.js`, `lib/feed.js`, `public/app.js`, `vercel.json`)**: Lade till Vercel serverless endpoints, dynamisk QR-URL från `x-forwarded-host`/`x-forwarded-proto`, delad Gist-lagring för recensioner och polling-fallback i `app.js` när SSE inte stöds.
- **Upprepade demobilder och exempeltexter (`data/seed-reviews.json`, `public/images/google/*`, `lib/place.js`)**: Ersatte exempelrecensioner och delade bakgrundsbilder med 15 riktiga Google Maps-recensioner och 15 unika bilder från Google Maps-länken.
- **Texten låg ovanpå Google-fotot (`public/index.html`, `public/styles.css`, `public/app.js`)**: Bakgrundsbilden med mörk slöja ersattes av en showcase-layout – fotot i ett eget kort med stor poäng, källa och recensent, och kommentaren i en egen glaspanel bredvid (under på mobil). Bilderna syns nu oskymda.
- **Helskärmsknappen låg kvar över skärmen (`public/app.js`, `public/styles.css`)**: I helskärm göms knappen efter 5 sekunder och tänds igen vid touch, musklick, mushjul eller tangenttryck.
- **Takeover-animation triggades av Google-recensioner vid polling (`public/app.js`)**: Polling-loopen triggade `celebrate()` för gamla Google-recensioner när listan uppdaterades. Begränsade `celebrate()` till nya `source === 'qr'`-recensioner och synkar övriga tyst.
