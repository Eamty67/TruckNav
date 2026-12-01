# Activare HERE SDK Navigate

## Atenție la licență și cost

HERE SDK Navigate **nu este inclus în HERE Base Plan**. Pentru a-l descărca și utiliza, HERE cere onboarding suplimentar și acceptarea unei oferte/licențe în Sales Portal. Prețul exact depinde de contract și utilizare; nu presupunem că este gratuit și nu activăm costuri fără aprobarea proprietarului proiectului.

HERE Explore este disponibil mai ușor prin Base Plan și poate fi folosit pentru prototipul de hartă/rutare, dar nu include navigația turn-by-turn. Nu îl prezentăm drept înlocuitor complet pentru Navigate.

Documentație oficială: https://docs.here.com/here-sdk/docs/android-get-started

## Pașii proprietarului contului

1. Creează/folosește contul HERE Developer și intră în HERE Platform.
2. Înregistrează o aplicație în Access Manager.
3. Creează credențiale OAuth 2.0 și descarcă `credentials.properties`. Păstrează fișierul privat.
4. Cere acces la HERE SDK for Android **Navigate** și verifică oferta, costul, limitele și acoperirea României/Europei.
5. După acceptarea ofertei, descarcă pachetul HERE SDK Navigate.
6. Pentru integrarea AAR locală, pune fișierul AAR în `app/libs/` (nu îl încărca în Git dacă licența nu permite).
7. Alternativ, folosește Artifactory HERE cu un token separat pentru descărcarea dependenței.
8. Configurează local valorile de autentificare și construiește proiectul.

## Reguli pentru secrete

- Nu trimite Access Key ID, Access Key Secret sau tokenuri în conversații, capturi de ecran ori issue-uri publice.
- Nu comite `credentials.properties`, fișiere `local.properties`, tokenuri Artifactory sau fișiere cu secrete.
- În GitHub Actions se folosesc secrets cu acces minim și fără afișarea valorilor în log.
- Cheile de runtime și credențialele de descărcare SDK sunt secrete diferite; nu le reutiliza.

## Verificări contractuale înainte de dezvoltare completă

- licența permite distribuirea aplicației către utilizatorii vizați;
- numărul de utilizatori/dispozitive și volumul de rutare sunt acoperite;
- acces la HERE SDK Navigate, nu doar Explore;
- hărți, trafic, CVR truck speed limits, restricții și camere disponibile în România și țările de tranzit;
- condiții de utilizare offline și descărcare regiuni;
- permisiuni de afișare/avertizare pentru camere în fiecare țară.
