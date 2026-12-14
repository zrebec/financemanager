# Výdavky (financemanager) — presné zadanie

Osobná PWA na mesačné výdavky. Primárne zariadenie je mobil. Používa ju jeden človek (Fox).
Rozhranie je po slovensky. Všetky sumy sú v EUR.

Tento dokument je záväzný. Čo v ňom nie je, to sa nerobí. Keď je niečo nejasné alebo si
dve miesta odporujú, **nehádaj**: zapíš to do výstupu ako otázku k zadaniu.

## Stav krokov

| Krok | Obsah | Stav |
|---|---|---|
| A1 | Kostra projektu, nástroje, CI | hotové |
| A2 | Jadro (čistá logika) | hotové, 218 testov |
| A3 | Úložisko v prehliadači, export a import (vrátane A3b: fronty a časový limit) | hotové |
| A4 | Zoznam, spodná lišta, Zaplatiť, akcie riadku | hotové, spolu 678 testov |
| A5 | Pridanie a úprava so živou sumou (vrátane opráv A5b) | hotové, spolu 789 testov |
| A6a | Menu, záloha, ochrana dát (vrátane opráv A6c) | hotové, spolu 925 testov |
| A6b | PWA: ikony, service worker, inštalácia | hotové, spolu 1 041 testov |
| A7 | Svetlá a tmavá téma, prepínač v menu (časť 13) | hotové, spolu 1 157 testov |
| A8 | Zelená ikona a favicon (časť 14) | hotové, spolu 1 182 testov |
| B | PHP 8.2 + SQLite na hostingu | neskôr, teraz neimplementovať |

---

## 1. Pravidlá práce

1. Pracuje sa v koreni tohto repozitára. Je to samostatný git repozitár.
2. **Žiadne commity.** Nespúšťaj `git add`, `git commit`, `git stash`, `git reset`, `git checkout`.
   Commity robí Fox sám.
3. **Žiadne nové závislosti.** V `package.json` je všetko, čo treba (vite, vitest, typescript,
   jsdom, fake-indexeddb). Ak si myslíš, že niečo chýba, napíš to do výstupu a nerob to.
4. Vlastníctvo súborov:
   - kód (Opus) mení iba `src/`, `index.html`, `public/`, `scripts/`, `vite.config.ts`;
   - testy (Sonnet) menia iba `tests/`;
   - `docs/ZADANIE.md`, `package.json`, `tsconfig.json`, `vitest.config.ts` a `.github/` sa nemenia.
5. Príkazy: `npm run typecheck`, `npm test`, `npm run build`. Typecheck pokrýva aj `tests/`.
   Sieť nie je potrebná. Nespúšťaj `npm install` ani dev server.
