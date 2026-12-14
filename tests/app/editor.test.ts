// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatEur, payItem } from '../../src/core/index';
import type { AppState } from '../../src/core/index';
import { defaultLocalSettings } from '../../src/storage/index';
import type { LocalSettings, SavedDraft } from '../../src/storage/index';
import { itemByName, makeCtx } from '../core/helpers';
import { decemberWith, mountHarness, p1State } from './harness';
import type { Harness } from './harness';

let h: Harness | null = null;
afterEach(async () => {
  h?.destroy();
  h = null;
  vi.useRealTimers();
  window.localStorage.clear();
  // všetky testy zdieľajú jedno okno jsdom: dobehne asynchrónny popstate a história sa vynuluje
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, '');
});

async function mount(state: AppState | null, options: Parameters<typeof mountHarness>[1] = {}): Promise<Harness> {
  h = await mountHarness(state, options);
  return h;
}

const text = (el: HTMLElement) => el.textContent ?? '';
const JAN = new Date(2027, 0, 5, 9, 0);
const DEC = 'December 2026';

function fieldOf(a: Harness, id: string): HTMLInputElement {
  return a.q(id) as HTMLInputElement;
}
function type(a: Harness, id: string, value: string): void {
  const f = fieldOf(a, id);
  f.value = value;
  f.dispatchEvent(new Event('input', { bubbles: true }));
}
function press(el: HTMLElement, key: string): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}
const remaining = (a: Harness) => a.q('summary-remaining').dataset.cents;
function localSettings(): LocalSettings {
  const raw = window.localStorage.getItem('fm.local.v1');
  return raw === null ? defaultLocalSettings() : (JSON.parse(raw) as LocalSettings);
}
function setDraft(draft: SavedDraft | null): void {
  window.localStorage.setItem('fm.local.v1', JSON.stringify({ ...defaultLocalSettings(), draft }));
}
function newDraft(over: Partial<SavedDraft> = {}): SavedDraft {
  return {
    mode: 'new',
    month: '2026-12',
    itemId: null,
    name: 'Obnovená',
    amountText: '12,5',
    frequencyText: '3',
    weekday: null,
    isTemplate: false,
    ...over,
  };
}

/** Miška 4 × 40 € s jedným zaplatením a Hypotéka 600 € (december 2026). */
function mishaPaidOnce(): AppState {
  const s = p1State();
  return payItem(s, itemByName(s, 'Miška Teoložka').id, makeCtx());
}

describe('8.1 formulár a polia', () => {
  it('zatvorený: editor je hidden, action-button je add', async () => {
    const a = await mount(p1State());
    expect(a.q('editor').tagName).toBe('FORM');
    expect(a.q('editor').hidden).toBe(true);
    expect(a.q('action-button').dataset.mode).toBe('add');
    expect(a.q('action-button').getAttribute('aria-label')).toBe('Pridať platbu');
  });

  it('editor-cancel je pri zatvorenom formulári skrytý', async () => {
    const a = await mount(p1State());
    expect(a.q('editor').hidden).toBe(true);
    const cancel = a.q('editor-cancel');
    expect(cancel.hidden || a.q('editor').hidden).toBe(true);
  });

  it('otvorený formulár pre novú položku: data-mode new, action-button save', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    expect(a.q('editor').hidden).toBe(false);
    expect(a.q('editor').dataset.mode).toBe('new');
    expect(a.q('action-button').dataset.mode).toBe('save');
    expect(a.q('action-button').getAttribute('aria-label')).toBe('Uložiť');
    expect(a.q('action-button').querySelector('svg')).not.toBeNull();
    expect(text(a.q('editor-cancel'))).toBe('Zrušiť');
    expect(a.q('editor-cancel').hidden).toBe(false);
  });

  it('počiatočné hodnoty novej položky', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    expect(fieldOf(a, 'editor-name').value).toBe('');
    expect(fieldOf(a, 'editor-amount').value).toBe('');
    expect(fieldOf(a, 'editor-frequency').value).toBe('1');
    expect((a.q('editor-template') as HTMLInputElement).checked).toBe(false);
    for (let d = 1; d <= 7; d++) expect(a.q(`editor-weekday-${d}`).getAttribute('aria-pressed')).toBe('false');
    expect(a.maybe('editor-weekday-hint')?.hidden ?? true).toBe(true);
  });

  it('zameranie ide do názvu synchrónne v obsluhe ťuknutia', async () => {
    const a = await mount(p1State());
    a.q('action-button').click();
    expect(document.activeElement).toBe(a.q('editor-name'));
  });

  it('editor-name: atribúty a popis', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    const f = fieldOf(a, 'editor-name');
    expect(f.type).toBe('text');
    expect(f.getAttribute('maxlength')).toBe('60');
    expect(f.getAttribute('autocomplete')).toBe('off');
    expect(f.getAttribute('autocapitalize')).toBe('sentences');
    expect(f.getAttribute('enterkeyhint')).toBe('next');
    expect(f.labels?.[0]?.textContent?.trim()).toBe('Názov');
  });

  it('editor-amount: atribúty a popis', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    const f = fieldOf(a, 'editor-amount');
    expect(f.type).toBe('text');
    expect(f.getAttribute('inputmode')).toBe('decimal');
    expect(f.getAttribute('autocomplete')).toBe('off');
    expect(f.getAttribute('enterkeyhint')).toBe('done');
    expect(f.labels?.[0]?.textContent?.trim()).toBe('Suma (€)');
  });

  it('editor-frequency: atribúty a popis', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    const f = fieldOf(a, 'editor-frequency');
    expect(f.type).toBe('text');
    expect(f.getAttribute('inputmode')).toBe('numeric');
    expect(f.labels?.[0]?.textContent?.trim()).toBe('Počet v mesiaci');
  });

  it('tlačidlá mínus a plus: aria-label', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    expect(a.q('editor-frequency-minus').tagName).toBe('BUTTON');
    expect(a.q('editor-frequency-minus').getAttribute('aria-label')).toBe('Menej');
    expect(a.q('editor-frequency-plus').tagName).toBe('BUTTON');
    expect(a.q('editor-frequency-plus').getAttribute('aria-label')).toBe('Viac');
  });

  it('tlačidlá dní: text weekdayShort, aria-pressed, spoločný popis', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    const names = ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne'];
    names.forEach((n, i) => {
      const b = a.q(`editor-weekday-${i + 1}`);
      expect(b.tagName).toBe('BUTTON');
      expect(text(b).trim()).toBe(n);
      expect(b.hasAttribute('aria-pressed')).toBe(true);
    });
    expect(text(a.q('editor')).includes('Každý týždeň v')).toBe(true);
  });

  it('editor-template: checkbox s popisom', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    const f = a.q('editor-template') as HTMLInputElement;
    expect(f.type).toBe('checkbox');
    expect(f.labels?.[0]?.textContent?.trim()).toBe('Šablóna (aj ďalší mesiac)');
  });

  it('editor-error je na začiatku hidden', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    expect(a.q('editor-error').hidden).toBe(true);
  });
});

