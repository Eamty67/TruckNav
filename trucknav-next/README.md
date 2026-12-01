# TruckNav Next — Waze gratuit pentru camioane

Proiect separat de aplicația existentă, pe ramura `trucknav-next-free`. Aplicația veche de pe `main` nu este modificată.

## Decizie tehnică: fără abonamente comerciale

Nu folosim Google Maps Platform, HERE Navigate, Mapbox Directions sau servicii plătite. Folosim software open-source și date OpenStreetMap:

- **Hartă:** MapLibre Native / MapLibre React Native.
- **Date hartă:** OpenStreetMap (OSM), cu atribuire obligatorie.
- **Rutare camion:** Valhalla self-hosted, costing `truck`, cu dimensiuni și restricții.
- **Geocodare:** Nominatim self-hosted sau Photon self-hosted.
- **Trafic și raportări comunitare:** backend propriu, cu raportări de la șoferi; nu pretindem că avem trafic live universal.
- **Voce:** Android TextToSpeech în română.
- **Offline:** pachete de hartă și rutare pregătite pentru regiunea descărcată.

## Funcții urmărite

Rutare pentru camion (înălțime, lățime, lungime, greutate, axe și ADR), ghidare vocală, recalculare din poziția GPS actuală, limite de viteză când datele există, avertizări de restricții și camere cartografiate, trafic și incidente raportate de comunitate, hărți offline.

## Realitatea costurilor

Codul și motoarele open-source pot fi gratuite. Pentru a servi mulți utilizatori online, un server Valhalla, server de hărți, geocodare și backend comunitar pot necesita un calculator/server și conexiune. Putem începe cu instanțe publice pentru dezvoltare, dar nu le tratăm ca infrastructură de producție: au limite, politici de utilizare și nu garantează disponibilitate. O aplicație fără abonament comercial nu înseamnă trafic live gratuit garantat.

## Important despre acuratețe

OSM este o hartă colaborativă. Rutarea truck verifică restricțiile existente în date, dar nu poate garanta evitarea tuturor podurilor joase sau restricțiilor care lipsesc din hartă. Limita legală camion necunoscută va fi afișată ca „NECUNOSCUTĂ”, nu inventată. Camerele și semnele se anunță doar dacă există date suficient de precise.

## Documentație proiect

- `docs/ARCHITECTURE.md` — arhitectura open-source;
- `docs/FEATURE_MATRIX.md` — ce poate și ce nu poate garanta;
- `docs/FREE_STACK_SETUP.md` — instalare și infrastructură gratuită/self-hosted;
- `docs/RELEASE_GATES.md` — teste înainte de utilizare;
- `config/truck-profile.example.json` — profil demonstrativ;
- `docs/FREE_STACK_SETUP.md` — instalare și infrastructură gratuită/self-hosted.

Surse tehnice:
- [Valhalla truck routing](https://valhalla.github.io/valhalla/api/route/api-reference/)
- [MapLibre Native](https://maplibre.org/)
- [OpenStreetMap](https://www.openstreetmap.org/copyright)
- [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/)
