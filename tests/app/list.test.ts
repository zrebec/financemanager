// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addItem, deleteItem, emptyState, ensureMonth, formatEur } from '../../src/core/index';
import type { AppState } from '../../src/core/index';
import { input, makeCtx, p3State } from '../core/helpers';
import { decemberWith, mountHarness, p1State } from './harness';
import type { Harness } from './harness';

let h: Harness | null = null;
afterEach(() => {
  h?.destroy();
  h = null;
  vi.useRealTimers();
  window.localStorage.clear();
});

async function mount(state: AppState | null, options: Parameters<typeof mountHarness>[1] = {}): Promise<Harness> {
  h = await mountHarness(state, options);
  return h;
}

const text = (el: HTMLElement) => el.textContent ?? '';
const JAN = new Date(2027, 0, 5, 9, 0);

describe('7.1 hlavička', () => {
  it('po štarte je zobrazený aktuálny mesiac', async () => {
    const a = await mount(p3State());
    expect(a.handle.viewedMonth()).toBe('2026-12');
    expect(text(a.q('month-label'))).toBe('December 2026');
  });

  it('aria-label tlačidiel mesiaca', async () => {
    const a = await mount(p3State());
    expect(a.q('month-prev').getAttribute('aria-label')).toBe('Predchádzajúci mesiac');
    expect(a.q('month-next').getAttribute('aria-label')).toBe('Nasledujúci mesiac');
  });

  it('prev je disabled, ak monthNav.prev je null; next je aktívne', async () => {
    const a = await mount(p3State());
    expect((a.q('month-prev') as HTMLButtonElement).disabled).toBe(true);
    expect((a.q('month-next') as HTMLButtonElement).disabled).toBe(false);
  });

  it('prázdne úložisko: vznikne aktuálny mesiac a zobrazí sa', async () => {
    const a = await mount(null);
    expect(a.handle.viewedMonth()).toBe('2026-12');
    expect(a.handle.getState().months.map((m) => m.month)).toEqual(['2026-12']);
  });

  it('next z najnovšieho mesiaca otvorí náhľad; prev z náhľadu späť na skutočný mesiac', async () => {
    const a = await mount(p3State());
    await a.click('month-next');
    expect(a.handle.viewedMonth()).toBe('2027-01');
    expect(text(a.q('month-label'))).toBe('Január 2027');
    expect((a.q('month-prev') as HTMLButtonElement).disabled).toBe(false);
    await a.click('month-prev');
    expect(a.handle.viewedMonth()).toBe('2026-12');
    expect(a.maybe('banner-preview')).toBeNull();
  });

  it('náhľad sa nikdy neukladá a nevytvorí mesiac', async () => {
    const a = await mount(p3State());
    const before = a.handle.getState();
    await a.click('month-next');
    await a.click('month-next');
    expect(a.handle.getState()).toBe(before);
  });

  it('hranica náhľadu: najneskôr o 12 mesiacov po najnovšom, tam je next disabled', async () => {
    const a = await mount(p3State());
    for (let i = 0; i < 11; i++) await a.click('month-next');
    expect(a.handle.viewedMonth()).toBe('2027-11');
    expect((a.q('month-next') as HTMLButtonElement).disabled).toBe(false);
    await a.click('month-next');
    expect(a.handle.viewedMonth()).toBe('2027-12');
    expect((a.q('month-next') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('7.3 zoznam: riadky', () => {
  it('item-list obsahuje položky v poradí sortedItems (zaplatené dole)', async () => {
    const a = await mount(p3State());
    expect(a.q('item-list')).toBeTruthy();
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka', 'ChatGPT']);
  });

  it('data-item-id a data-fully-paid na každom riadku', async () => {
    const a = await mount(p3State());
    const st = a.handle.getState();
    for (const row of a.qa('item')) {
      const item = st.items.find((i) => i.id === row.dataset.itemId);
      expect(item).toBeTruthy();
      expect(row.dataset.fullyPaid).toBe(item?.name === 'ChatGPT' ? 'true' : 'false');
    }
  });

  it('frekvencia 1: item-amount je formatEur, má data-cents, bez item-progress', async () => {
    const a = await mount(p3State());
    const row = a.row('Hypotéka');
    expect(text(a.q('item-amount', row))).toBe(formatEur(60000));
    expect(a.q('item-amount', row).dataset.cents).toBe('60000');
    expect(a.maybe('item-progress', row)).toBeNull();
  });

  it('frekvencia > 1: item-amount „4 × suma“ s obyčajnými medzerami', async () => {
    const a = await mount(p3State());
    const row = a.row('Miška Teoložka');
    expect(text(a.q('item-amount', row))).toBe(`4 × ${formatEur(4000)}`);
    expect(a.q('item-amount', row).dataset.cents).toBe('4000');
  });

  it('item-progress: aria-hidden, data-paid-count, data-frequency', async () => {
    const a = await mount(p3State());
    const progress = a.q('item-progress', a.row('Miška Teoložka'));
    expect(progress.getAttribute('aria-hidden')).toBe('true');
    expect(progress.dataset.paidCount).toBe('1');
    expect(progress.dataset.frequency).toBe('4');
  });

  it('item-progress sa po zaplatení aktualizuje', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    expect(a.q('item-progress', a.row('Miška Teoložka')).dataset.paidCount).toBe('2');
  });

  it('item-weekday iba pri položke s dňom', async () => {
    const a = await mount(p3State());
    expect(text(a.q('item-weekday', a.row('Miška Teoložka')))).toBe('každú nedeľu');
    expect(a.maybe('item-weekday', a.row('Hypotéka'))).toBeNull();
  });

  it('item-template-mark „šablóna“ iba pri šablóne', async () => {
    const a = await mount(p3State());
    expect(text(a.q('item-template-mark', a.row('Hypotéka')))).toBe('šablóna');
    expect(text(a.q('item-template-mark', a.row('Miška Teoložka')))).toBe('šablóna');
    expect(a.maybe('item-template-mark', a.row('ChatGPT'))).toBeNull();
  });

  it('item-name a item-open (tlačidlo)', async () => {
    const a = await mount(p3State());
    const row = a.row('Hypotéka');
    expect(a.q('item-open', row).tagName).toBe('BUTTON');
    expect(text(a.q('item-name', row))).toBe('Hypotéka');
  });

  it('veľká suma: 2 × 1 234,56 €', async () => {
    const s = decemberWith([{ name: 'Veľká', amountCents: 123456, frequency: 2 }]);
    const a = await mount(s);
    const el = a.q('item-amount', a.row('Veľká'));
    expect(text(el)).toBe(`2 × ${formatEur(123456)}`);
    expect(el.dataset.cents).toBe('123456');
  });

  it('zmazaná položka sa nezobrazí', async () => {
    const ctx = makeCtx();
    let s = p3State(ctx);
    s = deleteItem(s, must1(s, 'ChatGPT'), ctx);
    const a = await mount(s);
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka']);
  });
});

function must1(s: AppState, name: string): string {
  const it = s.items.find((i) => i.name === name);
  if (!it) throw new Error('chýba');
  return it.id;
}

describe('7.3 item-pay a item-status', () => {
  it('nezaplatené: Zaplatiť, aktívne', async () => {
    const a = await mount(p3State());
    const pay = a.q('item-pay', a.row('Hypotéka')) as HTMLButtonElement;
    expect(text(pay)).toBe('Zaplatiť');
    expect(pay.disabled).toBe(false);
  });

  it('fullyPaid: Zaplatené a disabled', async () => {
    const a = await mount(p3State());
    const pay = a.q('item-pay', a.row('ChatGPT')) as HTMLButtonElement;
    expect(text(pay)).toBe('Zaplatené');
    expect(pay.disabled).toBe(true);
  });

  it('status: frekvencia 1 nezaplatené → prázdny a hidden', async () => {
    const a = await mount(p3State());
    const st = a.q('item-status', a.row('Hypotéka'));
    expect(st.hidden).toBe(true);
    expect(text(st)).toBe('');
  });

  it('status: frekvencia 1 zaplatené → „zaplatené 14. 12.“', async () => {
    const a = await mount(p3State());
    const st = a.q('item-status', a.row('ChatGPT'));
    expect(st.hidden).toBe(false);
    expect(text(st)).toBe('zaplatené 14. 12.');
  });

  it('status: frekvencia > 1, nie všetko → zaplatené 1 z 4 · ostáva 120 €', async () => {
    const a = await mount(p3State());
    const st = a.q('item-status', a.row('Miška Teoložka'));
    expect(text(st)).toBe(`zaplatené 1 z 4 · ostáva ${formatEur(12000)}`);
  });

  it('status: frekvencia > 1, všetko → „zaplatené 4 z 4“', async () => {
    const a = await mount(p3State());
    for (let i = 0; i < 3; i++) await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    expect(text(a.q('item-status', a.row('Miška Teoložka')))).toBe('zaplatené 4 z 4');
  });

  it('status po prvom zaplatení Hypotéky: dátum dnešný', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-pay');
    expect(text(a.q('item-status', a.row('Hypotéka')))).toBe('zaplatené 14. 12.');
  });

  it('poradie: zaplatená položka ide dole, vrátenie ju vráti hore', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-pay');
    expect(a.rowNames()).toEqual(['Miška Teoložka', 'Hypotéka', 'ChatGPT']);
    await a.click('toast-undo');
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka', 'ChatGPT']);
  });
});

describe('7.4 spodná lišta', () => {
  it('skutočný mesiac: texty a sumy', async () => {
    const a = await mount(p3State());
    expect(text(a.q('summary-label'))).toBe('Ostáva zaplatiť');
    const rem = a.q('summary-remaining');
    expect(rem.dataset.cents).toBe('72000');
    expect(text(rem)).toBe(formatEur(72000));
    expect(rem.getAttribute('aria-live')).toBe('polite');
    const d = a.q('summary-detail');
    expect(d.hidden).toBe(false);
    expect(text(d)).toBe(`z ${formatEur(78200)} · zaplatené ${formatEur(6200)}`);
  });

  it('action-button: add, aria-label, viditeľný', async () => {
    const a = await mount(p3State());
    const b = a.q('action-button');
    expect(b.tagName).toBe('BUTTON');
    expect(b.dataset.mode).toBe('add');
    expect(b.getAttribute('aria-label')).toBe('Pridať platbu');
    expect(b.hidden).toBe(false);
  });

  it('action-button po ťuknutí otvorí formulár (8.2), stav sa nemení', async () => {
    const a = await mount(p3State());
    const before = a.handle.getState();
    await a.click('action-button');
    expect(a.handle.getState()).toBe(before);
    expect(a.q('action-button').dataset.mode).toBe('save');
    expect(a.q('editor').hidden).toBe(false);
  });

  it('prázdny mesiac: 0 € a detail z 0 € · zaplatené 0 €', async () => {
    const a = await mount(ensureMonth(emptyState(), '2026-12', makeCtx()));
    expect(a.q('summary-remaining').dataset.cents).toBe('0');
    expect(text(a.q('summary-detail'))).toBe(`z ${formatEur(0)} · zaplatené ${formatEur(0)}`);
  });
});

describe('7.3 prázdne stavy', () => {
  it('skutočný mesiac bez položiek', async () => {
    const a = await mount(ensureMonth(emptyState(), '2026-12', makeCtx()));
    expect(text(a.q('empty-state'))).toBe('Zatiaľ tu nič nie je. Ťukni na + a pridaj prvú platbu.');
    expect(a.qa('item')).toHaveLength(0);
  });

  it('mesiac s položkami nemá empty-state', async () => {
    const a = await mount(p3State());
    const e = a.maybe('empty-state');
    expect(e === null || e.hidden).toBe(true);
  });

  it('náhľad bez šablón', async () => {
    const s = decemberWith([{ name: 'ChatGPT', amountCents: 2200, isTemplate: false }]);
    const a = await mount(s);
    await a.click('month-next');
    expect(text(a.q('empty-state'))).toBe('Žiadna položka nie je označená ako šablóna.');
    expect(a.q('summary-remaining').dataset.cents).toBe('0');
  });
});

describe('7.3 / 7.4 náhľad januára 2027 (P3)', () => {
  async function preview(): Promise<Harness> {
    const a = await mount(p3State());
    await a.click('month-next');
    return a;
  }

  it('suma 80000, label Očakávané výdavky, detail hidden, action-button hidden', async () => {
    const a = await preview();
    expect(a.q('summary-remaining').dataset.cents).toBe('80000');
    expect(text(a.q('summary-label'))).toBe('Očakávané výdavky');
    expect(a.q('summary-detail').hidden).toBe(true);
    expect(a.q('action-button').hidden).toBe(true);
  });

  it('banner-preview s textom zo zadania', async () => {
    const a = await preview();
    expect(text(a.q('banner-preview'))).toBe('Náhľad. Zoznam vznikne sám na začiatku mesiaca zo šablón.');
  });

  it('riadky: Hypotéka a Miška 5×, všetky so značkou šablóny, bez item-pay a item-status', async () => {
    const a = await preview();
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka']);
    expect(text(a.q('item-amount', a.row('Miška Teoložka')))).toBe(`5 × ${formatEur(4000)}`);
    expect(text(a.q('item-weekday', a.row('Miška Teoložka')))).toBe('každú nedeľu');
    for (const row of a.qa('item')) {
      expect(a.maybe('item-pay', row)).toBeNull();
      const st = a.maybe('item-status', row);
      expect(st === null || st.hidden).toBe(true);
      expect(text(a.q('item-template-mark', row))).toBe('šablóna');
      expect((a.q('item-open', row) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('ťuknutie na item-open v náhľade neotvorí panel', async () => {
    const a = await preview();
    a.q('item-open', a.row('Hypotéka')).click();
    expect(a.q('item-sheet').hidden).toBe(true);
  });

  it('náhľad a skutočný január dávajú to isté číslo 80000', async () => {
    const a = await preview();
    a.setNow(JAN);
    a.handle.refreshClock();
    expect(a.q('summary-remaining').dataset.cents).toBe('80000');
  });
});

describe('7.5 zaplatenie a P1 cez obrazovku', () => {
  it('P1: ťuknutie na item-pay zmení 76000 na 72000, Vrátiť vráti späť', async () => {
    const a = await mount(p1State());
    expect(a.q('summary-remaining').dataset.cents).toBe('76000');
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    expect(a.q('summary-remaining').dataset.cents).toBe('72000');
    expect(text(a.q('summary-detail'))).toBe(`z ${formatEur(76000)} · zaplatené ${formatEur(4000)}`);
    await a.click('toast-undo');
    expect(a.q('summary-remaining').dataset.cents).toBe('76000');
    expect(a.q('toast').hidden).toBe(true);
  });

  it('zaplatenie má dnešný dátum a aktuálnu sumu', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    const pay = a.handle.getState().payments;
    expect(pay).toHaveLength(1);
    expect(pay[0]?.paidOn).toBe('2026-12-14');
    expect(pay[0]?.amountCents).toBe(4000);
  });

  it('oznam: text, data-cents, viditeľný Vrátiť', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    expect(a.q('toast').hidden).toBe(false);
    expect(a.q('toast').getAttribute('role')).toBe('status');
    expect(text(a.q('toast-text'))).toBe(`Zaplatené: Miška Teoložka ${formatEur(4000)}`);
    expect(a.q('toast-text').dataset.cents).toBe('4000');
    expect(a.q('toast-undo').hidden).toBe(false);
    expect(text(a.q('toast-undo'))).toBe('Vrátiť');
  });

  it('pri frekvencii 4 je tlačidlo aktívne po 1.–3. ťuknutí, po 4. disabled s textom Zaplatené', async () => {
    const a = await mount(p1State());
    for (let i = 1; i <= 3; i++) {
      await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
      const b = a.q('item-pay', a.row('Miška Teoložka')) as HTMLButtonElement;
      expect(b.disabled).toBe(false);
      expect(text(b)).toBe('Zaplatiť');
    }
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    const b = a.q('item-pay', a.row('Miška Teoložka')) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(text(b)).toBe('Zaplatené');
    expect(a.row('Miška Teoložka').dataset.fullyPaid).toBe('true');
    expect(a.handle.getState().payments).toHaveLength(4);
    expect(a.q('summary-remaining').dataset.cents).toBe('60000');
  });

  it('nový oznam nahradí starý', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    await a.clickIn(a.row('Hypotéka'), 'item-pay');
    expect(text(a.q('toast-text'))).toBe(`Zaplatené: Hypotéka ${formatEur(60000)}`);
    expect(a.qa('toast')).toHaveLength(1);
  });

  it('Vrátiť v oznamení vráti platbu tej istej položky', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    await a.clickIn(a.row('Hypotéka'), 'item-pay');
    await a.click('toast-undo');
    expect(a.handle.getState().payments.filter((p) => p.deletedAt === null)).toHaveLength(1);
    expect(text(a.q('item-pay', a.row('Hypotéka')))).toBe('Zaplatiť');
  });

  it('oznam zmizne po toastMs', async () => {
    vi.useFakeTimers();
    const a = await mount(p1State(), { toastMs: 50 });
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    expect(a.q('toast').hidden).toBe(false);
    vi.advanceTimersByTime(49);
    expect(a.q('toast').hidden).toBe(false);
    vi.advanceTimersByTime(1);
    expect(a.q('toast').hidden).toBe(true);
  });
});

describe('7.8 chyby', () => {
  it('DomainError: appka nespadne, stav ostane, oznam bez Vrátiť', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Hypotéka'), 'item-pay');
    // vrátime platbu cez panel, takže Vrátiť v oznamení už nemá čo vrátiť (NOTHING_TO_UNDO)
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    await a.click('sheet-undo-payment');
    await a.click('sheet-close');
    const before = a.handle.getState();
    await a.click('toast-undo');
    expect(a.handle.getState()).toBe(before);
    expect(a.q('toast').hidden).toBe(false);
    expect(text(a.q('toast-text'))).toBe('Toto sa nepodarilo. Skús to znova.');
    expect(a.q('toast-undo').hidden).toBe(true);
    expect(a.q('summary-remaining').dataset.cents).toBe('76000');
  });
});

describe('7.6 panel akcií položky', () => {
  it('zatvorený: item-sheet a sheet-backdrop hidden', async () => {
    const a = await mount(p3State());
    expect(a.q('item-sheet').hidden).toBe(true);
    expect(a.q('sheet-backdrop').hidden).toBe(true);
  });

  it('otvorenie: dialóg, aria-modal, názov, podtitul, data-cents', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    const s = a.q('item-sheet');
    expect(s.hidden).toBe(false);
    expect(s.getAttribute('role')).toBe('dialog');
    expect(s.getAttribute('aria-modal')).toBe('true');
    expect(a.q('sheet-backdrop').hidden).toBe(false);
    expect(text(a.q('sheet-title'))).toBe('Miška Teoložka');
    expect(text(a.q('sheet-subtitle'))).toBe(text(a.q('item-amount', a.row('Miška Teoložka'))));
    expect(a.q('sheet-subtitle').dataset.cents).toBe('4000');
  });

  it('podtitul pri frekvencii 1 je suma', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    expect(text(a.q('sheet-subtitle'))).toBe(formatEur(60000));
  });

  it('po otvorení je zameranie v paneli', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    expect(a.q('item-sheet').contains(document.activeElement)).toBe(true);
  });

  it('zaplatenia: riadok s poradím, sumou, dátumom a data-payment-id', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    const rows = a.qa('sheet-payment');
    expect(rows).toHaveLength(1);
    const row = rows[0] as HTMLElement;
    const payment = a.handle.getState().payments.find((p) => p.itemId === a.idOf('Miška Teoložka'));
    expect(row.dataset.paymentId).toBe(payment?.id);
    expect(text(row)).toContain('1.');
    expect(text(row)).toContain(formatEur(4000));
    expect(row.dataset.cents).toBe('4000');
    const date = a.q('sheet-payment-date', row) as HTMLInputElement;
    expect(date.type).toBe('date');
    expect(date.value).toBe('2026-12-14');
  });

  it('bez zaplatení: text a skrytý sheet-undo-payment', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    expect(a.qa('sheet-payment')).toHaveLength(0);
    expect(text(a.q('sheet-payments'))).toContain('Zatiaľ nič zaplatené.');
    expect(a.q('sheet-undo-payment').hidden).toBe(true);
  });

  it('vrátenie poslednej platby, opakovane až po nulu, panel ostáva otvorený', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    expect(a.qa('sheet-payment')).toHaveLength(2);
    const undo = a.q('sheet-undo-payment');
    expect(undo.hidden).toBe(false);
    expect(text(undo)).toBe('Vrátiť poslednú platbu');
    await a.click('sheet-undo-payment');
    expect(a.qa('sheet-payment')).toHaveLength(1);
    expect(a.q('item-sheet').hidden).toBe(false);
    expect(a.q('summary-remaining').dataset.cents).toBe('72000');
    await a.click('sheet-undo-payment');
    expect(a.qa('sheet-payment')).toHaveLength(0);
    expect(a.q('sheet-undo-payment').hidden).toBe(true);
    expect(a.q('item-sheet').hidden).toBe(false);
    expect(a.q('summary-remaining').dataset.cents).toBe('76000');
    expect(text(a.q('sheet-payments'))).toContain('Zatiaľ nič zaplatené.');
  });

  it('zmena dátumu zaplatenia (change s platným dátumom)', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-pay');
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    const date = a.q('sheet-payment-date') as HTMLInputElement;
    date.value = '2026-12-03';
    date.dispatchEvent(new Event('change', { bubbles: true }));
    await a.handle.whenIdle();
    const p = a.handle.getState().payments.find((x) => x.itemId === a.idOf('Hypotéka'));
    expect(p?.paidOn).toBe('2026-12-03');
    await a.click('sheet-close');
    expect(text(a.q('item-status', a.row('Hypotéka')))).toBe('zaplatené 3. 12.');
  });

  it('neplatný dátum (prázdne pole) stav nezmení', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    const before = a.handle.getState();
    const date = a.q('sheet-payment-date') as HTMLInputElement;
    date.value = '';
    date.dispatchEvent(new Event('change', { bubbles: true }));
    await a.handle.whenIdle();
    expect(a.handle.getState()).toBe(before);
  });

  it('šablóna v najnovšom mesiaci: Zrušiť šablónu / Nastaviť ako šablónu, panel ostáva', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    const t = a.q('sheet-template');
    expect(t.hidden).toBe(false);
    expect(text(t)).toBe('Zrušiť šablónu');
    await a.click('sheet-template');
    expect(a.q('item-sheet').hidden).toBe(false);
    expect(text(a.q('sheet-template'))).toBe('Nastaviť ako šablónu');
    expect(a.handle.getState().items.find((i) => i.name === 'Hypotéka')?.isTemplate).toBe(false);
    await a.click('sheet-template');
    expect(text(a.q('sheet-template'))).toBe('Zrušiť šablónu');
    expect(a.handle.getState().items.find((i) => i.name === 'Hypotéka')?.isTemplate).toBe(true);
  });

  it('nešablóna ChatGPT: Nastaviť ako šablónu a po ťuknutí je šablóna', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('ChatGPT'), 'item-open');
    expect(text(a.q('sheet-template'))).toBe('Nastaviť ako šablónu');
    await a.click('sheet-template');
    expect(a.handle.getState().items.find((i) => i.name === 'ChatGPT')?.isTemplate).toBe(true);
    await a.click('sheet-close');
    expect(text(a.q('item-template-mark', a.row('ChatGPT')))).toBe('šablóna');
  });

  it('šablóna je hidden v starom (nie najnovšom) mesiaci', async () => {
    const a = await mount(p3State());
    a.setNow(JAN);
    a.handle.refreshClock();
    await a.click('banner-leftover-open');
    expect(a.handle.viewedMonth()).toBe('2026-12');
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    expect(a.q('sheet-template').hidden).toBe(true);
  });

  it('sheet-edit zavrie panel a otvorí formulár úpravy (8.2), stav sa nemení', async () => {
    const a = await mount(p3State());
    const before = a.handle.getState();
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    expect(text(a.q('sheet-edit'))).toBe('Upraviť');
    await a.click('sheet-edit');
    expect(a.q('item-sheet').hidden).toBe(true);
    expect(a.q('editor').dataset.mode).toBe('edit');
    expect(a.handle.getState()).toBe(before);
  });

  it('zmazanie: panel sa zavrie, položka zmizne, oznam, Vrátiť obnoví', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    expect(text(a.q('sheet-delete'))).toBe('Zmazať');
    await a.click('sheet-delete');
    expect(a.q('item-sheet').hidden).toBe(true);
    expect(a.rowNames()).toEqual(['Miška Teoložka', 'ChatGPT']);
    expect(a.handle.getState().items.find((i) => i.name === 'Hypotéka')?.deletedAt).not.toBeNull();
    expect(text(a.q('toast-text'))).toBe('Zmazané: Hypotéka');
    expect(a.q('toast-undo').hidden).toBe(false);
    expect(a.q('summary-remaining').dataset.cents).toBe('12000');
    await a.click('toast-undo');
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka', 'ChatGPT']);
    expect(a.q('summary-remaining').dataset.cents).toBe('72000');
    expect(a.handle.getState().items.find((i) => i.name === 'Hypotéka')?.deletedAt).toBeNull();
  });

  it('zavretie tlačidlom Zavrieť vráti zameranie na riadok', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    expect(text(a.q('sheet-close'))).toBe('Zavrieť');
    await a.click('sheet-close');
    expect(a.q('item-sheet').hidden).toBe(true);
    expect(a.q('sheet-backdrop').hidden).toBe(true);
    expect(document.activeElement).toBe(a.q('item-open', a.row('Miška Teoložka')));
  });

  it('Escape zavrie panel a vráti zameranie na riadok', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(a.q('item-sheet').hidden).toBe(true);
    expect(document.activeElement).toBe(a.q('item-open', a.row('Hypotéka')));
  });

  it('Escape bez otvoreného panelu nič nerobí', async () => {
    const a = await mount(p3State());
    const before = a.handle.getState();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(a.handle.getState()).toBe(before);
    expect(a.q('item-sheet').hidden).toBe(true);
  });

  it('ťuknutie na pozadie zavrie panel', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    await a.click('sheet-backdrop');
    expect(a.q('item-sheet').hidden).toBe(true);
    expect(a.q('sheet-backdrop').hidden).toBe(true);
  });

  it('naraz je otvorený najviac jeden panel; po zavretí sa dá otvoriť iný', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    await a.click('sheet-close');
    await a.clickIn(a.row('ChatGPT'), 'item-open');
    expect(a.qa('item-sheet')).toHaveLength(1);
    expect(text(a.q('sheet-title'))).toBe('ChatGPT');
  });
});