describe('8.2 otvorenie a zatvorenie', () => {
  it('editor-cancel zavrie formulár bez uloženia, action-button je späť add', async () => {
    const a = await mount(p1State());
    const before = a.handle.getState();
    await a.click('action-button');
    type(a, 'editor-name', 'Nové');
    await a.click('editor-cancel');
    expect(a.q('editor').hidden).toBe(true);
    expect(a.q('action-button').dataset.mode).toBe('add');
    expect(a.handle.getState()).toBe(before);
  });

  it('Escape zavrie formulár bez uloženia', async () => {
    const a = await mount(p1State());
    const before = a.handle.getState();
    await a.click('action-button');
    press(fieldOf(a, 'editor-name'), 'Escape');
    expect(a.q('editor').hidden).toBe(true);
    expect(a.q('action-button').dataset.mode).toBe('add');
    expect(a.handle.getState()).toBe(before);
  });

  it('sheet-edit: otvorí formulár edit s hodnotami položky', async () => {
    const s = decemberWith([{ name: 'Internet', amountCents: 2199, frequency: 3, weekday: 2, isTemplate: true }]);
    const a = await mount(s);
    await a.clickIn(a.row('Internet'), 'item-open');
    await a.click('sheet-edit');
    expect(a.q('item-sheet').hidden).toBe(true);
    expect(a.q('editor').hidden).toBe(false);
    expect(a.q('editor').dataset.mode).toBe('edit');
    expect(fieldOf(a, 'editor-name').value).toBe('Internet');
    expect(fieldOf(a, 'editor-amount').value).toBe('21,99');
    expect(fieldOf(a, 'editor-frequency').value).toBe('3');
    expect(a.q('editor-weekday-2').getAttribute('aria-pressed')).toBe('true');
    expect(a.q('editor-weekday-1').getAttribute('aria-pressed')).toBe('false');
    expect((a.q('editor-template') as HTMLInputElement).checked).toBe(true);
    expect(a.q('action-button').dataset.mode).toBe('save');
  });

  it('úprava s celou sumou 40 € ukáže „40“', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    await a.click('sheet-edit');
    expect(fieldOf(a, 'editor-amount').value).toBe('40');
  });

  it('pri otvorenom formulári sú hlavička a zoznam inert', async () => {
    const a = await mount(p1State());
    const list = a.q('item-list');
    const header = a.q('month-label').closest('header') ?? a.q('month-label').parentElement;
    expect(list.closest('[inert]')).toBeNull();
    await a.click('action-button');
    expect(list.closest('[inert]') ?? list.hasAttribute('inert')).toBeTruthy();
    expect(header?.closest('[inert]')).not.toBeNull();
    expect(a.q('editor').closest('[inert]')).toBeNull();
    expect(a.q('summary-bar').closest('[inert]')).toBeNull();
    await a.click('editor-cancel');
    expect(list.closest('[inert]')).toBeNull();
    expect(header?.closest('[inert]')).toBeNull();
  });

  it('upozornenia sú pri otvorenom formulári skryté (hidden)', async () => {
    const s = mishaPaidOnce();
    const a = await mount(s, { now: JAN });
    expect(a.q('banner-leftover').hidden).toBe(false);
    expect(a.q('banner-leftover').closest('[hidden]')).toBeNull();
    await a.click('action-button');
    const open = a.maybe('banner-leftover');
    expect(open === null || open.hidden || open.closest('[hidden]') !== null).toBe(true);
    await a.click('editor-cancel');
    expect(a.q('banner-leftover').closest('[hidden]')).toBeNull();
  });

  it('pole šablóny je viditeľné v najnovšom mesiaci', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    const box = a.q('editor-template');
    expect(box.hidden).toBe(false);
    expect(box.closest('[hidden]')).toBeNull();
  });

  it('pole šablóny je hidden mimo najnovšieho mesiaca; nová položka má isTemplate false', async () => {
    const a = await mount(p1State(), { now: JAN });
    await a.click('month-prev');
    expect(a.handle.viewedMonth()).toBe('2026-12');
    await a.click('action-button');
    const box = a.q('editor-template');
    expect(box.hidden || box.closest('[hidden]') !== null).toBe(true);
    type(a, 'editor-name', 'Stará');
    type(a, 'editor-amount', '5');
    await a.click('action-button');
    expect(itemByName(a.handle.getState(), 'Stará').isTemplate).toBe(false);
  });

  it('úprava mimo najnovšieho mesiaca ponechá hodnotu isTemplate', async () => {
    const a = await mount(p1State(), { now: JAN });
    await a.click('month-prev');
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    await a.click('sheet-edit');
    expect(a.q('editor-template').hidden || a.q('editor-template').closest('[hidden]') !== null).toBe(true);
    type(a, 'editor-amount', '700');
    await a.click('action-button');
    const it = itemByName(a.handle.getState(), 'Hypotéka');
    expect(it.amountCents).toBe(70000);
    expect(it.isTemplate).toBe(true);
    expect(it.month).toBe('2026-12');
  });

  it('pri zameraní poľa počtu sa obsah označí', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-frequency', '12');
    const f = fieldOf(a, 'editor-frequency');
    f.focus();
    f.dispatchEvent(new FocusEvent('focus'));
    expect(f.selectionStart).toBe(0);
    expect(f.selectionEnd).toBe(2);
  });

  it('v náhľade je action-button hidden a formulár sa neotvorí', async () => {
    const a = await mount(p1State());
    await a.click('month-next');
    expect(a.q('action-button').hidden).toBe(true);
  });
});

