# Arhitectura TruckNav Next — open source

## Principiu

Un singur navigator activ controlează poziția map-matched, ruta, manevrele și recalcularea. Nu păstrăm două trasee concurente.

## Stack gratuit / open source

- **Android UI:** React Native existent + modul nativ Kotlin pentru servicii Android.
- **Hartă:** MapLibre Native / MapLibre React Native.
- **Date:** OpenStreetMap, cu atribuire.
- **Rutare:** Valhalla self-hosted, profil `truck`.
- **Geocodare:** Nominatim sau Photon self-hosted.
- **Voce:** Android TextToSpeech, limba română.
- **Backend comunitar:** API propriu, PostgreSQL + PostGIS; WebSocket/SSE pentru evenimente din apropiere.
- **Offline:** regiuni OSM și grafuri Valhalla generate pentru zone descărcate.

## Rutare camion

Profilul conține înălțime, lățime, lungime, greutate totală, sarcină pe axă, număr de axe, ADR/hazmat și opțiuni de evitare. Parametrii sunt trimiși la fiecare calcul și recalculare. Valhalla truck costing verifică accesul camionului și restricțiile de dimensiuni/greutate mapate în OSM.

Datele lipsă nu sunt echivalente cu drum permis. Aplicația trebuie să semnaleze că acoperirea restricțiilor este incompletă.

## Recalculare

Stări: IDLE → PREVIEW → NAVIGATING → REROUTING → NAVIGATING / ARRIVED / ERROR.

La abatere:
1. folosește poziția GPS curentă și map matching;
2. verifică precizia și confirmă abaterea pe mai multe fixuri;
3. pornește o singură cerere de rutare truck;
4. atașează un ID generației de rută;
5. ignoră răspunsurile întârziate ale cererilor vechi;
6. setează noua geometrie și instrucțiuni în același navigator;
7. elimină traseul vechi;
8. reia monitorizarea abaterii și a evenimentelor.

## Limite de viteză

Surse posibile: OSM `maxspeed:hgv`, apoi `maxspeed` numai ca limită generală dacă nu există una HGV. Valoarea trebuie asociată segmentului activ și țării/contextului legal. Dacă lipsește, afișează NECUNOSCUTĂ. Nu deduce limita camionului din viteza drumului sau dintr-un segment paralel.

Alertele la depășire se declanșează numai cu limită cunoscută și GPS stabil; repetă la fiecare prag suplimentar de 5 km/h, cu anti-spam.

## Camere și semne

Interoghează date OSM pentru `highway=speed_camera`, semne, semafoare, STOP, give_way și restricții. Anunță camera la 1.500 m și apoi din 500 în 500 m numai dacă poziția și direcția sunt validate. Datele comunitare pot completa, dar sunt etichetate „raportată de șofer”, nu „oficială”.

## Trafic Waze-like

OSM nu oferă în mod implicit viteze de trafic live. Modulul comunitar permite raportări de accidente, poliție, radar raportat, obstacole, lucrări, vehicule oprite și drum închis. Evenimentele au timp de expirare, confirmări, deduplicare și scor de încredere. Traficul inferat din viteze GPS anonimizate necesită consimțământ, volum suficient de șoferi și protecția datelor.

## Offline

Pachetele descărcate conțin harta și graful de rutare pentru regiune. Raportările live și traficul sunt indisponibile offline; aplicația indică ultima actualizare și nu afișează evenimente expirate drept actuale.

## Costuri și limite

Software-ul este open-source. Serverele publice gratuite sunt doar pentru dezvoltare și testare, nu pentru aplicația publicată. Pentru producție trebuie self-hosting sau un serviciu care permite explicit volumul de utilizare. Nu folosim tile servers publice OSM ca CDN pentru aplicație.

## Siguranță

Navigația nu înlocuiește indicatoarele și legislația. Orice restricție critică neverificată este semnalată. Nu promitem că OSM conține fiecare pod, limită, radar sau închidere.
