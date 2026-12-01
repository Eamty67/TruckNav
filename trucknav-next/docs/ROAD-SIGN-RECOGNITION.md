# Recunoașterea indicatoarelor și semafoarelor

## Ce este implementat în nucleul aplicației
- Interpretarea elementelor OSM cartografiate: STOP, Cedează trecerea, semafoare, acces interzis, limite de gabarit/tonaj/viteză, treceri de pietoni și treceri la nivel cu calea ferată.
- Transformarea răspunsurilor Overpass în obiecte de semnalizare.
- Anunțare vocală declanșată de apropierea GPS, cu memorarea elementelor deja anunțate pentru a evita repetarea la fiecare actualizare GPS.
- Fiecare obiect păstrează sursa datelor; OSM nu este echivalent cu recunoașterea camerei și poate avea lipsuri.

## Recunoaștere prin camera telefonului
Citirea efectivă a indicatoarelor văzute de cameră și identificarea culorii/stării semaforului necesită un modul de computer vision rulat pe dispozitiv, set de date/model și teste pe indicatoare reale din țările folosite. Nu este corect să declarăm această funcție implementată doar pentru că harta conține un semafor sau un tag OSM.

Înainte de activarea acestei funcții:
1. alegerea unui model open-source cu licență compatibilă și verificarea drepturilor asupra setului de antrenare;
2. detectarea indicatoarelor și clasificarea lor pe imagini din camera frontală;
3. pentru semafoare, clasificarea separat a culorii și a direcției relevante pentru camion;
4. filtrarea temporală a detecțiilor, prag de încredere, distanță estimată și suprimarea anunțurilor duplicate;
5. testare pe timp de zi/noapte, ploaie, reflexii, lucrări și semafoare multiple;
6. anunțul nu trebuie să instruiască șoferul să treacă pe roșu sau să ignore semnele fizice.

## Reguli de siguranță
- Indicatoarele fizice și semafoarele reale au prioritate față de aplicație.
- Dacă datele lipsesc sau recunoașterea este incertă, aplicația nu inventează semnalizarea.
- Anunțurile sunt informative; șoferul trebuie să respecte semnalizarea rutieră și regulile locale.
- Serviciile publice Overpass sunt doar pentru dezvoltare la trafic redus; producția necesită infrastructură proprie sau un serviciu cu termeni adecvați.