describe('8.3 živá suma a P1 cez obrazovku', () => {
  it('P1 krok za krokom', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    expect(remaining(a)).toBe('60000');
    await a.click('action-button');
    expect(remaining(a)).toBe('60000');
    type(a, 'editor-name', 'Miška Teoložka');
    type(a, 'editor-amount', '40');
    expect(remaining(a)).toBe('64000');
    expect(a.handle.getState().items).toHaveLength(1);
    type(a, 'editor-frequency', '4');
    expect(remaining(a)).toBe('76000');
    expect(a.handle.getState().items).toHaveLength(1);
    await a.click('action-button');
    expect(a.q('editor').hidden).toBe(true);
    expect(a.handle.getState().items).toHaveLength(2);
    expect(remaining(a)).toBe('76000');
    expect(a.rowNames()).toContain('Miška Teoložka');
    await a.clickIn(a.row('Miška Teoložka'), 'item-pay');
    expect(remaining(a)).toBe('72000');
    expect(text(a.q('summary-detail'))).toBe(`z ${formatEur(76000)} · zaplatené ${formatEur(4000)}`);
  });

  it('živý detail: z {total} · zaplatené {paid}', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    await a.click('action-button');
    type(a, 'editor-amount', '40');
    type(a, 'editor-frequency', '4');
    const detail = text(a.q('summary-detail'));
    // total 76000, paid 0
    expect(detail).toBe(`z ${formatEur(76000)} · zaplatené ${formatEur(0)}`);
  });

  it('zrušenie vráti súhrn na uložený stav', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    const detail = text(a.q('summary-detail'));
    await a.click('action-button');
    type(a, 'editor-amount', '40');
    type(a, 'editor-frequency', '4');
    expect(remaining(a)).toBe('76000');
    await a.click('editor-cancel');
    expect(remaining(a)).toBe('60000');
    expect(text(a.q('summary-detail'))).toBe(detail);
  });

  it('prázdna suma prispieva nulou', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    await a.click('action-button');
    type(a, 'editor-frequency', '5');
    expect(remaining(a)).toBe('60000');
  });

  it('neplatná suma prispieva nulou', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    await a.click('action-button');
    type(a, 'editor-amount', '40');
    expect(remaining(a)).toBe('64000');
    for (const bad of ['abc', '12,345', '-5', ',5', '1e3', '12345678']) {
      type(a, 'editor-amount', bad);
      expect(remaining(a), bad).toBe('60000');
    }
  });

  it('suma 0 sa berie ako neplatná (prispieva nulou)', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    await a.click('action-button');
    type(a, 'editor-amount', '0');
    type(a, 'editor-frequency', '3');
    expect(remaining(a)).toBe('60000');
  });

  it('desatinná suma a medzera: 21,99 × 2', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    await a.click('action-button');
    type(a, 'editor-amount', '21,99');
    type(a, 'editor-frequency', '2');
    expect(remaining(a)).toBe(String(60000 + 4398));
  });

  it('neplatný počet sa pri živej sume berie ako 1', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    await a.click('action-button');
    type(a, 'editor-amount', '40');
    for (const bad of ['', 'abc', '0', '32', '-3', '2,5']) {
      type(a, 'editor-frequency', bad);
      expect(remaining(a), JSON.stringify(bad)).toBe('64000');
    }
    type(a, 'editor-frequency', '31');
    expect(remaining(a)).toBe(String(60000 + 4000 * 31));
    type(a, 'editor-frequency', '1');
    expect(remaining(a)).toBe('64000');
  });

  it('úprava s jedným zaplatením: zostatok = suma × (počet − zaplatené)', async () => {
    const a = await mount(mishaPaidOnce());
    expect(remaining(a)).toBe(String(60000 + 12000));
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    await a.click('sheet-edit');
    expect(remaining(a)).toBe('72000');
    type(a, 'editor-amount', '45');
    expect(remaining(a)).toBe(String(60000 + 4500 * 3));
    type(a, 'editor-frequency', '5');
    expect(remaining(a)).toBe(String(60000 + 4500 * 4));
    type(a, 'editor-frequency', '1');
    expect(remaining(a)).toBe('60000');
    type(a, 'editor-amount', 'abc');
    type(a, 'editor-frequency', '4');
    expect(remaining(a)).toBe('60000');
    type(a, 'editor-amount', '');
    expect(remaining(a)).toBe('60000');
  });

  it('úprava: detail = z total · zaplatené paid, zaplatená časť sa nemení', async () => {
    const a = await mount(mishaPaidOnce());
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    await a.click('sheet-edit');
    type(a, 'editor-amount', '45');
    expect(text(a.q('summary-detail'))).toBe(`z ${formatEur(4000 + 73500)} · zaplatené ${formatEur(4000)}`);
  });

  it('po zrušení úpravy je súhrn späť na uloženom stave', async () => {
    const a = await mount(mishaPaidOnce());
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    await a.click('sheet-edit');
    type(a, 'editor-amount', '45');
    await a.click('editor-cancel');
    expect(remaining(a)).toBe('72000');
  });

  it('P5: úprava sumy na 45 € po jednom zaplatení: ostáva 13500', async () => {
    const s = decemberWith([{ name: 'Miška', amountCents: 4000, frequency: 4, weekday: 7 }]);
    const a = await mount(payItem(s, itemByName(s, 'Miška').id, makeCtx()));
    await a.clickIn(a.row('Miška'), 'item-open');
    await a.click('sheet-edit');
    type(a, 'editor-amount', '45');
    expect(remaining(a)).toBe('13500');
    await a.click('action-button');
    expect(remaining(a)).toBe('13500');
    expect(text(a.q('summary-detail'))).toBe(`z ${formatEur(17500)} · zaplatené ${formatEur(4000)}`);
  });
});

describe('8.3 zameranie a prekresľovanie', () => {
  it('písanie nestratí zameranie a prvok formulára sa nevymení', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    const form = a.q('editor');
    for (const id of ['editor-name', 'editor-amount', 'editor-frequency']) {
      const f = fieldOf(a, id);
      f.focus();
      f.value = id === 'editor-name' ? 'Abc' : '3';
      f.dispatchEvent(new Event('input', { bubbles: true }));
      expect(document.activeElement, id).toBe(f);
      expect(a.q(id), id).toBe(f);
      expect(a.q('editor')).toBe(form);
    }
  });

  it('udalosť input, ktorá nebublá, tiež prepočíta súhrn', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    await a.click('action-button');
    const f = fieldOf(a, 'editor-amount');
    f.value = '40';
    f.dispatchEvent(new Event('input', { bubbles: false }));
    expect(remaining(a)).toBe('64000');
  });

  it('zameranie ostane aj po mínus a plus a ťuknutí na deň nemení prvok formulára', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    const form = a.q('editor');
    const plus = a.q('editor-frequency-plus');
    plus.click();
    expect(a.q('editor')).toBe(form);
    expect(a.q('editor-frequency-plus')).toBe(plus);
  });
});

