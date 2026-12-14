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
