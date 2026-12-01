# Bistro Sjöbris · Live Recensioner

Ett tablet-system som visar restaurangens senaste recensioner i en ständigt rullande,
animerad spellista – och låter gäster skanna en QR-kod, lämna ett betyg och se sin
recension dyka upp på skärmen direkt.

Byggt för **Bistro Sjöbris Tapas**, Hammarby Kaj 18, Stockholm.

## Starta

```bash
npm install
npm start
```

Öppna sedan **http://localhost:4321** i webbläsaren (helst i helskärm på en tablet).

- `http://localhost:4321` – tabletskärmen
- `http://localhost:4321/rate` – formuläret som QR-koden pekar på

Som standard lyssnar servern bara på `127.0.0.1`, så QR-koden pekar på `localhost`
(perfekt för att klicka sig vidare i demon). Vill du skanna med en riktig telefon
på samma wifi: kör `HOST=0.0.0.0 npm start` – då pekar QR-koden automatiskt på
datorns LAN-adress. Windows kan då fråga om brandväggsåtkomst. Kör man på en
hostad server sätter man `PUBLIC_URL` i `.env`.

## Så funkar demon

1. Skärmen roterar genom recensionerna: långsam inzoomning/utzoomning på bilderna,
   stjärnor som poppar in, citat, betyg och recensent. Recensentens riktiga
   Google-profilbild visas när den finns – annars initialer i en guldmedaljong.
   Recensioner utan foto får en lugn interiörbild från Google Maps med en mycket
   långsam inzoomning – aldrig en svart skärm och inga extrema matnärbilder.
2. Scanna QR-koden (eller öppna `/rate` i en annan flik) och lämna ett betyg.
   Gästen kan **frivilligt** lägga till en bild – på sig själv eller på maten.
   Bilden beskärs automatiskt till en avatar och visas också som recensionsbild.
   Gästen kan också kryssa i **Visa inte min recension på skärmen** – då syns den
   varken i loopen eller i betyget och sparas bara för restaurangen.
3. Tabletten får recensionen via Server-Sent Events och visar en "Ny recension"-animation
   innan den läggs först i listan.

Tangentbord på tabletten: **mellanrum** pausar, **←/→** byter recension, **F** eller knappen **Helskärm** går till helskärm.

## Koppla riktiga Google Maps-recensioner

1. Skapa ett projekt i Google Cloud Console och aktivera **Places API (New)**.
2. Skapa en API-nyckel och hämta restaurangens **Place ID**
   (Places API – Place Details, eller Googles Place ID Finder).
3. Skapa `.env`:

```bash
GOOGLE_PLACES_API_KEY=din_nyckel
GOOGLE_PLACE_ID=ChIJ...
```

4. Starta om. Nu hämtas betyg, antal recensioner, recensionstexter och platsbilder
   från Google och exempelrecensionerna tas bort automatiskt.

API-nyckeln lämnar aldrig servern: platsbilderna proxas via `/api/google-photo`.

**Bilduppladdning**

- Helt frivillig. Gästen väljer en JPG-, PNG- eller WebP-bild (max 15 MB innan
  webbläsaren skalar ner den till max 1400 px och skickar den som JPEG).
- Servern kontrollerar bildens magiska bytes, sparar den i `public/uploads/` med
  slumpmässigt filnamn och kopplar den till recensionen.
- Uppladdade bilder tas bort automatiskt när demodata återställs.

**Integritet**

- Dolda recensioner sparas med `hidden: true` i `data/reviews.json`, filtreras
  bort från `/api/feed` och räknas inte in i betyget eller antalet recensioner.
- Ingen bild sparas för en dold recension.

**Bra att veta**

- Google returnerar max **5 recensioner** per plats via Places API. De senaste visas;
  QR-recensioner läggs till ovanpå och syns direkt på skärmen.
- Google har ingen push-API – servern cachar i **5 minuter**, så nya
  Google-recensioner dyker upp inom några minuter. Lokala QR-betyg är omedelbara.
- Google har inte heller något API för att **skriva** recensioner, och automatiserade
  recensioner är inte tillåtna. Efter inskickningen erbjuder formuläret därför en
  knapp till Googles recensionsformulär; texten kopieras så gästen själv kan klistra
  in och publicera. Den recensionen syns på Google först när gästen har publicerat
  den, och systemet kan inte läsa in den igen live.
- Följ Googles visningskrav (bland annat attribution och deras logotyp) om du publicerar
  tjänsten skarpt.
- Recensionerna i `data/seed-reviews.json`: Zelia, Niklas, Joseph, Birgitta och Beatrice
  är hämtade från restaurangens publika Google Maps-sida. Övriga är tydligt markerade
  exempelrecensioner för demon.

## Anpassa

- `lib/place.js` – namn, adress, betyg, telefon och Googles recensionslänk
  (`googleReviewUrl`).
- `data/seed-reviews.json` – demo-recensioner och bilder.
- `public/images/` – bilderna som visas. De är hämtade från restaurangens
  Google Maps-galleri, beskurna till 16:10 och lätt färgkorrigerade. Även
  recensenternas profilbilder (`public/images/avatars/`) kommer från Google.
  Recensioner utan foto använder `interior-night.jpg` som lugn bakgrund med en
  mycket subtil zoom. Allt bildmaterial är verkligt – inga AI-bilder används.
- `.env` – `SLIDE_SECONDS` styr hur länge varje recension visas (default 11 s),
  `HOST=0.0.0.0` öppnar för telefoner på samma wifi.

Återställ demodata (endast från serverns egen dator):

```bash
curl -X POST http://localhost:4321/api/reset
```

## Publicering / kiosk

- Starta med `npm start` på en liten dator/mini-PC vid restaurangen.
- Sätt tabletten i kiosk-/guided access-läge och öppna `http://<dator-ip>:4321` i helskärm.
- Sidan försöker hålla skärmen vaken via Screen Wake Lock när webbläsaren tillåter det.
- För extern hosting krävs en Node-server (SSE och fillagring); sätt `PUBLIC_URL`
  till den publika adressen så att QR-koden pekar rätt.