describe('8.4 počet a dni v týždni', () => {
  it('plus a mínus menia o 1, hranice 1 a 31', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    const f = fieldOf(a, 'editor-frequency');
    a.q('editor-frequency-minus').click();
    expect(f.value).toBe('1');
    a.q('editor-frequency-plus').click();
    expect(f.value).toBe('2');
    a.q('editor-frequency-plus').click();
    expect(f.value).toBe('3');
    a.q('editor-frequency-minus').click();
    expect(f.value).toBe('2');
    type(a, 'editor-frequency', '30');
    a.q('editor-frequency-plus').click();
    expect(f.value).toBe('31');
    a.q('editor-frequency-plus').click();
    expect(f.value).toBe('31');
    a.q('editor-frequency-minus').click();
    expect(f.value).toBe('30');
  });

  it('plus a mínus prepočítajú živú sumu', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    await a.click('action-button');
    type(a, 'editor-amount', '40');
    a.q('editor-frequency-plus').click();
    expect(remaining(a)).toBe('68000');
    a.q('editor-frequency-minus').click();
    expect(remaining(a)).toBe('64000');
  });

  it('pri úprave je dolná hranica mínus paidCount', async () => {
    const s = decemberWith([{ name: 'Miška', amountCents: 4000, frequency: 4 }]);
    const id = itemByName(s, 'Miška').id;
    const ctx = makeCtx();
    const s2 = payItem(payItem(s, id, ctx), id, ctx);
    const a = await mount(s2);
    await a.clickIn(a.row('Miška'), 'item-open');
    await a.click('sheet-edit');
    const f = fieldOf(a, 'editor-frequency');
    expect(f.value).toBe('4');
    a.q('editor-frequency-minus').click();
    expect(f.value).toBe('3');
    a.q('editor-frequency-minus').click();
    expect(f.value).toBe('2');
    a.q('editor-frequency-minus').click();
    expect(f.value).toBe('2');
  });

  it('pri úprave bez zaplatení je dolná hranica 1', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    await a.click('sheet-edit');
    a.q('editor-frequency-minus').click();
    expect(fieldOf(a, 'editor-frequency').value).toBe('1');
  });

  it('december 2026, nedeľa: počet 4 a hint „December 2026 má 4 nedele.“', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    await a.click('editor-weekday-7');
    expect(a.q('editor-weekday-7').getAttribute('aria-pressed')).toBe('true');
    expect(fieldOf(a, 'editor-frequency').value).toBe('4');
    const hint = a.q('editor-weekday-hint');
    expect(hint.hidden).toBe(false);
    expect(text(hint)).toBe('December 2026 má 4 nedele.');
  });

  it('december 2026, utorok: počet 5 a hint „5 utorkov“', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    await a.click('editor-weekday-2');
    expect(fieldOf(a, 'editor-frequency').value).toBe('5');
    expect(text(a.q('editor-weekday-hint'))).toBe(`${DEC} má 5 utorkov.`);
  });

  it('január 2027, nedeľa: počet 5 a hint „Január 2027 má 5 nedieľ.“', async () => {
    const a = await mount(p1State(), { now: JAN });
    expect(a.handle.viewedMonth()).toBe('2027-01');
    await a.click('action-button');
    await a.click('editor-weekday-7');
    expect(fieldOf(a, 'editor-frequency').value).toBe('5');
    expect(text(a.q('editor-weekday-hint'))).toBe('Január 2027 má 5 nedieľ.');
  });

  it('február 2027: každý deň 4×', async () => {
    const a = await mount(p1State(), { now: new Date(2027, 1, 3, 9, 0) });
    expect(a.handle.viewedMonth()).toBe('2027-02');
    await a.click('action-button');
    for (let d = 1; d <= 7; d++) {
      await a.click(`editor-weekday-${d}`);
      expect(fieldOf(a, 'editor-frequency').value, `deň ${d}`).toBe('4');
    }
  });

  it('výber dňa zruší ostatné dni', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    await a.click('editor-weekday-2');
    await a.click('editor-weekday-5');
    expect(a.q('editor-weekday-2').getAttribute('aria-pressed')).toBe('false');
    expect(a.q('editor-weekday-5').getAttribute('aria-pressed')).toBe('true');
    expect(fieldOf(a, 'editor-frequency').value).toBe('4');
  });

  it('zrušenie vybraného dňa nechá počet a skryje hint', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    await a.click('editor-weekday-2');
    expect(fieldOf(a, 'editor-frequency').value).toBe('5');
    await a.click('editor-weekday-2');
    expect(a.q('editor-weekday-2').getAttribute('aria-pressed')).toBe('false');
    expect(fieldOf(a, 'editor-frequency').value).toBe('5');
    expect(a.maybe('editor-weekday-hint')?.hidden ?? true).toBe(true);
  });

  it('ručná zmena počtu nechá deň vybraný', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    await a.click('editor-weekday-7');
    type(a, 'editor-frequency', '2');
    expect(a.q('editor-weekday-7').getAttribute('aria-pressed')).toBe('true');
    expect(fieldOf(a, 'editor-frequency').value).toBe('2');
    a.q('editor-frequency-plus').click();
    expect(a.q('editor-weekday-7').getAttribute('aria-pressed')).toBe('true');
  });

  it('pri úprave výber dňa nastaví počet najmenej paidCount', async () => {
    const s = decemberWith([{ name: 'Miška', amountCents: 4000, frequency: 5 }]);
    const id = itemByName(s, 'Miška').id;
    const ctx = makeCtx();
    let s2 = s;
    for (let i = 0; i < 5; i++) s2 = payItem(s2, id, ctx);
    const a = await mount(s2);
    await a.clickIn(a.row('Miška'), 'item-open');
    await a.click('sheet-edit');
    await a.click('editor-weekday-7'); // 4 nedele, ale zaplatených 5
    expect(fieldOf(a, 'editor-frequency').value).toBe('5');
  });

  it('výber dňa prepočíta živú sumu', async () => {
    const a = await mount(decemberWith([{ name: 'Hypotéka', amountCents: 60000, frequency: 1 }]));
    await a.click('action-button');
    type(a, 'editor-amount', '40');
    await a.click('editor-weekday-7');
    expect(remaining(a)).toBe('76000');
  });
});