6. TypeScript je prísny (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`,
   `noUnusedLocals`). Typy sa importujú cez `import type`. Žiadne `any`, žiadne `@ts-ignore`.
7. Bez frameworku. Čistý TypeScript a DOM API.
8. Identifikátory v kóde sú anglicky. Texty pre používateľa sú slovensky, s diakritikou,
   presne tak, ako sú napísané v tomto dokumente. Komentáre sú slovensky, krátke, iba tam,
   kde nie je zrejmé „prečo“.
9. Jadro (`src/core/`) je čisté: žiadny DOM, žiadne úložisko, žiadne `Date.now()`,
   žiadne `new Date()` bez argumentu, žiadne `Math.random()`, žiadne `crypto`.
   Čas a nové id vždy prídu zvonka cez `Ctx`.
10. Appka nerobí žiadne sieťové požiadavky. Žiadne externé fonty, obrázky ani skripty.

### Pravidlá pre testy

- Testy sú v `tests/core/`, `tests/storage/`, `tests/app/`, súbory `*.test.ts`.
- **Očakávané hodnoty sa berú zo zadania, nikdy z kódu.** Ak sa kód správa inak ako zadanie,
  test má zlyhať a rozdiel sa nahlási. Test sa kódu neprispôsobuje.
- Testy používajú iba verejné rozhranie opísané v zadaní (exporty a `data-testid`).
- Dátumy v testoch sa tvoria lokálnym konštruktorom, napr. `new Date(2026, 11, 14, 10, 0)`,
  aby testy nezáviseli od časovej zóny.
- Test, ktorý potrebuje DOM, má na prvom riadku `// @vitest-environment jsdom`.
- IndexedDB v testoch: `import { IDBFactory } from 'fake-indexeddb'` a nová továreň pre každý test.
- Sumy vo formátovaných textoch obsahujú nezlomiteľnú medzeru (U+00A0). V testoch obrazovky
  porovnávaj radšej atribút `data-cents`, alebo text porovnaj s výstupom `formatEur`.

---

## 2. Ako sa appka správa (pravidlá)

### 2.1 Pojmy

- **Mesiac** je zoznam položiek, označený `YYYY-MM`.
- **Položka** je jedna platba v danom mesiaci: názov, suma jednej platby, frekvencia,
  voliteľne deň v týždni, príznak šablóny.
- **Frekvencia** je počet platieb v tomto mesiaci (celé číslo 1 až 31).
- **Zaplatenie** je jeden záznam o úhrade: dátum a suma v čase úhrady.
- **Šablóna** je položka, ktorá sa objaví aj v ďalšom mesiaci.

### 2.2 Sumy

Pre jednu položku (počítajú sa iba nezmazané zaplatenia):

- `paidCount` = počet zaplatení
- `paidCents` = súčet súm zaplatení (suma sa pri zaplatení zapíše a už sa nemení)
- `remainingCents` = `amountCents × max(0, frequency − paidCount)`
- `totalCents` = `paidCents + remainingCents`
- `fullyPaid` = `paidCount >= frequency`

Súhrn mesiaca je súčet cez nezmazané položky mesiaca. Vždy platí
`totalCents = paidCents + remainingCents`.

Hlavné číslo appky je **`remainingCents` mesiaca** („Ostáva zaplatiť“).

### 2.3 Rozpísaná položka (draft)

Suma sa mení naživo už pri písaní, pred uložením.

- Nová rozpísaná položka pridá do `remainingCents` aj `totalCents` hodnotu
  `amountCents × frequency`. Kým suma nie je platná, pridá 0.
- Rozpísaná úprava existujúcej položky nahradí jej zostatok hodnotou
  `draftAmount × max(0, draftFrequency − paidCount)`. Zaplatená časť sa nemení.
  Kým suma nie je platná, zostatok tejto položky je 0.
- Po zrušení sa súhrn vráti na uložený stav.

### 2.4 Zaplatenie

- Jedno ťuknutie na „Zaplatiť“ pridá jedno zaplatenie s dnešným dátumom a aktuálnou sumou položky.
- Tlačidlo je aktívne, kým `paidCount < frequency`. Potom je sivé a neaktívne.
  Pri týždennej platbe je to 4 alebo 5 ťuknutí, podľa toho, koľko má mesiac daných dní.
- „Vrátiť poslednú platbu“ zruší posledné zaplatenie položky. Dá sa opakovať až po nulu.
- Dátum zaplatenia sa dá dodatočne zmeniť.

### 2.5 Týždenná platba

- Položka môže mať deň v týždni (`weekday`, 1 = pondelok … 7 = nedeľa).
- Pri výbere dňa appka doplní frekvenciu = počet týchto dní v zobrazenom mesiaci (4 alebo 5).
- Frekvencia je aj potom obyčajné číslo a v danom mesiaci sa dá ručne prepísať.
- Pri založení nového mesiaca sa frekvencia položky s dňom v týždni **vypočíta znova**
  pre nový mesiac. Položka bez dňa si frekvenciu ponechá.

### 2.6 Nový mesiac

- Zoznam nového mesiaca vzniká sám: pri štarte appky a pri návrate do nej sa zavolá
  `ensureMonth` pre aktuálny mesiac podľa hodín zariadenia.
- Zdroj je najnovší existujúci mesiac pred novým. Skopírujú sa jeho nezmazané položky
  so `isTemplate = true`. Kópia má nové `id`, rovnaké `seriesId`, žiadne zaplatenia.
- Položky bez šablóny sa nekopírujú.
- Mesiac sa zakladá iba raz. Neskoršie zmeny v starom mesiaci už nový mesiac nemenia.
- Budúci mesiac, ktorý ešte nevznikol, je iba **náhľad**: počíta sa z aktuálnych šablón
  najnovšieho mesiaca, nedá sa upravovať a nič sa neukladá.

### 2.7 Nezaplatené zo starých mesiacov

- Nezaplatené položky ostávajú v starom mesiaci. Do nového sa neprenášajú.
- Pri zobrazení aktuálneho mesiaca appka ukáže upozornenie za každý starší mesiac,
  ktorý má `remainingCents > 0` a upozornenie preň nebolo skryté.
- Upozornenie zmizne samo, keď sa starý mesiac doplatí.

### 2.8 Kontrolné príklady (musia sedieť na cent)

**P1 — december 2026 (Foxov príklad):**

1. Iba Hypotéka 600 €, frekvencia 1 → ostáva `60000`.
2. Nová rozpísaná položka, suma 40 €, frekvencia 1 → ostáva `64000`.
3. Tá istá rozpísaná položka, frekvencia 4 → ostáva `76000`.
4. Uložená (Miška Teoložka). Jedno zaplatenie → ostáva `72000`, zaplatené `4000`, spolu `76000`.
5. K tomu ChatGPT 22 €, frekvencia 1, zaplatené → ostáva `72000`, zaplatené `6200`, spolu `78200`.
6. Miška: štvrté zaplatenie prejde, piate zlyhá s `ALREADY_PAID`. Po štyroch je `fullyPaid`.

**P2 — počet dní v mesiaci:**

- december 2026: utorok, streda a štvrtok sú 5×, ostatné dni 4×. Nedeľa = 4.
- január 2027: piatok, sobota a nedeľa sú 5×, ostatné dni 4×. Nedeľa = 5.
- február 2027: každý deň 4×.

**P3 — nový mesiac:** december má Hypotéku (600 €, 1×, šablóna), Mišku (40 €, nedeľa, 4×,
šablóna, 1 zaplatenie) a ChatGPT (22 €, 1×, bez šablóny, zaplatené). `ensureMonth('2027-01')`
vytvorí dve položky: Hypotéka 1× a Miška **5×**, bez zaplatení. Január: ostáva `80000`.
Náhľad januára pred jeho založením dáva to isté číslo.

**P4 — nezaplatené:** po P3 je `leftovers(state, '2027-01')` = `[{ month: '2026-12', remainingCents: 72000 }]`.

**P5 — zmena sumy uprostred mesiaca:** Miška 4 × 40 €, jedno zaplatenie, potom úprava sumy na 45 €.
Zaplatené `4000`, ostáva `13500`, spolu `17500`.

---

## 3. Dátový model

Súbor `src/core/types.ts`. Rovnaký model sa v etape B uloží do SQLite, preto má každý
záznam `id`, `updatedAt` a `deletedAt`.

```ts
export type Month = string;        // 'YYYY-MM'
export type IsoDate = string;      // 'YYYY-MM-DD'
export type IsoDateTime = string;  // výstup Date.toISOString()
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7; // 1 = pondelok … 7 = nedeľa

export interface Item {
  id: string;
  seriesId: string;          // spája tú istú platbu naprieč mesiacmi
  month: Month;
  name: string;              // orezaný, 1 až 60 znakov
  amountCents: number;       // celé číslo 1 až 999_999_999
  frequency: number;         // celé číslo 1 až 31
  weekday: Weekday | null;
  isTemplate: boolean;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  deletedAt: IsoDateTime | null;
}

export interface Payment {
  id: string;
  itemId: string;
  paidOn: IsoDate;
  amountCents: number;       // suma položky v čase zaplatenia
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  deletedAt: IsoDateTime | null;
}

export interface MonthRecord {
  month: Month;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  leftoverDismissed: boolean;
}

export interface AppState {
  schemaVersion: 1;
  rev: number;               // počítadlo uložení; jadro ho nemení
  items: Item[];             // v poradí vzniku
  payments: Payment[];       // v poradí vzniku
  months: MonthRecord[];
}

export interface Ctx {
  now: Date;
  newId: () => string;
}

export interface ItemInput {
  name: string;
  amountCents: number;
  frequency: number;
  weekday: Weekday | null;
  isTemplate: boolean;
}

export interface Draft {
  itemId: string | null;       // null = nová položka
  amountCents: number | null;  // null = suma zatiaľ nie je platná
  frequency: number;           // celé číslo >= 1 (obrazovka neplatný vstup nahradí 1)
}

export interface Summary {
  totalCents: number;
  paidCents: number;
  remainingCents: number;
}

export interface ItemSummary extends Summary {
  paidCount: number;
  fullyPaid: boolean;
}

export interface PreviewItem {
  seriesId: string;
  name: string;
  amountCents: number;
  frequency: number;
  weekday: Weekday | null;
}

export interface MonthNav {
  kind: 'real' | 'preview';
  prev: Month | null;
  next: Month | null;
}
```

Všetky polia `createdAt`, `updatedAt`, `deletedAt` sa plnia hodnotou `ctx.now.toISOString()`.
Mazanie je vždy mäkké (`deletedAt`). Zmazané záznamy sa vo výpočtoch a výpisoch ignorujú.

---

## 4. Krok A2 — jadro

Všetko v `src/core/`. Verejné rozhranie sa exportuje z `src/core/index.ts` (aj typy).
Funkcie sú čisté: vstupný stav nikdy nemenia, vracajú nový. Ak sa nič nemení, smú vrátiť
ten istý objekt.

### 4.1 Chyby — `errors.ts`

```ts
export type DomainErrorCode =
  | 'INVALID_NAME' | 'INVALID_AMOUNT' | 'INVALID_FREQUENCY' | 'INVALID_WEEKDAY'
  | 'INVALID_MONTH' | 'INVALID_DATE'
  | 'FREQUENCY_BELOW_PAID' | 'ALREADY_PAID' | 'NOTHING_TO_UNDO'
  | 'ITEM_NOT_FOUND' | 'PAYMENT_NOT_FOUND' | 'MONTH_NOT_FOUND';

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  constructor(code: DomainErrorCode, message?: string);
}
```

### 4.2 Peniaze — `money.ts`

```ts
export const MAX_AMOUNT_CENTS = 999_999_999;
export function parseAmount(text: string): number | null;
export function formatEur(cents: number): string;
export function formatAmountInput(cents: number): string;
```

`parseAmount`: odstráni všetky biele znaky (aj U+00A0 a U+202F). Potom musí text sedieť na
`^\d{1,7}([.,]\d{0,2})?$`. Vráti centy ako celé číslo, bez počítania s desatinnými číslami.
Inak vráti `null`.

| vstup | výsledok |
|---|---|
| `"40"` | `4000` |
| `"40,5"` | `4050` |
| `"40.50"` | `4050` |
| `"21,99"` | `2199` |
| `"40,"` | `4000` |
| `"1 234,56"` | `123456` |
| `"0"` | `0` |
| `"0,07"` | `7` |
| `""`, `"abc"`, `"-5"`, `"12,345"`, `",5"`, `"1e3"`, `"12345678"` | `null` |

`formatEur`: celé eurá bez desatín, inak dve desatinné miesta s čiarkou. Tisíce oddeľuje
nezlomiteľná medzera U+00A0. Na konci je U+00A0 a `€`. Záporné číslo má vpredu `-`.

| centy | výsledok (`·` tu značí U+00A0) |
|---|---|
| `60000` | `600·€` |
| `2199` | `21,99·€` |
| `123456` | `1·234,56·€` |
| `0` | `0·€` |
| `5` | `0,05·€` |
| `100000000` | `1·000·000·€` |
| `4050` | `40,50·€` |

`formatAmountInput`: text do poľa formulára, bez meny a bez oddeľovača tisícov:
`4000` → `"40"`, `2199` → `"21,99"`, `4050` → `"40,50"`, `123456` → `"1234,56"`.

### 4.3 Dátumy — `dates.ts`

```ts
export function isValidMonth(value: string): boolean;     // 'YYYY-MM', mesiac 01 až 12
export function isValidIsoDate(value: string): boolean;   // skutočný dátum, '2026-02-30' je neplatný
export function monthOf(date: Date): Month;               // podľa lokálneho času
export function isoDateOf(date: Date): IsoDate;           // podľa lokálneho času
export function addMonths(month: Month, delta: number): Month;
export function daysInMonth(month: Month): number;
export function countWeekdayInMonth(month: Month, weekday: Weekday): number;
export function monthLabel(month: Month): string;         // 'December 2026'
export function formatDay(date: IsoDate): string;         // '3. 12.'
export function formatDate(date: IsoDate): string;        // '3. 12. 2026'
export function weekdayShort(weekday: Weekday): string;   // 'Po','Ut','St','Št','Pi','So','Ne'
export function weekdayEvery(weekday: Weekday): string;
export function weekdayCount(weekday: Weekday, count: number): string;
```

- Neplatný mesiac alebo dátum na vstupe → `DomainError('INVALID_MONTH')` / `('INVALID_DATE')`.
  Neplatný deň v týždni → `DomainError('INVALID_WEEKDAY')`.
- `weekdayCount` pre počet 0 použije tvar zo stĺpca „pre 5 a viac“ (`0 nedieľ`).
- `addMonths('2026-12', 1)` = `'2027-01'`, `addMonths('2027-01', -1)` = `'2026-12'`,
  `addMonths('2026-12', 12)` = `'2027-12'`.
- Mesiace sa porovnávajú ako reťazce.
- Názvy mesiacov: Január, Február, Marec, Apríl, Máj, Jún, Júl, August, September, Október,
  November, December.
- Medzery vo `formatDay` a `formatDate` sú obyčajné medzery.
- `weekdayEvery`: `každý pondelok`, `každý utorok`, `každú stredu`, `každý štvrtok`,
  `každý piatok`, `každú sobotu`, `každú nedeľu`.
- `weekdayCount(weekday, count)` vráti počet so správnym tvarom slova:

| deň | pre 1 | pre 2 až 4 | pre 5 a viac |
|---|---|---|---|
| 1 | `1 pondelok` | `4 pondelky` | `5 pondelkov` |
| 2 | `1 utorok` | `4 utorky` | `5 utorkov` |
| 3 | `1 streda` | `4 stredy` | `5 stried` |
| 4 | `1 štvrtok` | `4 štvrtky` | `5 štvrtkov` |
| 5 | `1 piatok` | `4 piatky` | `5 piatkov` |
| 6 | `1 sobota` | `4 soboty` | `5 sobôt` |
| 7 | `1 nedeľa` | `4 nedele` | `5 nedieľ` |

### 4.4 Výpočty — `calc.ts`

```ts
export function emptyState(): AppState;  // { schemaVersion: 1, rev: 0, items: [], payments: [], months: [] }
export function findItem(state: AppState, itemId: string): Item | null;        // zmazanú nevráti
export function itemsOfMonth(state: AppState, month: Month): Item[];           // nezmazané, v poradí vzniku
export function paymentsOfItem(state: AppState, itemId: string): Payment[];    // nezmazané, v poradí vzniku
export function itemSummary(state: AppState, item: Item): ItemSummary;
export function monthSummary(state: AppState, month: Month, draft?: Draft): Summary;
export function sortedItems(state: AppState, month: Month): Item[];
```

- `monthSummary` s draftom sa riadi časťou 2.3. Draft s `itemId`, ktoré v mesiaci nie je,
  sa ignoruje.
- `sortedItems`: najprv položky, ktoré nie sú `fullyPaid`, potom tie, ktoré sú. V oboch
  skupinách ostáva poradie vzniku.

### 4.5 Akcie — `actions.ts`

```ts
export function addItem(state: AppState, month: Month, input: ItemInput, ctx: Ctx): AppState;
export function updateItem(state: AppState, itemId: string, input: ItemInput, ctx: Ctx): AppState;
export function deleteItem(state: AppState, itemId: string, ctx: Ctx): AppState;
export function restoreItem(state: AppState, itemId: string, ctx: Ctx): AppState;
export function setTemplate(state: AppState, itemId: string, isTemplate: boolean, ctx: Ctx): AppState;
export function payItem(state: AppState, itemId: string, ctx: Ctx, paidOn?: IsoDate): AppState;
export function undoLastPayment(state: AppState, itemId: string, ctx: Ctx): AppState;
export function setPaymentDate(state: AppState, paymentId: string, paidOn: IsoDate, ctx: Ctx): AppState;
```

Kontrola vstupu (`ItemInput`), v tomto poradí:

1. `name` po orezaní prázdny alebo dlhší ako 60 znakov → `INVALID_NAME`. Ukladá sa orezaný.
2. `amountCents` nie je celé číslo, je menšie ako 1 alebo väčšie ako `MAX_AMOUNT_CENTS` → `INVALID_AMOUNT`.
3. `frequency` nie je celé číslo, je menšie ako 1 alebo väčšie ako 31 → `INVALID_FREQUENCY`.
4. `weekday` nie je `null` ani celé číslo 1 až 7 → `INVALID_WEEKDAY`.

Spoločné pravidlá akcií (aj pre `dismissLeftover`):

- Poradie kontrol: najprv existencia cieľa (`MONTH_NOT_FOUND`, `ITEM_NOT_FOUND`,
  `PAYMENT_NOT_FOUND`), potom platnosť vstupu, nakoniec pravidlá stavu
  (`FREQUENCY_BELOW_PAID`, `ALREADY_PAID`, `NOTHING_TO_UNDO`).
- `setTemplate`, `payItem` a `undoLastPayment` pri neznámej alebo zmazanej položke
  vyhodia `ITEM_NOT_FOUND`.
- Každá zmena záznamu nastaví jeho `updatedAt` na `ctx.now` (aj mazanie, obnova,
  vrátenie platby a skrytie upozornenia). Etapa B podľa neho synchronizuje.
- Ak akcia nemá čo zmeniť (rovnaká hodnota), vráti ten istý objekt stavu.

Správanie:

- `addItem`: mesiac musí mať `MonthRecord`, inak `MONTH_NOT_FOUND`. Nová položka má
  `id = ctx.newId()` a `seriesId = ctx.newId()` (druhé volanie). Pridá sa na koniec `items`.
- `updateItem`: neznáma alebo zmazaná položka → `ITEM_NOT_FOUND`. Ak `frequency < paidCount`
  → `FREQUENCY_BELOW_PAID`. Mení `name`, `amountCents`, `frequency`, `weekday`, `isTemplate`
  a `updatedAt`. Zaplatenia sa nemenia.
- `deleteItem`: nastaví `deletedAt`. Zaplatenia položky ostávajú v stave. Neznáma alebo už
  zmazaná → `ITEM_NOT_FOUND`.
- `restoreItem`: zruší `deletedAt`. Neznáma položka → `ITEM_NOT_FOUND`. Nezmazanú vráti bez zmeny.
- `setTemplate`: zmení `isTemplate` a `updatedAt`.
- `payItem`: `paidOn` je predvolene `isoDateOf(ctx.now)`. Neplatný dátum → `INVALID_DATE`.
  Ak je položka `fullyPaid` → `ALREADY_PAID`. Zaplatenie má `amountCents` = aktuálna suma položky
  a pridá sa na koniec `payments`.
- `undoLastPayment`: mäkko zmaže posledné nezmazané zaplatenie položky (posledné v poradí poľa).
  Ak žiadne nie je → `NOTHING_TO_UNDO`.
- `setPaymentDate`: neznáme alebo zmazané zaplatenie → `PAYMENT_NOT_FOUND`, neplatný dátum → `INVALID_DATE`.

### 4.6 Mesiace — `months.ts`

```ts
export function hasMonth(state: AppState, month: Month): boolean;
export function latestMonth(state: AppState): Month | null;
export function ensureMonth(state: AppState, month: Month, ctx: Ctx): AppState;
export function previewItems(state: AppState, month: Month): PreviewItem[];
export function previewSummary(state: AppState, month: Month): Summary;
export function monthNav(state: AppState, viewed: Month): MonthNav;
export function leftovers(state: AppState, current: Month): Array<{ month: Month; remainingCents: number }>;
export function dismissLeftover(state: AppState, month: Month, ctx: Ctx): AppState;
export function canToggleTemplate(state: AppState, itemId: string): boolean;
```

- `ensureMonth`: ak mesiac existuje, vráti **ten istý objekt stavu**. Inak pridá `MonthRecord`
  (`leftoverDismissed: false`) a skopíruje šablóny podľa časti 2.6. Zdroj je najnovší
  záznam s `month < cieľ`. Ak žiadny nie je, vznikne prázdny mesiac. Poradie kópií je
  rovnaké ako poradie zdrojových položiek.
- `previewItems`: to isté, čo by `ensureMonth` skopíroval, ale bez zápisu. Bez zdroja vráti `[]`.
- `previewSummary`: `totalCents = remainingCents = Σ amountCents × frequency`, `paidCents = 0`.
- `monthNav`:
  - bez záznamov: `{ kind: 'preview', prev: null, next: null }`;
  - `viewed` má záznam: `kind: 'real'`, `prev` = predchádzajúci existujúci záznam alebo `null`,
    `next` = nasledujúci existujúci záznam; ak je `viewed` najnovší, `next = addMonths(viewed, 1)`;
  - `viewed` nemá záznam a je neskôr ako najnovší: `kind: 'preview'`,
    `prev` = `addMonths(viewed, -1)`, ak je ten neskôr ako najnovší záznam, inak najnovší záznam;
    `next` = `addMonths(viewed, 1)`, ak je `viewed < addMonths(najnovší, 12)`, inak `null`;
  - `viewed` nemá záznam a je skôr ako najnovší → `DomainError('MONTH_NOT_FOUND')`.
- `leftovers`: záznamy s `month < current`, `leftoverDismissed === false` a
  `monthSummary(...).remainingCents > 0`, zoradené od najnovšieho.
- `dismissLeftover`: nastaví `leftoverDismissed = true`. Neznámy mesiac → `MONTH_NOT_FOUND`.
- `canToggleTemplate`: `true` iba pre nezmazanú položku z najnovšieho existujúceho mesiaca.

---

## 5. Krok A3 — úložisko

### 5.1 Kontrola stavu — `src/core/validate.ts`

```ts
export class ValidationError extends Error { readonly path: string; }
export function validateState(value: unknown): AppState;
```

Vráti hodnotu ako `AppState`, alebo vyhodí `ValidationError`. Kontroluje:

- `schemaVersion === 1`, `rev` je celé číslo ≥ 0, `items`, `payments`, `months` sú polia;
- každé pole každého záznamu má správny typ a rozsah (ako v častiach 3 a 4.5);
  názov musí byť orezaný (bez medzier na okrajoch); suma zaplatenia má rovnaký rozsah
  ako suma položky (1 až `MAX_AMOUNT_CENTS`);
- `month` a `paidOn` sú platné; časové značky sú reťazce, `deletedAt` reťazec alebo `null`;
- `id` položiek sú jedinečné, `id` zaplatení sú jedinečné, mesiace v `months` sú jedinečné;
- každé zaplatenie ukazuje na existujúcu položku (aj zmazanú);
- každá položka má pre svoj `month` záznam v `months`.

Nekontroluje, či počet zaplatení neprekračuje frekvenciu (výpočty to znesú).
Neznáme polia navyše odmietne. Exportuje sa aj z `src/core/index.ts`.

### 5.2 Export a import — `src/storage/serialize.ts`

```ts
export type ImportErrorCode = 'NOT_JSON' | 'NOT_BACKUP' | 'UNSUPPORTED_VERSION' | 'INVALID_DATA';
export class ImportError extends Error { readonly code: ImportErrorCode; }
export function exportJson(state: AppState, now: Date): string;
export function importJson(text: string): AppState;
export function backupFileName(now: Date): string;   // 'vydavky-2026-12-14.json' (lokálny dátum)
```

Formát zálohy (JSON odsadený 2 medzerami):

```json
{ "app": "financemanager", "schemaVersion": 1, "exportedAt": "<ISO čas>", "state": { } }
```

`importJson`: text nie je JSON → `NOT_JSON`; nie je to objekt s `app === 'financemanager'`
→ `NOT_BACKUP`; `schemaVersion` nie je 1 → `UNSUPPORTED_VERSION`; `state` neprejde
`validateState` → `INVALID_DATA`. Platí `importJson(exportJson(s, now))` je hĺbkovo rovné `s`.

### 5.3 Dvojité úložisko — `src/storage/persistence.ts`

Stav sa ukladá na **dve miesta naraz**: `localStorage` a IndexedDB. Dôvod: prehliadač ich
maže podľa rôznych pravidiel a jedna kópia vie opraviť druhú.

```ts
export interface KeyValueBackend {
  readonly name: string;
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}
export function createLocalStorageBackend(storage: Storage, key?: string): KeyValueBackend; // kľúč 'fm.state.v1'
export function createIndexedDbBackend(factory: IDBFactory, dbName?: string): KeyValueBackend; // db 'financemanager', store 'kv', kľúč 'state'

export type BackendStatus = 'ok' | 'missing' | 'corrupt' | 'error';
export interface LoadResult {
  state: AppState;            // vybraný stav, alebo emptyState()
  found: boolean;             // aspoň jedna kópia bola platná
  statuses: BackendStatus[];  // v poradí backendov
  corruptTexts: Array<{ backend: string; text: string }>;
  healed: boolean;            // niektorá kópia bola prepísaná vybraným stavom
}
export interface SaveResult { ok: boolean; failed: string[]; } // ok = aspoň jeden zápis prešiel

export interface Persistence {
  load(): Promise<LoadResult>;
  save(state: AppState): Promise<SaveResult>;
}
```

```ts
export function createPersistence(
  backends: KeyValueBackend[],
  options?: { timeoutMs?: number },   // predvolene 4000
): Persistence;
```

- Uložený text je `JSON.stringify(state)`.
- `load`: prečíta všetky backendy. Výnimka pri čítaní → `error`. `null` → `missing`.
  Text, ktorý nie je JSON alebo neprejde `validateState` → `corrupt` a text ide do `corruptTexts`.
  Vyberie sa platný stav s najvyšším `rev` (pri zhode prvý backend).
- Oprava: ak sa našiel platný stav, zapíše sa do každého backendu, ktorý nemá `ok` kópiu
  s rovnakým `rev`. Ak sa nenašiel žiadny, **nič sa neprepisuje** (poškodená kópia ostáva).
- `save`: zapíše do všetkých backendov. Chyba jedného nesmie zastaviť druhý. Nikdy nevyhodí výnimku.

Fronty a časový limit (dôvod: IndexedDB v Safari sa vie zaseknúť a mobil vie appku
zabiť hneď po ťuknutí):

- **Každý backend má vlastnú frontu.** Pomalý alebo zaseknutý backend nikdy nezdrží iný.
- **Zápis do voľného backendu sa spustí hneď, ešte počas volania `save`.** Keď `save` vráti
  prísľub, `backend.write(text)` už bol zavolaný na každom backende, ktorý práve nič nerobí.
  Synchrónny zápis do `localStorage` je teda hotový skôr, než `save` skončí.
- Ak backend práve pracuje, čaká naň iba **najnovší** text. Staršie čakajúce texty sa
  preskočia (do backendu sa nezapíšu). V rámci jedného backendu sa operácie neprekrývajú.
- Prísľub z `save` sa splní, keď je na každom backende zapísaný text tohto volania alebo
  novší text, ktorý ho nahradil, prípadne keď zápis zlyhal. `failed` obsahuje mená
  backendov, kde zlyhal zápis, ktorý toto volanie pokryl.
- Starší stav nikdy neprepíše novší: po dobehnutí všetkých `save` je v každom funkčnom
  backende text z posledného volania.
- **Časový limit:** každá operácia backendu (čítanie aj zápis) má limit `timeoutMs`.
  Po jeho uplynutí sa berie ako chyba (`error` pri `load`, meno vo `failed` pri `save`)
  a fronta toho backendu pokračuje ďalej. Appka sa tak spustí, aj keď jedno úložisko mlčí.
- `load` číta každý backend cez jeho frontu, teda až po zápisoch, ktoré tam už čakajú.
- Oprava pri `load` nezapisuje do backendu, ktorého čítanie skončilo stavom `error`
  (najbližšie uloženie ho doplní). `load` tak trvá najviac jeden limit, nie dva.
- Oprava sa vynechá, ak počas `load` prišlo volanie `save` (novší stav pokryje všetko sám).
- Operácia, ktorej vypršal limit, sa nedá zrušiť a môže v pozadí ešte dobehnúť. Nevadí to:
  pri ďalšom `load` vyhrá kópia s vyšším `rev` a druhú opraví.

### 5.4 Nastavenia zariadenia — `src/storage/local.ts`

Veci, ktoré patria zariadeniu a nie dátam. Kľúč v `localStorage`: `fm.local.v1`.

```ts
export interface SavedDraft {
  mode: 'new' | 'edit';
  month: Month;
  itemId: string | null;
  name: string;
  amountText: string;
  frequencyText: string;
  weekday: Weekday | null;
  isTemplate: boolean;
}
export type Theme = 'light' | 'dark';   // pribudne v A7
export interface LocalSettings {
  lastExportAt: IsoDateTime | null;
  firstChangeAt: IsoDateTime | null;
  changesSinceExport: number;
  backupSnoozedUntil: IsoDate | null;
  installHintDismissed: boolean;
  draft: SavedDraft | null;
  theme: Theme | null;                  // pribudne v A7; null = používateľ si ešte nevybral
}
export function defaultLocalSettings(): LocalSettings;
export function loadLocal(storage: Storage): LocalSettings;                 // poškodené alebo chýbajúce → predvolené
export function saveLocal(storage: Storage, value: LocalSettings): boolean; // false pri chybe zápisu, bez výnimky
```

### 5.5 Ochrana pred mazaním — `src/storage/persist.ts`

```ts
export type PersistStatus = 'persisted' | 'denied' | 'unsupported';
export function requestPersistence(
  manager: Pick<StorageManager, 'persist' | 'persisted'> | null | undefined,
): Promise<PersistStatus>;
```

Bez manažéra alebo bez metódy `persist` → `unsupported`. Ak `persisted()` vráti `true` →
`persisted` (bez volania `persist`). Inak sa zavolá `persist()`: `true` → `persisted`,
`false` → `denied`. Výnimka → `unsupported`.

### 5.6 Store — `src/app/store.ts`

```ts
export interface Store {
  getState(): AppState;
  dispatch(transition: (state: AppState) => AppState): void;
  replaceState(next: AppState, options?: { persist?: boolean }): void; // predvolene persist = true
  subscribe(listener: (state: AppState) => void): () => void;
  onSaveResult(listener: (result: SaveResult) => void): () => void;
  whenIdle(): Promise<void>;  // splní sa, keď dobehli všetky rozbehnuté uloženia
}
export function createStore(initial: AppState, persistence: Persistence): Store;
```

- `dispatch`: zavolá `transition(aktuálny)`. Ak vráti ten istý objekt, nič sa nedeje.
  Inak sa uloží nový stav s `rev = aktuálny.rev + 1`, spustí sa `persistence.save` a
  synchrónne sa zavolajú odberatelia.
- Ak `transition` vyhodí výnimku, stav sa nemení a výnimka ide volajúcemu.
- `replaceState`: nastaví stav tak, ako prišiel (rev nemení), zavolá odberateľov a podľa
  voľby uloží.

Všetko z `src/storage/` sa exportuje aj z `src/storage/index.ts`.

---

## 6. Obrazovka — spoločné pravidlá (A4 až A6)

### 6.1 Vstup

`src/app/mount.ts`:

```ts
export interface AppDeps {
  now: () => Date;
  newId: () => string;
  persistence: Persistence;
  localStorage: Storage;
  toastMs?: number;        // predvolene 6000
  // pribudne v A6a:
  storageManager?: Pick<StorageManager, 'persist' | 'persisted'> | null;
  exportFile?: (file: { name: string; text: string }) => Promise<boolean>;
  appVersion?: string;
  // pribudne v A6b:
  platform?: Platform;     // predvolene { ios: false, standalone: false }
  updates?: UpdateSource;  // predvolene žiadny zdroj: appka sa o novú verziu nezaujíma
  // pribudne v A7:
  theme?: ThemeHost;       // predvolene žiadny: appka na stránke tému nenastavuje (13.3)
}
export interface Platform {
  ios: boolean;            // iPhone alebo iPad
  standalone: boolean;     // appka beží z plochy
}
export interface UpdateSource {
  onReady(listener: () => void): () => void;  // listener sa zavolá, keď čaká nová verzia; vráti odpojenie
  apply(): void;                               // prepne na novú verziu
  check(): void;                               // opýta sa servera na novú verziu
}
export interface AppHandle {
  destroy(): void;             // odpojí poslucháčov a vyprázdni root
  getState(): AppState;
  viewedMonth(): Month;
  refreshClock(): void;        // znova zistí aktuálny mesiac (volá sa aj pri návrate do appky)
  whenIdle(): Promise<void>;   // dobehli uloženia
}
export function mountApp(root: HTMLElement, deps: AppDeps): Promise<AppHandle>;
```

`mountApp` načíta stav cez `deps.persistence.load()`, zavolá `ensureMonth` pre aktuálny mesiac
a vykreslí obrazovku. `src/main.ts` iba poskladá skutočné závislosti
(`crypto.randomUUID`, `new Date()`, oba backendy, `window.localStorage`, `navigator.storage`)
a zavolá `mountApp(document.getElementById('app'))`.

`refreshClock`: zavolá `ensureMonth` pre nový aktuálny mesiac. Ak používateľ pozeral
doterajší aktuálny mesiac a ten sa zmenil, prepne ho na nový. Volá sa pri `visibilitychange`
(viditeľné) a pri `focus` okna.

### 6.2 Rozloženie

```
┌────────────────────────────────┐
│    ‹    December 2026    ›   ⋯ │  hlavička
│ (upozornenia)                  │
├────────────────────────────────┤
│ Hypotéka                 600 € │
│ šablóna             [Zaplatiť] │  zoznam, roluje sa iba on
├────────────────────────────────┤
│ Miška Teoložka        4 × 40 € │
│ ●○○○ ostáva 120 €   [Zaplatiť] │
├────────────────────────────────┤
│ (formulár, iba pri zadávaní)   │
├────────────────────────────────┤
│ Ostáva zaplatiť                │
│ 720 €                    ( + ) │  spodná lišta, vždy viditeľná
│ z 782 € · zaplatené 62 €       │
└────────────────────────────────┘
```

- Jeden stĺpec, na širokej obrazovke najviac 520 px a v strede.
- Appka vypĺňa viditeľnú výšku. Stránka sa neroluje, roluje sa iba zoznam.
- Spodná lišta je vždy viditeľná, aj pri otvorenej klávesnici (podrobnosti v A5).
- Dotykové ciele majú aspoň 44 × 44 px. Polia formulára majú písmo aspoň 16 px
  (inak iPhone pri zameraní priblíži stránku).
- Rešpektujú sa bezpečné okraje (`env(safe-area-inset-*)`).

### 6.3 Vzhľad

Pokojný, čitateľný nástroj. Žiadne ozdoby navyše.

- Systémové písmo. Sumy majú `font-variant-numeric: tabular-nums`.
- Hlavné číslo v lište je veľké (približne 34 až 40 px, tučné).
- Farby: dve témy, svetlá a tmavá. Každá nastavuje iba tri farby, všetko ostatné sa z nich
  počíta. Presné pravidlá sú v časti 13 (krok A7). Kontrast textu aspoň 4,5 : 1.
- Zaplatené riadky sú tlmené (nie prečiarknuté).
- Ikony sú vložené SVG (plus, disketa, šípky, tri bodky, krížik). Žiadne emoji.
- Prechody krátke (do 200 ms), pri `prefers-reduced-motion: reduce` žiadne.

### 6.4 Prístupnosť a testovateľnosť

- Každý ovládací prvok je `<button>` alebo skutočné pole formulára a má čitateľný názov
  (text alebo `aria-label`).
- Prvky uvedené v tomto dokumente majú presne daný `data-testid`.
- Skrytý prvok má atribút `hidden` (testy sa pýtajú na `hidden`).
- Prvky so sumou majú aj atribút `data-cents` s celým číslom.
- Naraz je otvorený najviac jeden panel (akcie položky, formulár alebo menu).
- Text od používateľa (názov položky) a text zo zálohy sa do stránky vkladá iba cez
  `textContent` alebo hodnotu poľa. Nikdy cez `innerHTML`.
- `src/main.ts` vytvorí backend IndexedDB iba vtedy, keď `indexedDB` v prehliadači existuje.
  Bez neho appka beží iba nad `localStorage`.

---

## 7. Krok A4 — zoznam

Súbory v `src/app/` (rozdelenie na moduly je na autorovi, vstup je `mount.ts`), štýly v
`src/app/style.css`.

### 7.1 Hlavička

| `data-testid` | Čo to je |
|---|---|
| `month-prev` | tlačidlo, `aria-label="Predchádzajúci mesiac"`; `disabled`, ak `monthNav.prev` je `null` |
| `month-label` | `monthLabel(viewed)`, napr. `December 2026` |
| `month-next` | tlačidlo, `aria-label="Nasledujúci mesiac"`; `disabled`, ak `monthNav.next` je `null` |

Po štarte je zobrazený aktuálny mesiac.

Hlavička sa celá zmestí na šírku 320 px: žiadne tlačidlo nie je orezané ani neprečnieva,
ani pri najdlhšom názve mesiaca (`September 2026`).

### 7.2 Upozornenia (pod hlavičkou)

| `data-testid` | Kedy a čo |
|---|---|
| `banner-preview` | iba v náhľade. Text: `Náhľad. Zoznam vznikne sám na začiatku mesiaca zo šablón.` |
| `banner-leftover` | iba pri zobrazení aktuálneho mesiaca, jeden prvok za každý záznam z `leftovers`. Má `data-month`. Text: `{monthLabel}: nezaplatené {formatEur}`, napr. `December 2026: nezaplatené 720 €` |
| `banner-leftover-open` | tlačidlo `Otvoriť` v upozornení; prepne na daný mesiac |
| `banner-leftover-dismiss` | tlačidlo s `aria-label="Skryť upozornenie"`; zavolá `dismissLeftover` |

### 7.3 Zoznam

Kontajner `item-list`. Položky v poradí `sortedItems`. Každá položka je prvok
`data-testid="item"` s atribútmi `data-item-id` a `data-fully-paid="true|false"`.

| `data-testid` | Obsah |
|---|---|
| `item-open` | tlačidlo cez telo riadku; otvorí akcie položky |
| `item-name` | názov |
| `item-amount` | frekvencia 1: `formatEur(amountCents)`; inak `{frequency} × {formatEur(amountCents)}` (znak `×`, okolo obyčajné medzery). Má `data-cents` = `amountCents` |
| `item-progress` | iba pri frekvencii > 1: bodky (plná za zaplatené, prázdna za nezaplatené), `aria-hidden="true"`, atribúty `data-paid-count` a `data-frequency` |
| `item-status` | pozri nižšie |
| `item-weekday` | iba ak má položka deň: `weekdayEvery(weekday)` |
| `item-template-mark` | iba ak `isTemplate`: malá značka s textom `šablóna` |
| `item-pay` | tlačidlo. Nie je `fullyPaid`: text `Zaplatiť`. Je `fullyPaid`: text `Zaplatené` a `disabled` |

Text `item-status`:

| Stav | Text |
|---|---|
| frekvencia 1, nezaplatené | prázdny, prvok je `hidden` |
| frekvencia 1, zaplatené | `zaplatené {formatDay(dátum zaplatenia)}`, napr. `zaplatené 3. 12.` |
| frekvencia > 1, nie všetko | `zaplatené {paidCount} z {frequency} · ostáva {formatEur(remainingCents)}` |
| frekvencia > 1, všetko | `zaplatené {frequency} z {frequency}` |

Prázdny stav (`empty-state`):

- skutočný mesiac bez položiek: `Zatiaľ tu nič nie je. Ťukni na + a pridaj prvú platbu.`
- náhľad bez šablón: `Žiadna položka nie je označená ako šablóna.`

V **náhľade** sa vykreslia `previewItems` rovnakým riadkom, ale bez `item-pay`, bez
`item-status` a `item-open` je `disabled`. Všetky majú značku šablóny.

### 7.4 Spodná lišta

Kontajner `summary-bar`.

| `data-testid` | Obsah |
|---|---|
| `summary-label` | skutočný mesiac: `Ostáva zaplatiť`; náhľad: `Očakávané výdavky` |
| `summary-remaining` | `formatEur(remainingCents)`, `data-cents`, `aria-live="polite"` |
| `summary-detail` | skutočný mesiac: `z {formatEur(totalCents)} · zaplatené {formatEur(paidCents)}`; v náhľade `hidden` |
| `action-button` | okrúhle hlavné tlačidlo, `data-mode="add"`, `aria-label="Pridať platbu"`, ikona plus. V náhľade `hidden`. V A4 po ťuknutí nerobí nič (formulár príde v A5) |

### 7.5 Zaplatenie

Ťuknutie na `item-pay` zavolá `payItem` s dnešným dátumom. Potom sa ukáže oznam (7.7):
text `Zaplatené: {názov} {formatEur(amountCents)}`, tlačidlo `Vrátiť` zavolá `undoLastPayment`
pre tú istú položku.

### 7.6 Akcie položky

Panel zdola, `data-testid="item-sheet"`, `role="dialog"`, `aria-modal="true"`. Otvorí ho `item-open`.

| `data-testid` | Obsah a správanie |
|---|---|
| `sheet-title` | názov položky |
| `sheet-subtitle` | rovnaký text ako `item-amount` |
| `sheet-payments` | zoznam zaplatení v poradí vzniku. Bez zaplatení text `Zatiaľ nič zaplatené.` |
| `sheet-payment` | jeden riadok zaplatenia, má `data-payment-id`; obsahuje poradie (`1.`), sumu a pole dátumu |
| `sheet-payment-date` | `<input type="date">` s hodnotou `paidOn`; udalosť `change` s platným dátumom zavolá `setPaymentDate` |
| `sheet-undo-payment` | tlačidlo `Vrátiť poslednú platbu`; `hidden`, ak nie je čo vrátiť; panel ostáva otvorený |
| `sheet-edit` | tlačidlo `Upraviť`; v A4 iba zavrie panel (formulár príde v A5) |
| `sheet-template` | tlačidlo; text `Zrušiť šablónu`, ak `isTemplate`, inak `Nastaviť ako šablónu`; `hidden`, ak `canToggleTemplate` je `false`; panel ostáva otvorený |
| `sheet-delete` | tlačidlo `Zmazať`; zavolá `deleteItem`, zavrie panel a ukáže oznam `Zmazané: {názov}` s `Vrátiť` (= `restoreItem`) |
| `sheet-close` | tlačidlo `Zavrieť` |
| `sheet-backdrop` | stmavené pozadie; ťuknutie zavrie panel |

Kláves Escape panel zavrie. Po otvorení je zameranie v paneli, po zavretí sa vráti na riadok.

### 7.7 Oznam (toast)

Jeden prvok `toast` (`role="status"`), nad spodnou lištou. Obsahuje `toast-text` a tlačidlo
`toast-undo` (text `Vrátiť`). Zmizne po `toastMs`. Nový oznam nahradí starý. Po ťuknutí na
`Vrátiť` sa akcia vráti a oznam zmizne.

Oznam nikdy neprekrýva formulár ani spodnú lištu. Pri zatvorenom formulári je tesne nad
lištou. Pri otvorenom formulári je tesne nad formulárom.

Pri otvorenom paneli (akcie položky, menu, potvrdenie obnovy) je oznam hore na obrazovke,
nad stmaveným pozadím. Panel ho neprekrýva a oznam nie je `inert`: na `Vrátiť` sa dá ťuknúť.
Formulár a lišta pod panelom ostávajú `inert`.

### 7.8 Chyby

Ak akcia vyhodí `DomainError`, appka nespadne: stav ostane, ukáže sa oznam bez tlačidla
`Vrátiť` s textom `Toto sa nepodarilo. Skús to znova.`

---

## 8. Krok A5 — pridanie a úprava

### 8.1 Formulár

Prvok `<form data-testid="editor">` medzi zoznamom a spodnou lištou. Zatvorený je `hidden`.
Otvorený má `data-mode="new"` alebo `data-mode="edit"`.

| `data-testid` | Pole |
|---|---|
| `editor-name` | text, popis `Názov`, `maxlength="60"`, `autocomplete="off"`, `autocapitalize="sentences"`, `enterkeyhint="next"` |
| `editor-amount` | text, popis `Suma (€)`, `inputmode="decimal"`, `autocomplete="off"`, `enterkeyhint="done"` |
| `editor-frequency` | text, popis `Počet v mesiaci`, `inputmode="numeric"` |
| `editor-frequency-minus`, `editor-frequency-plus` | tlačidlá, `aria-label="Menej"` / `"Viac"` |
| `editor-weekday-1` … `editor-weekday-7` | prepínacie tlačidlá s textom `weekdayShort`, `aria-pressed`; spoločný popis `Každý týždeň v` |
| `editor-weekday-hint` | iba pri vybranom dni: `{monthLabel(mesiac)} má {weekdayCount(deň, počet)}.`, napr. `December 2026 má 4 nedele.` |
| `editor-template` | `<input type="checkbox">`, popis `Šablóna (aj ďalší mesiac)` |
| `editor-error` | text chyby, inak `hidden` |
| `editor-cancel` | tlačidlo `Zrušiť` (v lište alebo pri formulári), viditeľné iba pri otvorenom formulári |

### 8.2 Otvorenie a zatvorenie

- `action-button` v režime `add` otvorí formulár pre novú položku: názov a suma prázdne,
  počet `1`, žiadny deň, šablóna nezaškrtnutá. Zameranie ide do názvu.
- Pri otvorenom formulári má `action-button` `data-mode="save"`, `aria-label="Uložiť"` a
  ikonu diskety. Po zavretí je späť `add`.
- `sheet-edit` zavrie panel akcií a otvorí formulár v režime `edit` s hodnotami položky
  (suma cez `formatAmountInput`).
- `editor-cancel` alebo Escape formulár zavrie bez uloženia.
- Pri otvorenom formulári sú hlavička a zoznam neaktívne (`inert`) a stlmené. Najprv treba
  formulár uložiť alebo zrušiť.
- Zameranie do názvu sa nastaví synchrónne v obsluhe ťuknutia (inak iPhone neotvorí klávesnicu).
- Pri zameraní poľa počtu sa jeho obsah označí, aby ho stačilo prepísať.
- Pole šablóny je viditeľné iba v najnovšom existujúcom mesiaci. Inde je `hidden`;
  nová položka má vtedy `isTemplate = false`, upravovaná si hodnotu ponechá.

### 8.3 Živá suma

Pri každej udalosti `input` vo formulári sa `summary-remaining` a `summary-detail`
prepočítajú cez `monthSummary(state, month, draft)`:

- `amountCents` = `parseAmount(text sumy)`, pričom `0` sa berie ako `null`;
- `frequency` = celé číslo 1 až 31 z poľa počtu, inak `1`;
- `itemId` = `null` pri novej, id položky pri úprave.

Písanie nesmie stratiť zameranie ani pozíciu kurzora: formulár sa pri prepočte neprekresľuje.

### 8.4 Počet a deň v týždni

- Tlačidlá mínus a plus menia počet o 1 v rozsahu 1 až 31. Pri úprave je spodná hranica
  `max(1, paidCount)`.
- Ťuknutie na deň ho vyberie (ostatné zruší) a nastaví počet na
  `countWeekdayInMonth(mesiac, deň)`; pri úprave najmenej `paidCount`.
- Ťuknutie na už vybraný deň ho zruší. Počet ostáva.
- Ručná zmena počtu výber dňa neruší.

### 8.5 Uloženie

Ťuknutie na `action-button` v režime `save`, alebo Enter v poli sumy či počtu.
Enter v názve iba presunie zameranie do sumy.

Kontrola v poradí; pri prvej chybe sa neukladá, text ide do `editor-error`, pole dostane
`aria-invalid="true"` a zameranie:

| Chyba | Text |
|---|---|
| prázdny názov | `Zadaj názov.` |
| suma neplatná alebo 0 | `Zadaj sumu väčšiu ako 0, napríklad 40 alebo 21,99.` |
| počet mimo 1 až 31 | `Počet musí byť 1 až 31.` |
| počet menší ako zaplatené | `Počet nemôže byť menší, ako je už zaplatené ({paidCount}).` |

Pri úspechu sa zavolá `addItem` alebo `updateItem`, formulár sa zavrie a rozpísaný stav sa zmaže.
Uložená položka sa v zozname posunie do viditeľnej časti (`scrollIntoView({ block: 'nearest' })`,
ak ho prehliadač má). Chybový stav poľa (`aria-invalid`) a text chyby zmiznú pri ďalšej zmene formulára.

### 8.6 Rozpísaný stav sa nestratí

Pri každej zmene formulára sa `SavedDraft` uloží do `LocalSettings.draft`. Pri uložení alebo
zrušení sa nastaví na `null`. Pri štarte appky: ak existuje uložený draft, jeho mesiac má
záznam a (pri úprave) položka existuje, appka prepne na ten mesiac a otvorí formulár
s uloženými hodnotami. Inak draft zahodí.

### 8.7 Klávesnica na mobile

Požiadavka: pri otvorenej klávesnici je nad ňou vidno formulár aj spodnú lištu so sumou
a tlačidlom uložiť.

- `src/app/viewport.ts`: appka sleduje `window.visualViewport` (udalosti `resize` a `scroll`)
  a nastavuje na koreňovom prvku CSS premenné `--vv-height` (výška v px) a `--vv-top`
  (`offsetTop` v px). Koreň appky je `position: fixed`, `top: var(--vv-top, 0px)`,
  `height: var(--vv-height, 100dvh)`. Bez `visualViewport` ostáva `100dvh`.
- Exportuj čistú funkciu
  `viewportVars(vv: { height: number; offsetTop: number } | null): { height: string; top: string }`
  (`null` → `{ height: '100dvh', top: '0px' }`; inak napr. `{ height: '412px', top: '0px' }`,
  hodnoty zaokrúhlené na celé px).
- Ak sa formulár do výšky nezmestí, roluje sa formulár. Lišta ostáva viditeľná.
- Pri otvorenom formulári sa upozornenia pod hlavičkou skryjú, aby bolo miesto.

### 8.8 Tlačidlo Späť

Otvorenie panelu (akcie položky, formulár, menu) pridá jeden záznam do histórie
(`history.pushState`). Udalosť `popstate` otvorený panel zavrie. Zavretie panelu z obrazovky
tento záznam z histórie odoberie (`history.back()`), aby sa záznamy nehromadili.

- Záznam panelu má stav `{ fmPanel: true }`.
- Prechod z panelu do panelu (Upraviť, neskôr menu → potvrdenie importu) záznam prevezme:
  nevolá sa `history.back()` ani nový `pushState`.
- `history.back()` je asynchrónne. Ak sa panel otvorí skôr, než dorazí `popstate` po
  predchádzajúcom zavretí, nový záznam sa pridá až po tomto `popstate` a práve otvorený
  panel sa ním nesmie zavrieť.
- Po znovunačítaní stránky môže byť aktuálny záznam histórie starý záznam panelu
  (`history.state.fmPanel`). Appka ho pri štarte zmení na obyčajný cez
  `history.replaceState(null, '')`. Formulár obnovený z draftu si potom pridá vlastný záznam
  ako pri bežnom otvorení.
- Appka volá `history.back()` iba na záznam, ktorý sama pridala v tomto spustení stránky.
  Pri štarte ho nevolá nikdy. Dôvod: `back()` na cudzí záznam môže odísť z appky alebo
  nepriniesť `popstate`, a čakanie naň by potom zablokovalo všetky ďalšie panely.

---

## 9. Krok A6a — menu, záloha, ochrana dát

### 9.0 Poradie upozornení

Pod hlavičkou sa naraz ukážu najviac **dve** upozornenia, podľa dôležitosti:
`banner-save-error`, `banner-quarantine`, `banner-update`, `banner-leftover` (najnovší mesiac
prvý), `banner-backup`, `banner-install`. `banner-preview` sa nepočíta a ukazuje sa vždy.
Ostatné čakajú, kým sa miesto uvoľní.

### 9.1 Menu

V hlavičke pribudne tlačidlo `menu-open` (`aria-label="Nastavenia"`, ikona troch bodiek).
Otvorí panel `menu-sheet` (rovnaké správanie ako panel akcií: `role="dialog"`, `menu-close`,
`menu-backdrop`, Escape, tlačidlo Späť).

| `data-testid` | Obsah |
|---|---|
| `menu-theme` | prepínač témy, pribudne v A7 (13.2); je prvý v paneli |
| `menu-export` | tlačidlo `Zálohovať do súboru` |
| `menu-import` | tlačidlo `Obnoviť zo zálohy`; otvorí výber súboru |
| `menu-import-file` | skrytý `<input type="file" accept="application/json,.json">` |
| `menu-import-error` | text chyby importu, inak `hidden` |
| `menu-last-backup` | `Posledná záloha: {formatDate}` alebo `Zatiaľ žiadna záloha.` |
| `menu-storage-status` | atribút `data-status` = `persisted` / `denied` / `unsupported` a text podľa 9.4 |
| `menu-quarantine-download` | tlačidlo `Stiahnuť poškodené dáta`; iba ak nejaké sú |
| `menu-version` | `Verzia {appVersion}` |

### 9.2 Záloha

- `menu-export`: zavolá `deps.exportFile({ name: backupFileName(now), text: exportJson(state, now) })`.
  Ak vráti `true`: `lastExportAt = now`, `changesSinceExport = 0`, oznam `Záloha je hotová.`
  Ak `false` (používateľ zrušil), nič sa nemení.
- Predvolená `exportFile` (v `main.ts`): ak ide `navigator.canShare({ files })`, použije
  `navigator.share`. Zrušenie používateľom (chyba s menom `AbortError`) = `false`. Pri inej
  chybe zdieľania súbor stiahne. Bez zdieľania stiahne súbor cez odkaz s `download` a vráti `true`.
  Logika je v `src/app/export-file.ts` ako funkcia s odovzdanými závislosťami, aby sa dala testovať:
  `createExportFile(deps: { canShare?: (data: { files: File[] }) => boolean; share?: (data: { files: File[] }) => Promise<void>; download: (file: File) => void })`.
- Každá zmena stavu cez `dispatch` zvýši `changesSinceExport` o 1 a pri prvej nastaví `firstChangeAt`.

### 9.3 Obnova zo zálohy

- Výber súboru → `importJson`. Chyba → `menu-import-error`:
  `NOT_JSON` a `NOT_BACKUP`: `Tento súbor nie je záloha z tejto appky.`
  `UNSUPPORTED_VERSION`: `Záloha je z novšej verzie appky.`
  `INVALID_DATA`: `Záloha je poškodená a nedá sa načítať.`
- Úspech → potvrdenie `import-confirm` (`role="dialog"`) s textom
  `Záloha: {n položiek}, {m mesiacov}. Teraz v appke: {k položiek}. Nahradiť súčasné dáta zálohou?`
  (počty sú nezmazané položky) a tlačidlami `import-confirm-yes` (`Nahradiť`) a
  `import-confirm-no` (`Zrušiť`).
- `Nahradiť`: starý stav sa odloží v pamäti, nový stav sa nastaví cez `replaceState`
  s `rev = max(starý.rev, nový.rev) + 1`, zavolá sa `ensureMonth` pre aktuálny mesiac,
  zobrazí sa aktuálny mesiac a oznam `Dáta sú obnovené zo zálohy.` s `Vrátiť` (vráti starý
  stav, tiež s vyšším `rev`).
- Počty sa skloňujú: `1 položka`, `2 položky` až `4 položky`, `0 položiek` a `5 položiek` a viac;
  `1 mesiac`, `2 mesiace` až `4 mesiace`, `0 mesiacov` a `5 mesiacov` a viac.
  Príklad: `Záloha: 3 položky, 1 mesiac. Teraz v appke: 5 položiek. Nahradiť súčasné dáta zálohou?`
- Po úspešnej obnove sa `banner-quarantine` skryje.

### 9.4 Ochrana úložiska

- Pri štarte sa zavolá `requestPersistence(deps.storageManager)`. Ak výsledok nie je
  `persisted`, skúsi sa to znova po prvej zmene stavu v danom spustení a po udalosti `appinstalled`.
- Texty v `menu-storage-status`:
  - `persisted`: `Úložisko je chránené. Prehliadač ho sám nezmaže.`
  - `denied`: `Úložisko nie je chránené. Pridaj si appku na plochu a rob si zálohy.`
  - `unsupported`: `Tento prehliadač ochranu úložiska nepodporuje. Rob si zálohy.`
- **Poškodené kópie:** ak `load()` vráti `corruptTexts`, uložia sa do `localStorage` pod kľúč
  `fm.quarantine.v1` (pole `{ savedAt, backend, text }`, najviac 3 najnovšie) hneď po `load()`,
  skôr, než appka spraví prvú zmenu stavu. Záznam s rovnakým `backend` aj `text`, aký už
  v karanténe je, sa nepridá druhý raz. Ukáže sa `banner-quarantine`:
  - ak sa našla dobrá kópia: `Jedna kópia dát bola poškodená. Appka použila druhú, dobrú.`
  - ak nie: `Uložené dáta sa nedali prečítať. Obnov ich zo zálohy v nastaveniach.`
  Upozornenie má tlačidlo `banner-quarantine-dismiss` (`aria-label="Skryť upozornenie"`).
  `menu-quarantine-download` odovzdá obsah karantény cez `deps.exportFile`
  (názov `vydavky-poskodene-{dátum}.json`).
- **Chyba uloženia:** ak `SaveResult.ok` je `false`, ukáže sa `banner-save-error`:
  `Zmenu sa nepodarilo uložiť. Urob zálohu do súboru.` Zmizne po ďalšom úspešnom uložení.
- **Pripomienka zálohy** (`banner-backup`), iba pri aktuálnom mesiaci a zatvorenom formulári.
  Nech `ref = lastExportAt ?? firstChangeAt`. Ukáže sa, ak `changesSinceExport > 0`, `ref`
  existuje, od `ref` prešlo aspoň 14 dní a dnešok nie je pred `backupSnoozedUntil`.
  Text: `Záloha je staršia ako 14 dní.` (ak `lastExportAt` je `null`: `Ešte nemáš žiadnu zálohu.`).
  Tlačidlá `banner-backup-export` (`Zálohovať`, rovnaké ako `menu-export`) a
  `banner-backup-later` (`Neskôr`, nastaví `backupSnoozedUntil` na dnešok + 7 dní).
- **Viac okien:** udalosť `storage` pre kľúč `fm.state.v1` znova načíta stav cez `load()`.
  Ak má načítaný stav vyšší `rev`, nahradí stav v pamäti (`replaceState` bez ukladania).
- Pri `visibilitychange` (skryté) a `pagehide` appka počká na dobehnutie uložení (`whenIdle`).

---

## 10. Krok A6b — PWA

### 10.1 Manifest a ikony

- `public/manifest.webmanifest`: `name` a `short_name` `Výdavky`, `lang` `sk`, `id` `./`,
  `start_url` `./`, `scope` `./`, `display` `standalone`, `background_color` a `theme_color`
  `#000000` (od A7, dôvod je v 13.5), ikony 192 a 512 (`purpose: "any"`) a 512 (`purpose: "maskable"`).
- `public/icons/`: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`,
  `apple-touch-icon.png` (180 × 180, bez priehľadnosti).
- Ikony generuje `scripts/make-icons.mjs` bez závislostí (vlastný zápis PNG cez `node:zlib`,
  kreslenie výpočtom, vyhladené hrany). Motív: zaoblený štvorec vo farbe značky (od A8 sýta
  zelená, časť 14) a biely znak eura. Pri maskovateľnej ikone je farba až po okraj a znak je v strednej bezpečnej
  zóne (80 % šírky). Vygenerované PNG sú v repozitári; build ich negeneruje.
- `index.html`: odkaz na manifest, `apple-touch-icon`, jedna značka `theme-color` (od A7, 13.5),
  `apple-mobile-web-app-capable`, `mobile-web-app-capable`, `apple-mobile-web-app-title`.

### 10.2 Service worker

- `scripts/build-sw.mjs` sa spúšťa po `vite build` (skript `build` v `package.json` upraví
  Fable, nie programátor). Prejde `dist/`, zostaví zoznam súborov a zapíše `dist/sw.js`.
  Do zoznamu nepatrí `sw.js` ani súbory `.map`.
- Čistá funkcia `renderServiceWorker(files: string[], buildId: string): string` je v
  `scripts/sw-template.mjs`, aby sa dala testovať. Typy sú v `scripts/sw-template.d.mts`.
  `buildId` je odtlačok obsahu súborov: rovnaký obsah dá rovnaký `buildId`.
  Cesty v zozname sú relatívne k `dist/` bez úvodnej lomky (`index.html`, `assets/x.js`).
- Vygenerovaný text nepoužíva `import` ani nič mimo globálnych `self`, `caches` a `fetch`.
- Správanie service workera:
  - `install`: otvorí cache `fm-cache-{buildId}` a uloží všetky súbory zo zoznamu aj `./`.
    Sťahuje ich s `cache: 'reload'`, aby nezobral starú kópiu z HTTP cache. Nevolá `skipWaiting()`.
  - `activate`: zmaže iba cache s predponou `fm-cache-` okrem aktuálnej; `clients.claim()`.
  - `fetch`: iba `GET` na rovnakom pôvode, inak sa do požiadavky nemieša. Navigácia →
    `index.html` z aktuálnej cache, inak sieť. Ostatné → aktuálna cache, inak sieť.
    Žiadne dopĺňanie cache za behu.
  - `message` s `{ type: 'SKIP_WAITING' }` → `skipWaiting()`.
  - Service worker **nikdy** nesiaha na IndexedDB ani `localStorage` a nemaže nič okrem
    vlastných starých cache.
- `src/app/pwa.ts`:
  - `registerServiceWorker(container: ServiceWorkerContainer, reload: () => void): UpdateSource`
    zaregistruje `./sw.js`. `onReady` ohlási čakajúcu verziu: ak už pri registrácii čaká
    (`registration.waiting`) alebo keď nový worker prejde do stavu `installed` a stránku už
    riadi starší worker (`container.controller`). Prvá inštalácia sa neohlasuje.
    `apply` pošle čakajúcemu workeru `{ type: 'SKIP_WAITING' }`. Po udalosti `controllerchange`,
    ktorá príde po `apply`, sa zavolá `reload`, najviac raz. `check` zavolá `registration.update()`
    a chybu siete potichu zahodí.
  - `detectPlatform(win: Window): Platform`: `ios` podľa `navigator.userAgent`
    (`iPhone`, `iPad`, `iPod`) alebo `navigator.platform === 'MacIntel'` s `maxTouchPoints > 1`;
    `standalone` podľa `matchMedia('(display-mode: standalone)')` alebo `navigator.standalone`.
- `src/main.ts` registruje service worker iba v produkčnom builde (`import.meta.env.PROD`) a
  keď prehliadač `navigator.serviceWorker` má; výsledok dá do `deps.updates`.
- `mountApp`: keď `deps.updates` ohlási čakajúcu verziu, ukáže sa `banner-update` s textom
  `Je pripravená nová verzia.` a tlačidlom `banner-update-reload` (`Obnoviť`), ktoré zavolá
  `updates.apply()`. Pri návrate do appky (`visibilitychange`, viditeľné) sa zavolá
  `updates.check()`. `banner-update` sa ukazuje pri každom mesiaci a pri otvorenom formulári
  je skrytý ako ostatné upozornenia.

### 10.3 Inštalácia na plochu

- Chrome a Android: appka zachytí udalosť `beforeinstallprompt` na `window`
  (`preventDefault()`, udalosť si odloží). Ukáže `banner-install` s textom
  `Pridaj si appku na plochu. Dáta budú lepšie chránené.` a tlačidlom `banner-install-go`
  (`Nainštalovať`), ktoré zavolá `prompt()` odloženej udalosti. Udalosť sa dá použiť iba raz:
  po ťuknutí sa odloží preč a upozornenie zmizne. Zmizne aj po udalosti `appinstalled`.
- iPhone a iPad (`platform.ios`), mimo režimu z plochy: `banner-install` s textom
  `Pridaj si appku na plochu: Zdieľať → Pridať na plochu. Sprav to ako prvé, dáta zadané v Safari sa do appky na ploche neprenesú.`
  Bez tlačidla `banner-install-go`.
- `banner-install-dismiss` (`aria-label="Skryť upozornenie"`) skryje upozornenie natrvalo
  (`installHintDismissed`).
- `banner-install` sa ukazuje iba pri aktuálnom mesiaci.
- Menu: `menu-install-hint` má rovnaký text ako upozornenie a ukazuje sa vždy, keď platí
  jeho podmienka, aj po `banner-install-dismiss`. Tlačidlo `menu-install` (`Nainštalovať na plochu`)
  je viditeľné, iba keď je odložená udalosť `beforeinstallprompt`.
- V režime z plochy (`platform.standalone`) sa neukazuje `banner-install`, `menu-install-hint`
  ani `menu-install`.

### 10.4 README

`README.md` napíše Fable po kroku A6b, nie programátor.

---

## 11. Ochrana dát — prehľad

Prehliadač môže úložisko zmazať. Zabrániť sa tomu nedá úplne, ale robíme všetko, čo ide:

| Opatrenie | Krok |
|---|---|
| Dve kópie stavu (`localStorage` + IndexedDB), vzájomná oprava | A3 |
| Poškodená kópia sa nikdy potichu neprepíše, ide do karantény | A3, A6a |
| Žiadosť o trvalé úložisko (`navigator.storage.persist`) a zobrazenie stavu | A3, A6a |
| Záloha do súboru jedným ťuknutím a pripomienka po 14 dňoch | A6a |
| Obnova zo zálohy s možnosťou vrátiť | A6a |
| Inštalácia na plochu (na iPhone sa tým vypína 7-dňové mazanie) a výzva k nej | A6b |
| Service worker maže iba vlastné cache | A6b |
| Kópia na serveri (SQLite) | etapa B |

---

## 12. Etapa B — náčrt (teraz neimplementovať)

PHP 8.2 + SQLite na Foxovom hostingu, prihlásenie jedným heslom, synchronizácia po záznamoch
(`id`, `updatedAt`, `deletedAt`). Appka ďalej funguje bez signálu nad lokálnou kópiou.
Možno Slim a ORM, rozhodne sa na začiatku etapy B.

---

## 13. Krok A7 — svetlá a tmavá téma

Fox chce prepínať medzi dvoma vzhľadmi a voľba sa má zapamätať.

- **Tmavá:** skutočná čierna a výrazná zelená (ako Xbox).
- **Svetlá:** skoro biela, úplne čierny text, modré tlačidlá (korporátny vzhľad).
  Na tmavomodrom tlačidle je text svetlý, všade inde čierny.

### 13.1 Farby — záväzné pravidlo

**Téma nastavuje iba tri farby: `--bg`, `--fg`, `--accent`. Nič iné.**
Každá ďalšia farba sa z nich počíta cez OKLCH (`color-mix(in oklch, …)` alebo
`oklch(from var(--…) …)`).

V `src/app/style.css` sú na začiatku presne tieto bloky. Hodnoty a vzorce sa nemenia.
Ak niektorý vzorec nevychádza, napíš to do výstupu ako otázku.

```css
/* Téma nastavuje iba tieto tri farby. Všetko ostatné sa z nich počíta nižšie. */
:root {
  --bg: #dfdfdf;
  --fg: #000000;
  --accent: #0043ce;
  color-scheme: light;
}

:root[data-theme='dark'] {
  --bg: #000000;
  --fg: #f2f2f2;
  --accent: #19cc19;
  color-scheme: dark;
}

/* Odvodené farby. Počítajú sa z troch farieb témy, preto platia pre obe témy. */
:root {
  --surface: oklch(from var(--bg) calc(0.2 + 0.85 * l) c h);
  --sunk: color-mix(in oklch, var(--fg) 9%, transparent);
  --line: color-mix(in oklch, var(--fg) 16%, transparent);
  --press: color-mix(in oklch, var(--fg) 8%, transparent);
  --muted: color-mix(in oklch, var(--fg) 66%, transparent);
  --on-accent: oklch(from var(--accent) clamp(0, (0.62 - l) * 1000, 1) 0 0);
  --paid: oklch(from var(--accent) l c 145);
  --danger: oklch(from var(--accent) l c 27);
  --scrim: color-mix(in oklch, var(--bg) 68%, transparent);
}
```

Hneď za blokom odvodených farieb je záchranná sieť pre starší prehliadač, ktorý
`oklch(from …)` nevie (napr. Safari pred verziou 18). Bez nej by panely ostali bez pozadia.
Používa iba tri farby témy, pravidlo teda neporušuje. Presne takto:

```css
/* Prehliadač bez oklch(from …): štyri odvodené farby nahradia priamo farby témy. */
@supports not ((color: oklch(from transparent calc(0.2 + 0.85 * l) c h)) and (color: oklch(from transparent clamp(0, (0.62 - l) * 1000, 1) 0 0))) {
  :root {
    --surface: var(--bg);
    --on-accent: var(--bg);
    --paid: var(--accent);
    --danger: var(--fg);
  }
}
```

Význam odvodených farieb:

| Premenná | Na čo je |
|---|---|
| `--surface` | zdvihnutá plocha: spodná lišta, formulár, panely. Vždy o kúsok svetlejšia ako `--bg` |
| `--sunk` | výplň neutrálnych ovládačov a upozornení (priesvitná, sadne na každú plochu) |
| `--line` | čiary a obrysy |
| `--press` | stlačený stav |
| `--muted` | vedľajší text |
| `--on-accent` | text a ikona na akcentovej ploche: biela na tmavom akcente, čierna na svetlom |
| `--paid` | zaplatené (zelená odvodená z akcentu) |
| `--danger` | mazanie a chyby (červená odvodená z akcentu) |
| `--scrim` | závoj za panelom: obsah stránky vybledne do farby pozadia |

Pravidlá pre zvyšok `style.css`:

1. Mimo dvoch blokov tém nie je v súbore **žiadna** farba zapísaná priamo: žiadne `#…`,
   `rgb(`, `rgba(`, `hsl(`, `hsla(`, ani mená farieb (`black`, `white`, `red`…).
   Povolené sú `var(--…)`, `color-mix(in oklch, …)`, `oklch(from var(--…) …)`,
   `transparent` a `currentColor`. V celom súbore je teda presne šesť zápisov `#…`.
2. Staré premenné zanikajú: `--text` (nahradí ju `--fg`), `--accent-ink` (nahradí ju `--accent`),
   `--accent-soft`, `--inverse`, `--on-inverse`, `--inverse-accent`, `--bar-shadow`.
   Blok `@media (prefers-color-scheme: dark)` s farbami zaniká.
3. Tiene s vlastnou farbou zanikajú. Spodná lišta, formulár (`.editor`) a panely (`.sheet`)
   majú namiesto tieňa hornú čiaru `1px solid var(--line)`. Oznam (toast) je bez tieňa
   a bez čiary, lebo má obrátené farby. Žiara pod hlavným tlačidlom smie ostať, lebo je
   z `var(--accent)`.
4. Použitie:
   - text stránky `--fg`, pozadie `--bg`;
   - **plné akcentové tlačidlá** (pozadie `--accent`, text `--on-accent`): hlavné tlačidlo
     v lište, `Zaplatiť` na riadku, vybraný deň v týždni, `Nahradiť` v potvrdení obnovy,
     vybraná téma v prepínači;
   - neaktívne `Zaplatené` ostáva priehľadné s obrysom `--line` a textom `--muted`;
   - textové akcie (akcie v upozorneniach), obrys fokusu a rámik poľa s fokusom: `--accent`;
   - chyby (`editor-error`, `menu-import-error`, rámik neplatného poľa) a `Zmazať`: `--danger`;
   - bodky a text zaplatenia: `--paid`;
   - oznam (toast): pozadie `--fg`, text `--bg`; `Vrátiť` má farbu `--bg`, je tučné
     a podčiarknuté.
5. Prvý riadok súboru (komentár o vzhľade) sa prepíše, aby sedel s novými farbami.

Kontrast (overí Fable v prehliadači, jsdom farby nepočíta): `--fg`, `--muted`, `--accent`,
`--paid` a `--danger` ako text na `--bg` aj na `--surface` aspoň 4,5 : 1; `--on-accent` na
`--accent` aspoň 4,5 : 1.

Plný vzhľad od tohto kroku: Chrome a Edge 119+, Safari 18+, Firefox 128+ (kvôli
`oklch(from …)`). V staršom prehliadači platí záchranná sieť vyššie: appka sa dá používať,
iba plochy sú rovnaké ako pozadie a zaplatené aj chyby nemajú vlastnú farbu.

### 13.2 Prepínač v menu

Prvý riadok v paneli `menu-sheet`: hneď pod nadpisom `Nastavenia`, ešte pred `menu-export`:

| `data-testid` | Obsah |
|---|---|
| `menu-theme` | skupina: `role="group"`, `aria-label="Téma"`; viditeľný nápis `Téma` a dve tlačidlá |
| `menu-theme-light` | tlačidlo `Svetlá`, `aria-pressed` = `true`, keď platí svetlá téma, inak `false` |
| `menu-theme-dark` | tlačidlo `Tmavá`, `aria-pressed` = `true`, keď platí tmavá téma, inak `false` |

- Vždy je stlačené práve jedno tlačidlo. Je to tá téma, ktorá práve platí (aj keď si ju
  používateľ ešte nevybral a platí podľa systému).
- Ťuknutie na nestlačené tlačidlo: téma sa zmení **hneď**, bez znovunačítania, a uloží sa do
  nastavení zariadenia (`theme`). Menu ostane otvorené. Oznam (toast) sa neukáže.
- Ťuknutie na stlačené tlačidlo: ak je `theme` v nastaveniach ešte `null`, voľba sa uloží
  (používateľ tým tému pripne a systém ju už nezmení). Ak je už uložená, nerobí nič
  (nič sa nezapisuje).
- Vzhľad: nápis `Téma` vľavo, dve tlačidlá vedľa seba vpravo, každé vysoké aspoň 44 px.
  Stlačené je plné akcentové, nestlačené má výplň `--sunk`. Na šírke 320 px sa nič neoreže.

`MenuModel` dostane `theme: Theme`, `MenuHandlers` dostane `setTheme(theme: Theme): void`.

### 13.3 Logika — `src/app/theme.ts`

```ts
import type { Theme } from '../storage/index';

export interface ThemeHost {
  systemDark(): boolean;                               // true, keď systém chce tmavý režim
  onSystemChange(listener: () => void): () => void;    // zavolá listener pri zmene; vráti odpojenie
  apply(theme: Theme): void;                           // nastaví tému na stránke
}

// Uložená voľba má prednosť. Bez nej rozhoduje systém.
export function resolveTheme(saved: Theme | null, systemDark: boolean): Theme;

// Hodnota --bg z vypočítaného štýlu <html>, orezaná o medzery. '' keď sa nedá zistiť.
export function readPageColor(doc: Document): string;

// 1. nastaví <html data-theme="…">,
// 2. až potom zavolá readColor(doc),
// 3. ak je výsledok neprázdny a značka <meta name="theme-color"> existuje, nastaví jej content.
// Nikdy nevyhodí výnimku (chýbajúca značka, chýbajúce okno).
export function applyTheme(doc: Document, theme: Theme, readColor?: (doc: Document) => string): void;

// systemDark: matchMedia('(prefers-color-scheme: dark)').matches; false, keď matchMedia chýba.
// onSystemChange: udalosť 'change' na tom istom dopyte.
// apply: applyTheme(win.document, theme).
export function createThemeHost(win: Window): ThemeHost;
```

`Theme` sa exportuje aj zo `src/storage/index.ts`.

Správanie v `mountApp`:

1. Téma sa nastaví ako **prvá vec**, ešte pred `persistence.load()`:
   `resolveTheme(loadLocal(...).theme, host.systemDark())` a `host.apply(...)`.
2. Kým je `theme` v nastaveniach `null`, appka sleduje systém: pri `onSystemChange` znova
   vypočíta tému, zavolá `apply` a prekreslí menu. Do nastavení nič nezapisuje.
3. Keď si používateľ tému vyberie (13.2), zapíše sa `theme` a zmeny systému sa odvtedy
   neprejavia.
4. `destroy()` odpojí poslucháča systému.
5. Bez `deps.theme` appka na stránke nič nenastavuje a berie `systemDark` ako `false`.
   Prepínač funguje aj tak: ukazuje platnú tému a voľbu ukladá.

Téma patrí zariadeniu. Nie je v zálohe a obnova zo zálohy ju nemení.

`src/main.ts` odovzdá `theme: createThemeHost(window)`.

### 13.4 Nastavenia zariadenia a štart bez bliknutia

`LocalSettings` má nové pole `theme: Theme | null` (5.4). `defaultLocalSettings().theme` je `null`.

**Staré uložené nastavenia sa nesmú stratiť.** Fox už appku používa a v `fm.local.v1` má
uložené nastavenia bez poľa `theme`. `loadLocal` preto:

- chýbajúce `theme` berie ako `null` a **ostatné polia ponechá**;
- `theme` s inou hodnotou ako `'light'`, `'dark'` alebo `null` berie ako `null` a ostatné
  polia ponechá;
- pre ostatné polia platia doterajšie pravidlá (neplatné → predvolené nastavenia).

`loadLocal` vždy vráti objekt, ktorý pole `theme` má.

Aby stránka pri štarte neblikla v zlej téme, je v `index.html` v `<head>` **pred** odkazom na
štýl tento skript (presne takto, je to jediný vložený skript):

```html
<script>
  // Téma sa nastaví ešte pred prvým vykreslením, aby stránka neblikla v zlej farbe.
  // Rovnaké pravidlo ako resolveTheme v src/app/theme.ts.
  (function () {
    var theme = null;
    try {
      var saved = JSON.parse(localStorage.getItem('fm.local.v1') || 'null');
      if (saved && (saved.theme === 'light' || saved.theme === 'dark')) theme = saved.theme;
    } catch (error) {
      // Nečitateľné nastavenia: rozhodne systém.
    }
    if (theme === null) {
      var dark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
      theme = dark ? 'dark' : 'light';
    }
    document.documentElement.dataset.theme = theme;
  })();
</script>
```

### 13.5 Značka `theme-color`, manifest, ikona

- `index.html` má **jednu** značku `<meta name="theme-color" content="#dfdfdf">` bez `media`.
  Správnu hodnotu podľa témy do nej zapíše `applyTheme` (prečíta `--bg`, farba sa tak
  nikde neopakuje).
- `<meta name="color-scheme" content="light dark">` ostáva.
- `public/manifest.webmanifest`: `background_color` aj `theme_color` sú `#000000`.
  Manifest je jeden pre obe témy a farbu z CSS čítať nevie. Čierna úvodná obrazovka
  v noci neoslní, svetlá by oslnila.
- Ikona appky sa v tomto kroku nemení (mení ju až krok A8, časť 14).

### 13.6 Čo sa v A7 nerobí

- Žiadna tretia voľba „podľa systému“ v prepínači. Systém rozhoduje iba dovtedy, kým si
  používateľ nevyberie.
- Žiadny prepínač v hlavičke.
- Žiadna synchronizácia témy medzi kartami.
- Žiadne zmeny rozloženia okrem tých, ktoré vyplývajú z 13.1 (tiene → čiary, plné tlačidlá).

---

## 14. Krok A8 — zelená ikona a favicon

Fox: znak eura ostáva taký, aký je. Podklad už nie je oranžový, ale sýta zelená z tmavej témy.
Tá zelená je farba značky. Ikona platí aj pre záložku prehliadača (favicon) a pre pridanie
na plochu.

1. `scripts/make-icons.mjs`: farba podkladu je `#19cc19`. Je to tá istá hodnota ako `--accent`
   tmavej témy v `src/app/style.css` (13.1). V skripte je ako konštanta s krátkym komentárom,
   odkiaľ je. Znak eura ostáva biely (`#ffffff`). Tvar znaku, zaoblenie ani bezpečná zóna
   sa nemenia.
2. Pribudne `public/icons/favicon-32.png`: 32 × 32, rovnaký motív ako `icon-192.png`
   (zaoblený štvorec, priehľadné rohy).
3. Všetkých päť PNG vygeneruje ten istý skript (`node scripts/make-icons.mjs`). Rozmery a typy
   doterajších štyroch sa nemenia: `icon-192.png` a `icon-512.png` so zaoblením a priehľadnosťou,
   `icon-maskable-512.png` a `apple-touch-icon.png` (180 × 180) s farbou až po okraj a bez
   priehľadnosti.
4. `index.html`, pred odkazom `apple-touch-icon`, presne tieto dva riadky:

   ```html
   <link rel="icon" type="image/png" sizes="32x32" href="./icons/favicon-32.png" />
   <link rel="icon" type="image/png" sizes="192x192" href="./icons/icon-192.png" />
   ```

5. `public/manifest.webmanifest` sa nemení. Service worker si `favicon-32.png` pridá do
   zoznamu sám, lebo berie všetky súbory z `dist/`.

Kontrola v testoch: farba podkladu každej ikony sa rovná hodnote `--accent` tmavej témy
v `style.css` (číta sa z PNG, nie zo skriptu), aby sa farba značky a ikona nerozišli.
