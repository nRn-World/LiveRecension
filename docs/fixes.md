# Fixes

Last updated: 2026-12-01

- **Överlappande förloppsindikator och QR-kort på mobil (`public/styles.css`)**: `.rail` hade `position: sticky; bottom: 0` kombinerat med `padding: 26vh 0 8px` på `.review`, vilket gjorde att bottenraden och guldlinjen flöt ovanpå QR-kortet. Ändrade `.rail` till `position: static`, minskade top-padding på `.review` och justerade `.rail-meta` / `.live` för smala skärmar.