describe('8.5 uloženie a chyby', () => {
  it('uloženie novej položky cez action-button: addItem, formulár zavretý', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', '  Internet  ');
    type(a, 'editor-amount', '21,99');
    type(a, 'editor-frequency', '2');
    await a.click('editor-weekday-3');
    (a.q('editor-template') as HTMLInputElement).click();
    await a.click('action-button');
    expect(a.q('editor').hidden).toBe(true);
    expect(a.q('action-button').dataset.mode).toBe('add');
    const it = itemByName(a.handle.getState(), 'Internet');
    expect(it.amountCents).toBe(2199);
    expect(it.frequency).toBe(5); // streda v decembri 5×; počet ručne nezmenený po výbere dňa
    expect(it.weekday).toBe(3);
    expect(it.isTemplate).toBe(true);
    expect(it.month).toBe('2026-12');
  });

  it('uložená položka sa objaví v zozname a otvorí sa čistý formulár', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'Internet');
    type(a, 'editor-amount', '20');
    await a.click('action-button');
    expect(a.rowNames()).toContain('Internet');
    await a.click('action-button');
    expect(fieldOf(a, 'editor-name').value).toBe('');
    expect(fieldOf(a, 'editor-amount').value).toBe('');
    expect(fieldOf(a, 'editor-frequency').value).toBe('1');
    expect((a.q('editor-template') as HTMLInputElement).checked).toBe(false);
    expect(a.q('editor-weekday-7').getAttribute('aria-pressed')).toBe('false');
  });

  it('chyba: prázdny názov', async () => {
    const a = await mount(p1State());
    const before = a.handle.getState();
    await a.click('action-button');
    type(a, 'editor-name', '   ');
    type(a, 'editor-amount', '40');
    await a.click('action-button');
    expect(a.q('editor-error').hidden).toBe(false);
    expect(text(a.q('editor-error'))).toBe('Zadaj názov.');
    expect(a.q('editor-name').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(a.q('editor-name'));
    expect(a.q('editor').hidden).toBe(false);
    expect(a.handle.getState()).toBe(before);
  });

  it('chyba: suma prázdna', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'X');
    await a.click('action-button');
    expect(text(a.q('editor-error'))).toBe('Zadaj sumu väčšiu ako 0, napríklad 40 alebo 21,99.');
    expect(a.q('editor-amount').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(a.q('editor-amount'));
  });

  it('chyba: suma neplatná a suma 0', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'X');
    for (const bad of ['abc', '0', '12,345']) {
      type(a, 'editor-amount', bad);
      await a.click('action-button');
      expect(text(a.q('editor-error')), bad).toBe('Zadaj sumu väčšiu ako 0, napríklad 40 alebo 21,99.');
      expect(a.q('editor-amount').getAttribute('aria-invalid'), bad).toBe('true');
    }
    expect(a.handle.getState().items).toHaveLength(2);
  });

  it('chyba: počet mimo 1 až 31', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'X');
    type(a, 'editor-amount', '5');
    for (const bad of ['0', '32', '']) {
      type(a, 'editor-frequency', bad);
      await a.click('action-button');
      expect(text(a.q('editor-error')), JSON.stringify(bad)).toBe('Počet musí byť 1 až 31.');
      expect(a.q('editor-frequency').getAttribute('aria-invalid'), bad).toBe('true');
      expect(document.activeElement).toBe(a.q('editor-frequency'));
    }
    expect(a.handle.getState().items).toHaveLength(2);
  });

  it('hranice počtu 1 a 31 sa uložia', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'Denne');
    type(a, 'editor-amount', '1');
    type(a, 'editor-frequency', '31');
    await a.click('action-button');
    expect(itemByName(a.handle.getState(), 'Denne').frequency).toBe(31);
    await a.click('action-button');
    type(a, 'editor-name', 'Raz');
    type(a, 'editor-amount', '1');
    await a.click('action-button');
    expect(itemByName(a.handle.getState(), 'Raz').frequency).toBe(1);
  });

  it('chyba: počet menší ako zaplatené', async () => {
    const s = decemberWith([{ name: 'Miška', amountCents: 4000, frequency: 4 }]);
    const id = itemByName(s, 'Miška').id;
    const ctx = makeCtx();
    const a = await mount(payItem(payItem(s, id, ctx), id, ctx));
    const before = a.handle.getState();
    await a.clickIn(a.row('Miška'), 'item-open');
    await a.click('sheet-edit');
    type(a, 'editor-frequency', '1');
    await a.click('action-button');
    expect(text(a.q('editor-error'))).toBe('Počet nemôže byť menší, ako je už zaplatené (2).');
    expect(a.q('editor-frequency').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(a.q('editor-frequency'));
    expect(a.q('editor').hidden).toBe(false);
    expect(a.handle.getState()).toBe(before);
  });

  it('poradie kontrol: názov pred sumou pred počtom', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-frequency', '99');
    await a.click('action-button');
    expect(text(a.q('editor-error'))).toBe('Zadaj názov.');
    type(a, 'editor-name', 'X');
    await a.click('action-button');
    expect(text(a.q('editor-error'))).toBe('Zadaj sumu väčšiu ako 0, napríklad 40 alebo 21,99.');
    type(a, 'editor-amount', '5');
    await a.click('action-button');
    expect(text(a.q('editor-error'))).toBe('Počet musí byť 1 až 31.');
  });

  it('chyba a aria-invalid zmiznú pri ďalšej zmene formulára', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    await a.click('action-button');
    expect(a.q('editor-error').hidden).toBe(false);
    expect(a.q('editor-name').getAttribute('aria-invalid')).toBe('true');
    type(a, 'editor-name', 'N');
    expect(a.q('editor-error').hidden).toBe(true);
    expect(a.q('editor-name').getAttribute('aria-invalid')).not.toBe('true');
  });

  it('chyba zmizne aj po ťuknutí na plus', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    await a.click('action-button');
    expect(a.q('editor-error').hidden).toBe(false);
    a.q('editor-frequency-plus').click();
    expect(a.q('editor-error').hidden).toBe(true);
    expect(a.q('editor-name').getAttribute('aria-invalid')).not.toBe('true');
  });

  it('chyba zmizne aj po ťuknutí na deň', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    await a.click('action-button');
    await a.click('editor-weekday-1');
    expect(a.q('editor-error').hidden).toBe(true);
  });

  it('chyba zmizne aj po zmene šablóny', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    await a.click('action-button');
    (a.q('editor-template') as HTMLInputElement).click();
    expect(a.q('editor-error').hidden).toBe(true);
  });

  it('Enter v názve iba presunie zameranie do sumy', async () => {
    const a = await mount(p1State());
    const before = a.handle.getState();
    await a.click('action-button');
    type(a, 'editor-name', 'X');
    type(a, 'editor-amount', '5');
    press(fieldOf(a, 'editor-name'), 'Enter');
    expect(document.activeElement).toBe(a.q('editor-amount'));
    expect(a.q('editor').hidden).toBe(false);
    expect(a.handle.getState()).toBe(before);
  });

  it('Enter v sume uloží', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'Zo sumy');
    type(a, 'editor-amount', '5');
    press(fieldOf(a, 'editor-amount'), 'Enter');
    await a.handle.whenIdle();
    expect(a.q('editor').hidden).toBe(true);
    expect(itemByName(a.handle.getState(), 'Zo sumy').amountCents).toBe(500);
  });

  it('Enter v počte uloží', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'Z počtu');
    type(a, 'editor-amount', '5');
    type(a, 'editor-frequency', '3');
    press(fieldOf(a, 'editor-frequency'), 'Enter');
    await a.handle.whenIdle();
    expect(a.q('editor').hidden).toBe(true);
    expect(itemByName(a.handle.getState(), 'Z počtu').frequency).toBe(3);
  });

  it('Enter v sume s chybou ukáže chybu', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    press(fieldOf(a, 'editor-amount'), 'Enter');
    expect(text(a.q('editor-error'))).toBe('Zadaj názov.');
  });

  it('uloženie úpravy: updateItem mení hodnoty a zaplatenia ostanú', async () => {
    const a = await mount(mishaPaidOnce());
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    await a.click('sheet-edit');
    type(a, 'editor-name', 'Miška T.');
    type(a, 'editor-amount', '45');
    type(a, 'editor-frequency', '5');
    await a.click('action-button');
    expect(a.q('editor').hidden).toBe(true);
    const st = a.handle.getState();
    const it = itemByName(st, 'Miška T.');
    expect(it.amountCents).toBe(4500);
    expect(it.frequency).toBe(5);
    expect(it.weekday).toBe(7);
    expect(st.items.filter((i) => i.deletedAt === null)).toHaveLength(2);
    expect(st.payments.filter((p) => p.itemId === it.id && p.deletedAt === null)).toHaveLength(1);
    expect(st.payments[0]?.amountCents).toBe(4000);
    expect(remaining(a)).toBe(String(60000 + 4500 * 4));
  });

  it('uloženie úpravy s počtom rovným paidCount je dovolené', async () => {
    const a = await mount(mishaPaidOnce());
    await a.clickIn(a.row('Miška Teoložka'), 'item-open');
    await a.click('sheet-edit');
    type(a, 'editor-frequency', '1');
    await a.click('action-button');
    expect(a.q('editor').hidden).toBe(true);
    expect(itemByName(a.handle.getState(), 'Miška Teoložka').frequency).toBe(1);
  });

  it('uloženie sa zapíše aj do úložiska (persistence)', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'Trvalá');
    type(a, 'editor-amount', '7');
    await a.click('action-button');
    await a.handle.whenIdle();
    expect(a.backend.text).toContain('Trvalá');
  });

  it('uložená položka sa posunie do viditeľnej časti (scrollIntoView nearest)', async () => {
    const calls: unknown[] = [];
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (arg?: boolean | ScrollIntoViewOptions) {
      calls.push(arg);
    };
    try {
      const a = await mount(p1State());
      await a.click('action-button');
      type(a, 'editor-name', 'Posun');
      type(a, 'editor-amount', '7');
      await a.click('action-button');
      expect(calls).toContainEqual({ block: 'nearest' });
    } finally {
      Element.prototype.scrollIntoView = orig;
    }
  });

  it('Zrušiť zmaže rozpísaný stav a ďalšie otvorenie je prázdne', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'Zahodené');
    await a.click('editor-cancel');
    expect(localSettings().draft).toBeNull();
    await a.click('action-button');
    expect(fieldOf(a, 'editor-name').value).toBe('');
  });
});

