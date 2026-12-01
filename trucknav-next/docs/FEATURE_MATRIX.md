# Matrice funcțională

| Cerință | Sursă / componentă | Condiție |
|---|---|---|
| Rutare camion cu dimensiuni și masă | HERE RoutingEngine + Truck VehicleSpecification | Profil complet configurat |
| Limite comerciale de viteză camion | HERE SpeedLimit events / CVR | Hartă HERE versiunea minimă cerută de documentație și acoperire țară |
| Ghidare vocală | HERE maneuver notifications + Android TTS | Test voce română pe telefon |
| Recalculare după abatere | RouteDeviation + RoutingEngine | Politică proprie, pornire din poziția map-matched actuală |
| Rute mai bune din cauza traficului | DynamicRoutingEngine | Internet și cost/cotă pentru cererile periodice |
| Accidente, lucrări, închideri, blocaje | HERE TrafficEngine | Acoperire și actualitate variabile regional |
| Camere radar | HERE WarnerEngine | Disponibilitate diferită după țară și legislație |
| Restricții camion | HERE TruckRestrictionWarning | Depinde de completitudinea hărții |
| Semne rutiere | HERE WarnerEngine RoadSign | Numai tipurile suportate; nu toate semnele sunt incluse |
| Raportări comunitare | Backend propriu | Necesită conturi, server, moderare și masă critică de utilizatori |
| Avertizare la 1,5 km, repetare 500 m | Logică aplicație peste evenimentele confirmate | Nu inventează poziții lipsă |
| Avertizare viteză la +5 km/h | Logică aplicație | Limită validă și GPS stabil |
| Offline | HERE Navigate + hărți descărcate | Descărcarea regiunilor și spațiu local |
| Semafoare | Date hartă / semne suportate | Nu promitem detectare universală; nu există recunoaștere vizuală implicită |

## Ce nu trebuie promis

- Nu există garanție că toate radarele, semafoarele sau indicatoarele sunt cartografiate.
- HERE nu este Waze: nu oferă automat aceeași masă de raportări comunitare.
- Nu se poate confirma acoperirea completă a României fără testare pe trasee reale și confirmare contractuală de la furnizor.
- Alertele radar sunt activate doar în țările unde furnizorul și legislația permit acest lucru.
- Datele din OSM pot completa unele goluri, dar nu pot fi tratate ca adevăr legal garantat.
