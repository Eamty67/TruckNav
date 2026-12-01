# Criterii obligatorii înainte de APK de drum

## Teste de birou
- [ ] Build debug/release fără erori.
- [ ] Cheile HERE nu apar în Git, APK logs sau rapoarte.
- [ ] Profilul camionului persistă și este aplicat la rutare și tracking.
- [ ] Ruta alternativă păstrează toate restricțiile camionului.
- [ ] Un răspuns întârziat al unei rute vechi nu poate suprascrie ruta nouă.
- [ ] O singură rută este activă în navigator.
- [ ] Limita necunoscută se afișează ca NECUNOSCUTĂ, niciodată 0 sau o valoare inventată.
- [ ] TTS română, întrerupere pentru avertizare critică și reluare ghidare.
- [ ] Permisiuni foreground location / notification și reluare după lifecycle Android.

## Teste pe traseu în România
- [ ] Autostradă, drum european, drum național, drum județean și localitate.
- [ ] Schimbarea limitei la intrare/ieșire din localitate.
- [ ] Limită comercială camion diferită de limita autoturismelor.
- [ ] Drum cu restricție de înălțime, greutate, lățime sau acces HGV.
- [ ] Abatere reală de la traseu: ruta nouă pornește din poziția curentă și înlocuiește ruta veche.
- [ ] Drum paralel: GPS nu declanșează recalculări false repetate.
- [ ] Tunel / pierdere GPS / revenire GPS.
- [ ] Trafic, accident și închidere: alertă și alternativă dacă furnizorul oferă date.
- [ ] Camere și indicatoare: verificare pe teren; distanțe 1.500 m și 500 m.
- [ ] Test pe mai multe țări europene și reguli locale pentru camere.

## Condiții de publicare
APK-ul nu se declară gata pentru camion până când toate testele critice de siguranță au trecut. Orice funcție fără acoperire confirmată trebuie marcată ca indisponibilă, nu simulată.