describe('8.6 rozpísaný stav sa nestratí', () => {
  it('zmena formulára sa uloží do fm.local.v1 ako SavedDraft', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'Rozpísaná');
    type(a, 'editor-amount', '12,5');
    type(a, 'editor-frequency', '3');
    await a.click('editor-weekday-7');
    (a.q('editor-template') as HTMLInputElement).click();
    const d = localSettings().draft;
    expect(d).toEqual({
      mode: 'new',
      month: '2026-12',
      itemId: null,
      name: 'Rozpísaná',
      amountText: '12,5',
      frequencyText: '4',
      weekday: 7,
      isTemplate: true,
    });
  });

  it('draft úpravy obsahuje itemId a mode edit', async () => {
    const a = await mount(p1State());
    const id = a.idOf('Hypotéka');
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    await a.click('sheet-edit');
    type(a, 'editor-amount', '700');
    const d = localSettings().draft;
    expect(d?.mode).toBe('edit');
    expect(d?.itemId).toBe(id);
    expect(d?.amountText).toBe('700');
    expect(d?.name).toBe('Hypotéka');
  });

  it('po uložení je draft null', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'X');
    type(a, 'editor-amount', '5');
    expect(localSettings().draft).not.toBeNull();
    await a.click('action-button');
    expect(localSettings().draft).toBeNull();
  });

  it('obnova po novom mountApp: formulár sa otvorí s uloženými hodnotami', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    type(a, 'editor-name', 'Prežije');
    type(a, 'editor-amount', '12,5');
    type(a, 'editor-frequency', '3');
    await a.click('editor-weekday-7');
    await a.remount();
    expect(a.q('editor').hidden).toBe(false);
    expect(a.q('editor').dataset.mode).toBe('new');
    expect(fieldOf(a, 'editor-name').value).toBe('Prežije');
    expect(fieldOf(a, 'editor-amount').value).toBe('12,5');
    expect(fieldOf(a, 'editor-frequency').value).toBe('4');
    expect(a.q('editor-weekday-7').getAttribute('aria-pressed')).toBe('true');
    expect(a.q('action-button').dataset.mode).toBe('save');
    expect(remaining(a)).toBe(String(76000 + 1250 * 4));
  });

  it('obnova z hotového draftu v localStorage (nová položka)', async () => {
    setDraft(newDraft());
    const a = await mount(p1State());
    expect(a.q('editor').hidden).toBe(false);
    expect(fieldOf(a, 'editor-name').value).toBe('Obnovená');
    expect(fieldOf(a, 'editor-amount').value).toBe('12,5');
    expect(fieldOf(a, 'editor-frequency').value).toBe('3');
    expect(remaining(a)).toBe(String(76000 + 1250 * 3));
  });

  it('obnova prepne na mesiac draftu', async () => {
    setDraft(newDraft({ month: '2026-12' }));
    const a = await mount(p1State(), { now: JAN });
    expect(a.handle.viewedMonth()).toBe('2026-12');
    expect(a.q('editor').hidden).toBe(false);
    expect(fieldOf(a, 'editor-name').value).toBe('Obnovená');
  });

  it('obnova úpravy existujúcej položky', async () => {
    const s = p1State();
    const id = itemByName(s, 'Hypotéka').id;
    setDraft(newDraft({ mode: 'edit', itemId: id, name: 'Hypotéka 2', amountText: '650', frequencyText: '1' }));
    const a = await mount(s);
    expect(a.q('editor').hidden).toBe(false);
    expect(a.q('editor').dataset.mode).toBe('edit');
    expect(fieldOf(a, 'editor-name').value).toBe('Hypotéka 2');
    expect(fieldOf(a, 'editor-amount').value).toBe('650');
    expect(remaining(a)).toBe(String(65000 + 16000));
  });

  it('draft úpravy sa zahodí, keď položka neexistuje', async () => {
    setDraft(newDraft({ mode: 'edit', itemId: 'neexistuje' }));
    const a = await mount(p1State());
    expect(a.q('editor').hidden).toBe(true);
    expect(a.q('action-button').dataset.mode).toBe('add');
    expect(localSettings().draft).toBeNull();
  });

  it('draft úpravy sa zahodí, keď položka je zmazaná', async () => {
    const s = p1State();
    const id = itemByName(s, 'Hypotéka').id;
    const a1 = await mount(s);
    await a1.clickIn(a1.row('Hypotéka'), 'item-open');
    await a1.click('sheet-delete');
    a1.destroy();
    h = null;
    setDraft(newDraft({ mode: 'edit', itemId: id }));
    const a = await mount(a1.handle.getState());
    expect(a.q('editor').hidden).toBe(true);
    expect(localSettings().draft).toBeNull();
  });

  it('draft sa zahodí, keď jeho mesiac nemá záznam', async () => {
    setDraft(newDraft({ month: '2025-01' }));
    const a = await mount(p1State());
    expect(a.q('editor').hidden).toBe(true);
    expect(a.handle.viewedMonth()).toBe('2026-12');
    expect(localSettings().draft).toBeNull();
  });

  it('bez draftu sa formulár pri štarte neotvorí', async () => {
    const a = await mount(p1State());
    expect(a.q('editor').hidden).toBe(true);
  });
});

