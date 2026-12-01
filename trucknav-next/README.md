# TruckNav Next — Waze pentru camioane

Proiect separat de aplicația actuală, dezvoltat pe ramura `trucknav-next-here`. Aplicația veche rămâne neatinsă pe `main`.

## Obiectiv

Aplicație Android de navigație pentru camioane, cu:
- rutare comercială pentru camion, în funcție de dimensiuni, greutate, axe și marfă periculoasă;
- ghidare vocală pas cu pas în română;
- limite de viteză comerciale pentru camion, afișate permanent;
- avertizări pentru depășirea vitezei;
- restricții de gabarit/tonaj, indicatoare și camere acolo unde furnizorul are date legale și disponibile;
- trafic, accidente, lucrări, drumuri închise și rute alternative;
- recalculare sigură pornind din poziția map-matched actuală;
- raportări comunitare în stil Waze;
- funcționare degradată fără internet, cu hărți descărcate și avertizări locale disponibile.

## Motor ales

**HERE SDK for Android — Navigate edition** este motorul principal propus. Este ales deoarece documentația oficială confirmă rutare truck, specificații de vehicul, limite comerciale de viteză pentru camion (CVR), avertizări de restricții camion, camere de siguranță, ghidare vocală și date de trafic. Navigate este necesar pentru ghidare turn-by-turn; Explore nu include navigația turn-by-turn.

Documentație:
- [Truck navigation](https://docs.here.com/here-sdk/docs/android-navigation-truck)
- [Navigation](https://docs.here.com/here-sdk/docs/android-navigation)
- [Traffic Engine](https://docs.here.com/here-sdk/docs/android-traffic-engine)
- [Navigation warners](https://docs.here.com/here-sdk/docs/android-navigation-warners)
- [Dynamic routing](https://docs.here.com/here-sdk/docs/android-navigation-optimization)

## Cerințe externe înainte de integrarea SDK

HERE Navigate este un SDK comercial/licențiat. Pentru compilarea aplicației reale sunt necesare:
1. cont HERE Developer și proiect/aplicație HERE;
2. acces/licență pentru HERE SDK for Android Navigate;
3. SDK Android descărcat conform licenței HERE;
4. cheile/creditele HERE configurate local sau ca GitHub Actions Secrets — niciodată în Git;
5. confirmarea costurilor, cotelor și disponibilității datelor pentru România și țările tranzitate.

Nu includem chei fictive și nu pretindem că funcțiile furnizorului sunt active înainte de integrare și test.

## Structura proiectului

- `SETUP_HERE.md` — pașii de activare a licenței și configurarea sigură a credențialelor;
- `docs/ARCHITECTURE.md` — arhitectură și fluxuri;
- `docs/FEATURE_MATRIX.md` — funcții și limite de acoperire;
- `docs/RELEASE_GATES.md` — criterii obligatorii de testare;
- `config/truck-profile.example.json` — profil de camion demonstrativ, fără date personale.

## Principiu de siguranță

Datele de hartă și avertizările sunt asistență, nu înlocuiesc indicatoarele și legislația. Dacă limita legală pentru camion nu este disponibilă sau nu poate fi confirmată, aplicația afișează „NECUNOSCUTĂ”, nu inventează o valoare. Nu se calculează rute prin restricții critice doar pentru că lipsesc datele.
