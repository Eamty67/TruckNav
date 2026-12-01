# Matrice funcțională — stack gratuit

| Funcție | Implementare | Limită |
|---|---|---|
| Hartă | MapLibre + OSM | Necesită sursă de tile-uri conform politicii |
| Rutare camion | Valhalla truck self-hosted | Depinde de completitudinea restricțiilor OSM |
| Înălțime/lățime/lungime/greutate/axe | Parametri truck Valhalla | Doar restricții mapate |
| Ghidare vocală română | Android TTS | Test pe dispozitiv |
| Recalculare GPS | Logică aplicație + Valhalla | Necesită GPS precis și conectivitate; offline doar cu graf local |
| Limite HGV | OSM maxspeed:hgv / maxspeed | Acoperire neuniformă; NECUNOSCUTĂ când lipsește |
| Camere | OSM + raportări comunitare | Nu garantează inventar complet |
| STOP/semafoare/indicatoare | OSM | Date incomplete, nu promitem recunoaștere universală |
| Trafic live | Raportări comunitare și agregare GPS cu acord | Nu există acoperire instantanee înainte de a avea comunitate |
| Accidente/lucrări/închideri | Backend comunitar | Depinde de raportări și confirmări |
| Offline | Hărți și grafuri predescărcate | Necesită generare și actualizare regiuni |
| Server | Self-hosted | Fără abonament API, dar necesită hardware, curent și internet |

## Ce nu trebuie promis

- Nu există trafic live gratuit universal doar din OSM.
- Nu există garanție de toate radarele sau limitele camionului.
- Nu se consideră datele lipsă drept permisiune de acces.
- Serviciile publice de demonstrație au limite și nu sunt infrastructură de producție.