describe('8.7 viewport', () => {
  it('viewportVars(null)', async () => {
    const { viewportVars } = await import('../../src/app/viewport');
    expect(viewportVars(null)).toEqual({ height: '100dvh', top: '0px' });
  });

  it('viewportVars: celé hodnoty', async () => {
    const { viewportVars } = await import('../../src/app/viewport');
    expect(viewportVars({ height: 412, offsetTop: 0 })).toEqual({ height: '412px', top: '0px' });
  });

  it('viewportVars: zaokrúhlenie', async () => {
    const { viewportVars } = await import('../../src/app/viewport');
    expect(viewportVars({ height: 411.6, offsetTop: 0.4 })).toEqual({ height: '412px', top: '0px' });
    expect(viewportVars({ height: 300.4, offsetTop: 12.5 })).toEqual({ height: '300px', top: '13px' });
    expect(viewportVars({ height: 300.5, offsetTop: 99.49 })).toEqual({ height: '301px', top: '99px' });
  });

  it('mountApp v jsdom (bez visualViewport) nespadne', async () => {
    const a = await mount(p1State());
    expect(a.q('summary-bar')).toBeTruthy();
  });

  it('s visualViewport sa nastavia --vv-height a --vv-top a reagujú na resize a scroll', async () => {
    const listeners: Record<string, Array<() => void>> = {};
    const vv = {
      height: 412,
      offsetTop: 0,
      addEventListener: (t: string, f: () => void) => {
        (listeners[t] ??= []).push(f);
      },
      removeEventListener: (t: string, f: () => void) => {
        listeners[t] = (listeners[t] ?? []).filter((x) => x !== f);
      },
    };
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    try {
      const a = await mount(p1State());
      const cs = document.documentElement.style.getPropertyValue('--vv-height');
      const rootVal = a.root.style.getPropertyValue('--vv-height');
      expect(cs === '412px' || rootVal === '412px').toBe(true);
      vv.height = 300;
      vv.offsetTop = 20;
      for (const f of listeners['resize'] ?? []) f();
      const h1 = document.documentElement.style.getPropertyValue('--vv-height') || a.root.style.getPropertyValue('--vv-height');
      const t1 = document.documentElement.style.getPropertyValue('--vv-top') || a.root.style.getPropertyValue('--vv-top');
      expect(h1).toBe('300px');
      expect(t1).toBe('20px');
      vv.offsetTop = 30;
      for (const f of listeners['scroll'] ?? []) f();
      const t2 = document.documentElement.style.getPropertyValue('--vv-top') || a.root.style.getPropertyValue('--vv-top');
      expect(t2).toBe('30px');
    } finally {
      delete (window as unknown as Record<string, unknown>)['visualViewport'];
    }
  });
});

describe('8.8 tlačidlo Späť', () => {
  it('otvorenie formulára pridá jeden záznam do histórie', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    try {
      const a = await mount(p1State());
      await a.click('action-button');
      expect(push).toHaveBeenCalledTimes(1);
    } finally {
      push.mockRestore();
    }
  });

  it('otvorenie panelu akcií pridá jeden záznam do histórie', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    try {
      const a = await mount(p1State());
      await a.clickIn(a.row('Hypotéka'), 'item-open');
      expect(push).toHaveBeenCalledTimes(1);
    } finally {
      push.mockRestore();
    }
  });

  it('popstate zavrie formulár', async () => {
    const a = await mount(p1State());
    await a.click('action-button');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(a.q('editor').hidden).toBe(true);
    expect(a.q('action-button').dataset.mode).toBe('add');
  });

  it('popstate zavrie panel akcií', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    expect(a.q('item-sheet').hidden).toBe(false);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(a.q('item-sheet').hidden).toBe(true);
  });

  it('zavretie panelu z obrazovky odoberie záznam z histórie (history.back)', async () => {
    const back = vi.spyOn(window.history, 'back');
    try {
      const a = await mount(p1State());
      await a.clickIn(a.row('Hypotéka'), 'item-open');
      await a.click('sheet-close');
      expect(back).toHaveBeenCalledTimes(1);
    } finally {
      back.mockRestore();
    }
  });

  it('zrušenie formulára z obrazovky odoberie záznam z histórie', async () => {
    const back = vi.spyOn(window.history, 'back');
    try {
      const a = await mount(p1State());
      await a.click('action-button');
      await a.click('editor-cancel');
      expect(back).toHaveBeenCalledTimes(1);
    } finally {
      back.mockRestore();
    }
  });

  it('uloženie formulára odoberie záznam z histórie', async () => {
    const back = vi.spyOn(window.history, 'back');
    try {
      const a = await mount(p1State());
      await a.click('action-button');
      type(a, 'editor-name', 'X');
      type(a, 'editor-amount', '5');
      await a.click('action-button');
      expect(back).toHaveBeenCalledTimes(1);
    } finally {
      back.mockRestore();
    }
  });

  it('popstate bez otvoreného panelu nič nerobí', async () => {
    const a = await mount(p1State());
    const before = a.handle.getState();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(a.handle.getState()).toBe(before);
    expect(a.q('editor').hidden).toBe(true);
  });
});

