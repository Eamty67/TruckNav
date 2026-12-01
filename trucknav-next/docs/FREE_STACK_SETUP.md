# Setup gratuit / self-hosted

## Dezvoltare

1. MapLibre pentru randarea hărții.
2. Date OpenStreetMap pentru România și țările necesare.
3. Valhalla compilat local sau rulat în Docker pentru rutare truck.
4. Nominatim/Photon pentru căutare de adrese, preferabil self-hosted pentru utilizare regulată.
5. Backend comunitar PostgreSQL + PostGIS.
6. Android TTS pentru instrucțiuni vocale în română.

## Valhalla

Se generează tile-urile Valhalla din extrase OSM pentru aria dorită. Serviciul se rulează pe propriul server; aplicația trimite cereri cu `costing=truck` și parametrii reali ai vehiculului. Pentru test se poate folosi un endpoint public numai în limitele politicii sale, fără a-l trata ca SLA sau serviciu de producție.

## Hărți

OpenStreetMap permite reutilizarea datelor cu atribuire ODbL. Tile serverul public standard OSM nu este un CDN gratuit pentru aplicații comerciale sau trafic intens. Pentru producție se folosesc tile-uri generate/self-hosted sau un furnizor cu termeni compatibili.

## Backend comunitar

Entități minime: utilizatori pseudonimi, raportări cu tip/locație/direcție/expirare, confirmări, evenimente rutiere și viteze agregate numai cu acord explicit și anonimizare.

Raportările se distribuie în raza relevantă, cu expirare și protecție anti-spam. Nu stocăm traseul complet al șoferului.

## Fără costuri ascunse

Nu sunt necesare chei Google sau HERE. Cheile serverului propriu, dacă există, rămân doar în configurația privată. „Gratuit” înseamnă fără licență API comercială; serverul și mentenanța pot avea cost dacă nu există hardware propriu.