describe('6.1 refreshClock a upozornenia (P3, P4)', () => {
  async function january(): Promise<Harness> {
    const a = await mount(p3State());
    a.setNow(JAN);
    a.handle.refreshClock();
    await a.handle.whenIdle();
    return a;
  }

  it('vznikne január, zobrazí sa; Miška 5×, bez zaplatení, 80000', async () => {
    const a = await january();
    expect(a.handle.viewedMonth()).toBe('2027-01');
    expect(text(a.q('month-label'))).toBe('Január 2027');
    expect(a.handle.getState().months.map((m) => m.month)).toEqual(['2026-12', '2027-01']);
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka']);
    expect(text(a.q('item-amount', a.row('Miška Teoložka')))).toBe(`5 × ${formatEur(4000)}`);
    expect(a.q('item-progress', a.row('Miška Teoložka')).dataset.frequency).toBe('5');
    expect(a.q('item-progress', a.row('Miška Teoložka')).dataset.paidCount).toBe('0');
    expect(a.q('summary-remaining').dataset.cents).toBe('80000');
    expect(text(a.q('summary-label'))).toBe('Ostáva zaplatiť');
    expect(a.maybe('banner-preview')).toBeNull();
    expect(a.q('action-button').hidden).toBe(false);
    expect(a.q('summary-detail').hidden).toBe(false);
    expect(a.maybe('item-pay', a.row('Hypotéka'))).not.toBeNull();
  });

  it('január sa uloží (nové mountApp ho vidí)', async () => {
    const a = await january();
    await a.remount();
    expect(a.handle.getState().months.map((m) => m.month)).toEqual(['2026-12', '2027-01']);
    expect(a.handle.viewedMonth()).toBe('2027-01');
  });

  it('banner-leftover pre december: text, data-month, suma 72000', async () => {
    const a = await january();
    const bs = a.qa('banner-leftover');
    expect(bs).toHaveLength(1);
    const b = bs[0] as HTMLElement;
    expect(b.dataset.month).toBe('2026-12');
    expect(text(b)).toContain(`December 2026: nezaplatené ${formatEur(72000)}`);
    expect(b.dataset.cents).toBe('72000');
  });

  it('Otvoriť prepne na december a upozornenia sa už nezobrazujú', async () => {
    const a = await january();
    await a.click('banner-leftover-open');
    expect(a.handle.viewedMonth()).toBe('2026-12');
    expect(text(a.q('month-label'))).toBe('December 2026');
    expect(a.qa('banner-leftover')).toHaveLength(0);
  });

  it('tlačidlá upozornenia: Otvoriť a aria-label Skryť upozornenie', async () => {
    const a = await january();
    expect(text(a.q('banner-leftover-open'))).toBe('Otvoriť');
    expect(a.q('banner-leftover-dismiss').getAttribute('aria-label')).toBe('Skryť upozornenie');
  });

  it('skrytie odstráni upozornenie a uloží leftoverDismissed', async () => {
    const a = await january();
    await a.click('banner-leftover-dismiss');
    expect(a.qa('banner-leftover')).toHaveLength(0);
    expect(a.handle.getState().months.find((m) => m.month === '2026-12')?.leftoverDismissed).toBe(true);
    await a.remount();
    expect(a.qa('banner-leftover')).toHaveLength(0);
  });

  it('upozornenie zmizne samo, keď sa december doplatí', async () => {
    const a = await january();
    await a.click('banner-leftover-open');
    await a.clickIn(a.row('Hypotéka'), 'item-pay');
    for (let i = 0; i < 3; i++) await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    expect(a.q('summary-remaining').dataset.cents).toBe('0');
    await a.click('month-next');
    expect(a.handle.viewedMonth()).toBe('2027-01');
    expect(a.qa('banner-leftover')).toHaveLength(0);
  });

  it('upozornenie sa ukazuje iba pri aktuálnom mesiaci (nie pri skutočnom staršom)', async () => {
    const a = await january();
    await a.click('month-prev');
    expect(a.handle.viewedMonth()).toBe('2026-12');
    expect(a.qa('banner-leftover')).toHaveLength(0);
  });

  it('refreshClock: ak používateľ pozeral iný mesiac, nepreskočí ho', async () => {
    const a = await mount(p3State());
    await a.click('month-next');
    await a.click('month-next');
    expect(a.handle.viewedMonth()).toBe('2027-02');
    a.setNow(JAN);
    a.handle.refreshClock();
    expect(a.handle.viewedMonth()).toBe('2027-02');
  });

  it('refreshClock pri rovnakom mesiaci nič nemení', async () => {
    const a = await mount(p3State());
    const before = a.handle.getState();
    a.handle.refreshClock();
    expect(a.handle.getState()).toBe(before);
    expect(a.handle.viewedMonth()).toBe('2026-12');
  });

  it('focus okna zavolá refreshClock', async () => {
    const a = await mount(p3State());
    a.setNow(JAN);
    window.dispatchEvent(new Event('focus'));
    expect(a.handle.viewedMonth()).toBe('2027-01');
  });

  it('visibilitychange (viditeľné) zavolá refreshClock', async () => {
    const a = await mount(p3State());
    a.setNow(JAN);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(a.handle.viewedMonth()).toBe('2027-01');
  });

  it('po destroy poslucháči nereagujú a root je prázdny', async () => {
    const a = await mount(p3State());
    a.handle.destroy();
    expect(a.root.childNodes).toHaveLength(0);
    a.setNow(JAN);
    window.dispatchEvent(new Event('focus'));
    expect(a.handle.viewedMonth()).toBe('2026-12');
    await a.remount();
  });
});