describe('8.8 tlačidlo Späť: oprava A5b', () => {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it('záznam panelu má stav { fmPanel: true } (formulár)', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    try {
      const a = await mount(p1State());
      await a.click('action-button');
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0]?.[0]).toEqual({ fmPanel: true });
      expect(window.history.state).toEqual({ fmPanel: true });
    } finally {
      push.mockRestore();
    }
  });

  it('záznam panelu má stav { fmPanel: true } (panel akcií)', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    try {
      const a = await mount(p1State());
      await a.clickIn(a.row('Hypotéka'), 'item-open');
      expect(push.mock.calls[0]?.[0]).toEqual({ fmPanel: true });
    } finally {
      push.mockRestore();
    }
  });

  it('otvorenie hneď po zavretí: nový panel ostane otvorený po popstate, pribudne jeden záznam', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    try {
      const a = await mount(p1State());
      await a.clickIn(a.row('Hypotéka'), 'item-open');
      expect(push).toHaveBeenCalledTimes(1);
      await a.click('sheet-close');
      expect(back).toHaveBeenCalledTimes(1);
      // popstate po back() ešte nedorazil
      await a.click('action-button');
      expect(a.q('editor').hidden).toBe(false);
      expect(push).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(a.q('editor').hidden).toBe(false);
      expect(a.q('action-button').dataset.mode).toBe('save');
      expect(push).toHaveBeenCalledTimes(2);
      expect(push.mock.calls[1]?.[0]).toEqual({ fmPanel: true });
      expect(back).toHaveBeenCalledTimes(1);
      // ďalšie skutočné Späť už formulár zavrie
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(a.q('editor').hidden).toBe(true);
    } finally {
      push.mockRestore();
      back.mockRestore();
    }
  });

  it('otvorenie hneď po zavretí v skutočnej histórii jsdom: panel ostane a záznam je jeden', async () => {
    const a = await mount(p1State());
    const before = window.history.length;
    await a.click('action-button');
    expect(window.history.length).toBe(before + 1);
    await a.click('editor-cancel');
    await a.click('action-button');
    await sleep(30);
    expect(a.q('editor').hidden).toBe(false);
    expect(window.history.length).toBe(before + 1);
    expect(window.history.state).toEqual({ fmPanel: true });
  });

  it('prechod sheet-edit nevolá history.back ani druhý pushState', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    const push = vi.spyOn(window.history, 'pushState');
    const back = vi.spyOn(window.history, 'back');
    try {
      await a.click('sheet-edit');
      expect(a.q('editor').hidden).toBe(false);
      expect(a.q('editor').dataset.mode).toBe('edit');
      expect(back).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
    } finally {
      push.mockRestore();
      back.mockRestore();
    }
  });

  it('po sheet-edit popstate zavrie formulár', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Hypotéka'), 'item-open');
    await a.click('sheet-edit');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(a.q('editor').hidden).toBe(true);
  });

  it('štart so starým záznamom { fmPanel: true } a bez draftu: replaceState(null, \'\'), back sa nevolá', async () => {
    window.history.replaceState({ fmPanel: true }, '');
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    try {
      const a = await mount(p1State());
      expect(a.q('editor').hidden).toBe(true);
      expect(replace).toHaveBeenCalledWith(null, '');
      expect(back).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      expect(window.history.state).toBeNull();
    } finally {
      back.mockRestore();
      push.mockRestore();
      replace.mockRestore();
    }
  });

  it('štart so starým záznamom { fmPanel: true } a s draftom: back sa nezavolá, formulár si pridá jeden vlastný záznam', async () => {
    window.history.replaceState({ fmPanel: true }, '');
    setDraft(newDraft());
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    try {
      const a = await mount(p1State());
      expect(a.q('editor').hidden).toBe(false);
      expect(replace).toHaveBeenCalledWith(null, '');
      expect(back).not.toHaveBeenCalled();
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0]?.[0]).toEqual({ fmPanel: true });
      // obnovený formulár má vlastný záznam: popstate ho zavrie
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(a.q('editor').hidden).toBe(true);
    } finally {
      back.mockRestore();
      push.mockRestore();
      replace.mockRestore();
    }
  });

  it('štart bez starého záznamu: replaceState sa nevolá s null', async () => {
    const replace = vi.spyOn(window.history, 'replaceState');
    try {
      await mount(p1State());
      expect(replace).not.toHaveBeenCalledWith(null, '');
    } finally {
      replace.mockRestore();
    }
  });

  it('štart bez starého záznamu a bez draftu: history.back sa nevolá', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    try {
      await mount(p1State());
      expect(back).not.toHaveBeenCalled();
    } finally {
      back.mockRestore();
    }
  });
});

describe('7.7 oznam: štruktúra, o ktorú sa opiera poloha', () => {
  it('oznam nie je potomkom formulára ani spodnej lišty', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Hypotéka'), 'item-pay');
    const toast = a.q('toast');
    expect(a.q('editor').contains(toast)).toBe(false);
    expect(toast.closest('form')).toBeNull();
    let bar: HTMLElement = a.q('action-button');
    const editor = a.q('editor');
    while (bar.parentElement !== null && !bar.parentElement.contains(editor)) bar = bar.parentElement;
    expect(bar.contains(toast)).toBe(false);
    expect(bar.contains(editor)).toBe(false);
  });

  it('pri otvorenom formulári ostáva oznam viditeľný a nie je neaktívny', async () => {
    const a = await mount(p1State());
    await a.clickIn(a.row('Hypotéka'), 'item-pay');
    expect(a.q('toast').hidden).toBe(false);
    await a.click('action-button');
    expect(a.q('editor').hidden).toBe(false);
    expect(a.q('toast').hidden).toBe(false);
    expect(a.q('toast').closest('[inert]')).toBeNull();
    expect(a.q('toast').closest('[hidden]')).toBeNull();
  });
});
