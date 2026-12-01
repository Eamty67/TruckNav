# Arhitectura TruckNav Next

## 1. Principiu de proiectare

Aplicația are un singur motor autoritar de navigație. Nu desenăm o rută într-un WebView și nu rulăm separat o a doua rută ascunsă. Poziția map-matched, ruta activă, progresul, limitele și avertizările provin din aceeași sesiune de navigație.

## 2. Componente

### Android / Kotlin
- **HERE MapView + VisualNavigator**: hartă nativă, poziție map-matched, traseu și manevre.
- **RoutingEngine**: rute truck și alternative, folosind specificația completă a camionului.
- **Navigator / VisualNavigator**: ghidare pas cu pas, progres și evenimente.
- **WarnerEngine**: camere de siguranță, restricții camion, indicatoare, zone și avertizări suportate de HERE.
- **TrafficEngine**: incidente și trafic de-a lungul rutei.
- **DynamicRoutingEngine**: propuneri periodice de rute mai rapide pe baza traficului.
- **Android foreground service**: sesiune de navigație persistentă și notificare de navigație.
- **TextToSpeech**: voce română; audio focus de navigație și prioritizare pentru avertizări urgente.

### Backend comunitar (modul separat)
- autentificare anonimă/cont;
- raportare accident, poliție, radar raportat, obstacol, vehicul oprit, drum închis, lucrări și pericol;
- expirare automată a raportărilor;
- deduplicare, reputație/confirmări și protecție anti-spam;
- moderare și audit;
- distribuție geografică a evenimentelor către șoferii din apropiere.

Raportările comunitare nu trebuie confundate cu camerele oficiale sau cu limitele legale furnizate de hartă.

## 3. Rutare camion

Profil obligatoriu:
- înălțime totală;
- lățime;
- lungime;
- masă totală și, dacă furnizorul permite, masa pe axă;
- număr de axe;
- tip camion/remorcă;
- marfă periculoasă / coduri ADR, dacă se aplică;
- preferințe: taxe, feribot, drumuri înguste, tuneluri și zone restricționate.

Profilul se aplică atât la calculul inițial, cât și la fiecare recalculare și la monitorizarea limitelor comerciale de viteză. Nu acceptăm revenirea implicită la profil CAR.

## 4. Recalculare fără rute paralele

Stări: IDLE → ROUTE_PREVIEW → NAVIGATING → REROUTING → NAVIGATING / ARRIVED / ERROR.

La abatere:
1. primește evenimentul de abatere de la navigator;
2. verifică mai multe actualizări GPS map-matched și acuratețea;
3. blochează cererile duplicate;
4. construiește un nou waypoint de plecare din poziția map-matched actuală și direcția de deplasare;
5. calculează o rută truck către aceeași destinație, păstrând toate restricțiile vehiculului;
6. invalidează răspunsurile întârziate ale rutelor vechi printr-un request/session ID;
7. setează noua rută în același navigator și elimină ruta veche;
8. repornește DynamicRoutingEngine cu noua rută;
9. anunță vocal recalcularea și noua instrucțiune.

Nu se pornește recalcularea din originea inițială și nu se păstrează simultan două trasee active. Pentru o abatere mică, se poate oferi revenirea la ruta aleasă; pentru abatere semnificativă se recalculează până la destinație din poziția actuală.

## 5. Limite de viteză

Ordinea surselor:
1. limita comercială pentru camion (CVR/HGV) returnată de motorul de navigație;
2. limita legală generală pentru segment, numai dacă nu există limită camion separată;
3. date locale verificate, cu proveniență și dată;
4. dacă nu există valoare sigură: UNKNOWN.

Ecranul afișează permanent:
- LIMITĂ CAMION: valoare / NECUNOSCUTĂ;
- VITEZĂ GPS;
- diferența față de limită.

Alertele se declanșează după toleranță configurabilă și se repetă la fiecare prag suplimentar de 5 km/h, fără spam în aceeași treaptă. Limita se schimbă numai la confirmarea intrării pe noul segment, nu doar pentru că există un drum paralel în apropiere.

## 6. Avertizări și audio

Prioritate: pericol/restricție critică → depășire viteză → cameră → manevră → trafic informativ.

Cameră: avertizare inițială la 1.500 m și actualizare la fiecare 500 m până la trecere, doar când datele furnizorului sau o raportare verificată indică obiectul. Semnele și semafoarele sunt anunțate numai când tipul și poziția au fost furnizate de o sursă validă.

## 7. Offline și pierderea conexiunii

- navigația continuă cu hărțile și datele offline descărcate;
- traficul live și raportările comunitare sunt marcate indisponibile/stale;
- nu se afișează ca actuale date expirate;
- la reconectare, se sincronizează raportările și se actualizează traficul.

## 8. Confidențialitate și siguranță

- colectare minimă de locație;
- transmitere comunitară doar cu acord explicit;
- fără publicarea traseului personal sau a istoricului complet;
- raportările au expirare și mecanism de contestare;
- aplicația nu încurajează atingerea ecranului în mers.