describe('6.4 text od používateľa je text', () => {
  const evil = '<b>tučné</b><img src=x onerror="alert(1)">&amp;';

  it('názov s HTML značkami sa vykreslí ako text (zoznam, panel, oznam)', async () => {
    const ctx = makeCtx();
    let s = ensureMonth(emptyState(), '2026-12', ctx);
    s = addItem(s, '2026-12', input({ name: evil, amountCents: 1000 }), ctx);
    const a = await mount(s);
    const row = a.qa('item')[0] as HTMLElement;
    expect(text(a.q('item-name', row))).toBe(evil);
    expect(a.q('item-name', row).children).toHaveLength(0);
    await a.clickIn(row, 'item-open');
    expect(text(a.q('sheet-title'))).toBe(evil);
    expect(a.q('sheet-title').children).toHaveLength(0);
    await a.click('sheet-close');
    await a.clickIn(row, 'item-pay');
    expect(text(a.q('toast-text'))).toBe(`Zaplatené: ${evil} ${formatEur(1000)}`);
    expect(a.root.querySelector('img')).toBeNull();
    expect(a.root.querySelector('b')).toBeNull();
  });
});

describe('uloženie zmien', () => {
  it('zaplatenie sa uloží: nové mountApp nad tou istou persistenciou ho vidí', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    await a.remount();
    expect(a.q('summary-remaining').dataset.cents).toBe('72000');
    expect(text(a.q('item-status', a.row('Miška Teoložka')))).toBe(`zaplatené 1 z 4 · ostáva ${formatEur(12000)}`);
  });

  it('vrátenie, zmazanie, šablóna aj dátum sa uložia', async () => {
    const a = await mount(p3State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    await a.click('sheet-template');
    await a.click('sheet-delete');
    await a.remount();
    expect(a.rowNames()).toEqual(['Miška Teoložka', 'ChatGPT']);
    const st = a.handle.getState();
    expect(st.items.find((i) => i.name === 'Hypotéka')?.deletedAt).not.toBeNull();
    expect(st.items.find((i) => i.name === 'Hypotéka')?.isTemplate).toBe(false);
  });
});
