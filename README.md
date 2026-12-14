# Výdavky

Osobná PWA na mesačné výdavky, robená hlavne pre mobil. Každý mesiac má jeden zoznam
a jedno hlavné číslo: koľko ešte **ostáva zaplatiť**.

- Položka má názov, sumu, počet platieb v mesiaci a voliteľne deň v týždni.
- Suma dole sa mení už pri písaní, ešte pred uložením.
- `Zaplatiť` je priamo na riadku. Po poslednej platbe v mesiaci tlačidlo zošedne.
- Šablóna sa sama objaví aj v ďalšom mesiaci. Týždenná platba si počet dopočíta
  (mesiac so štyrmi nedeľami má 4 platby, s piatimi 5).
- Čo sa nezaplatí, ostane v starom mesiaci a nový mesiac na to upozorní.
- Appka beží aj bez siete. Nikam nič neposiela.
- Dve témy, svetlá a tmavá. Prepínajú sa v nastaveniach a voľba sa zapamätá.

Presné správanie a kontrolné príklady sú v [docs/ZADANIE.md](docs/ZADANIE.md).

## Príkazy

```sh
npm install
npm test            # všetky testy
npm run typecheck
npm run dev         # http://localhost:4175
npm run build       # typecheck + build + service worker do dist/
npm run preview     # hotový build lokálne
```

Node 24 (pozri `.nvmrc`).

## Kde sú dáta

Etapa A: dáta sú **iba v prehliadači** na danom zariadení. Prehliadač ich môže zmazať
a úplne sa tomu zabrániť nedá. Appka preto robí toto:

- Stav drží v dvoch kópiách (`localStorage` a IndexedDB). Pri štarte vezme novšiu a druhú opraví.
- Poškodenú kópiu nikdy potichu neprepíše. Odloží ju a dá sa stiahnuť v nastaveniach.
- Žiada prehliadač o trvalé úložisko. Výsledok je vidno v nastaveniach.
- Vyzve na pridanie na plochu. Na iPhone sa tým vypína mazanie po 7 dňoch bez použitia.
- Po 14 dňoch bez zálohy pripomenie zálohu.
- Service worker maže iba vlastné staré cache, nikdy dáta.

**Záloha:** nastavenia (tri bodky hore) → `Zálohovať do súboru`. Vznikne súbor
`vydavky-RRRR-MM-DD.json`. Obnova: `Obnoviť zo zálohy`. Obnova nahradí všetky dáta
a hneď po nej sa dá vrátiť späť.

Na iPhone si appku pridaj na plochu ako prvé. Dáta zadané v Safari sa do appky na ploche
neprenesú.

## Štruktúra

- `src/core/` – čistá logika bez prehliadača: sumy v centoch, dátumy, výpočty, akcie, mesiace
- `src/storage/` – dve kópie stavu, záloha a obnova, nastavenia zariadenia, karanténa
- `src/app/` – obrazovka: zoznam, formulár, panely, upozornenia, PWA
- `scripts/` – generovanie ikon a service workera (bez závislostí)
- `tests/` – testy písané podľa zadania, nie podľa kódu

Sumy sa všade počítajú v celých centoch. Čas a nové id prichádzajú do jadra zvonka,
takže testy nezávisia od hodín ani od časovej zóny.

## Farby

Téma nastavuje iba tri farby: `--bg`, `--fg` a `--accent`. Sú na začiatku
`src/app/style.css`, pre každú tému jeden blok. Všetky ostatné farby (plochy, čiary,
vedľajší text, zaplatené, chyby) sa z nich počítajú cez OKLCH. Zmeniť vzhľad teda znamená
zmeniť najviac šesť hodnôt.

Plný vzhľad chce Chrome alebo Edge 119+, Safari 18+ alebo Firefox 128+. V staršom
prehliadači appka funguje, iba plochy majú farbu pozadia a zaplatené ani chyby nemajú
vlastnú farbu.

## Nasadenie

GitHub Pages cez `.github/workflows/ci.yml`: testy → build → nasadenie z vetvy `main`.
V nastaveniach repozitára musí byť Pages → Source = GitHub Actions.

## Stav

- [x] Etapa A – appka v prehliadači (zoznam, platby, šablóny, záloha, PWA)
- [ ] Etapa B – kópia na serveri (PHP 8.2 + SQLite), až po pár dňoch používania etapy A
