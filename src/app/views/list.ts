import {
  formatDay,
  formatEur,
  itemSummary,
  paymentsOfItem,
  previewItems,
  sortedItems,
  weekdayEvery,
} from '../../core/index';
import type { AppState, Item, ItemSummary, PreviewItem, Weekday } from '../../core/index';
import { button, h, setCents } from '../dom';
import { amountText } from '../format';
import type { Screen } from '../screen';

export interface ListHandlers {
  open(itemId: string): void;
  pay(itemId: string): void;
}

export interface ListView {
  readonly element: HTMLElement;
  render(screen: Screen): void;
  focusItem(itemId: string): void;
  reveal(itemId: string): void;
}

const EMPTY_MONTH = 'Zatiaľ tu nič nie je. Ťukni na + a pridaj prvú platbu.';
const EMPTY_PREVIEW = 'Žiadna položka nie je označená ako šablóna.';

// Prázdny text = item-status je hidden.
interface Status {
  text: string;
  cents: number | null;
}

// Stav zaplatenia skutočnej položky. Riadok náhľadu ho nemá.
interface Live {
  itemId: string;
  paidCount: number;
  fullyPaid: boolean;
  status: Status;
}

interface Row {
  name: string;
  amountCents: number;
  frequency: number;
  weekday: Weekday | null;
  isTemplate: boolean;
  live: Live | null;
}

interface RowControls {
  itemId: string;
  row: HTMLLIElement;
  open: HTMLButtonElement;
  pay: HTMLButtonElement;
}

function statusOf(state: AppState, item: Item, summary: ItemSummary): Status {
  if (item.frequency === 1) {
    const last = paymentsOfItem(state, item.id).at(-1);
    return last === undefined
      ? { text: '', cents: null }
      : { text: `zaplatené ${formatDay(last.paidOn)}`, cents: null };
  }
  if (summary.fullyPaid) return { text: `zaplatené ${item.frequency} z ${item.frequency}`, cents: null };
  return {
    text: `zaplatené ${summary.paidCount} z ${item.frequency} · ostáva ${formatEur(summary.remainingCents)}`,
    cents: summary.remainingCents,
  };
}

function itemRow(state: AppState, item: Item): Row {
  const summary = itemSummary(state, item);
  return {
    name: item.name,
    amountCents: item.amountCents,
    frequency: item.frequency,
    weekday: item.weekday,
    isTemplate: item.isTemplate,
    live: {
      itemId: item.id,
      paidCount: summary.paidCount,
      fullyPaid: summary.fullyPaid,
      status: statusOf(state, item, summary),
    },
  };
}

function previewRow(item: PreviewItem): Row {
  return {
    name: item.name,
    amountCents: item.amountCents,
    frequency: item.frequency,
    weekday: item.weekday,
    isTemplate: true,
    live: null,
  };
}

function progressElement(paidCount: number, frequency: number): HTMLElement {
  const dots = Array.from({ length: frequency }, (_, index) =>
    h('span', { className: index < paidCount ? 'dot is-paid' : 'dot' }));
  const element = h('span', { testId: 'item-progress', className: 'item-progress' }, dots);
  element.setAttribute('aria-hidden', 'true');
  element.dataset.paidCount = String(paidCount);
  element.dataset.frequency = String(frequency);
  return element;
}

function statusElement(status: Status): HTMLElement {
  const element = h('span', { testId: 'item-status', className: 'item-status', text: status.text });
  element.hidden = status.text === '';
  setCents(element, status.cents);
  return element;
}

function metaElement(row: Row): HTMLElement {
  const parts: HTMLElement[] = [];
  if (row.frequency > 1) parts.push(progressElement(row.live?.paidCount ?? 0, row.frequency));
  if (row.live !== null) parts.push(statusElement(row.live.status));
  if (row.weekday !== null) {
    parts.push(h('span', { testId: 'item-weekday', className: 'item-weekday', text: weekdayEvery(row.weekday) }));
  }
  if (row.isTemplate) {
    parts.push(h('span', { testId: 'item-template-mark', className: 'item-template-mark', text: 'šablóna' }));
  }
  return h('span', { className: 'item-meta' }, parts);
}

function rowElement(row: Row, handlers: ListHandlers): { element: HTMLLIElement; controls: RowControls | null } {
  const amount = h('span', {
    testId: 'item-amount',
    className: 'item-amount',
    text: amountText(row.amountCents, row.frequency),
  });
  setCents(amount, row.amountCents);
  const live = row.live;
  const open = button(
    {
      testId: 'item-open',
      className: 'item-open',
      onClick: live === null ? undefined : () => handlers.open(live.itemId),
    },
    [h('span', { testId: 'item-name', className: 'item-name', text: row.name }), amount, metaElement(row)],
  );
  const element = h('li', { testId: 'item', className: 'item' }, [open]);
  element.dataset.fullyPaid = String(live?.fullyPaid ?? false);
  if (live === null) {
    open.disabled = true;
    return { element, controls: null };
  }
  element.dataset.itemId = live.itemId;
  const pay = button({
    testId: 'item-pay',
    className: 'item-pay',
    text: live.fullyPaid ? 'Zaplatené' : 'Zaplatiť',
    onClick: () => handlers.pay(live.itemId),
  });
  pay.disabled = live.fullyPaid;
  element.append(pay);
  return { element, controls: { itemId: live.itemId, row: element, open, pay } };
}

function rowsOf(screen: Screen): Row[] {
  if (screen.nav.kind === 'preview') return previewItems(screen.state, screen.viewed).map(previewRow);
  return sortedItems(screen.state, screen.viewed).map((item) => itemRow(screen.state, item));
}

export function createList(handlers: ListHandlers): ListView {
  const element = h('main', { testId: 'item-list', className: 'list' });
  let controls = new Map<string, RowControls>();
  let shownMonth: string | null = null;

  function focusItem(itemId: string, preferPay = false): void {
    const target = controls.get(itemId);
    if (target === undefined) return;
    (preferPay && !target.pay.disabled ? target.pay : target.open).focus();
  }

  // Zoznam sa kreslí nanovo, preto si zapamätá, ktoré tlačidlo riadku malo zameranie.
  function focusedControl(): { itemId: string; pay: boolean } | null {
    const active = document.activeElement;
    for (const target of controls.values()) {
      if (active === target.open || active === target.pay) return { itemId: target.itemId, pay: active === target.pay };
    }
    return null;
  }

  return {
    element,
    focusItem: (itemId) => focusItem(itemId),
    reveal(itemId) {
      const row = controls.get(itemId)?.row;
      // Nie každý prehliadač (ani jsdom) scrollIntoView má (8.5).
      if (row !== undefined && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
    },
    render(screen) {
      const focused = focusedControl();
      const preview = screen.nav.kind === 'preview';
      const built = rowsOf(screen).map((row) => rowElement(row, handlers));
      controls = new Map(built.flatMap(({ controls: row }) => (row === null ? [] : [[row.itemId, row] as const])));
      element.replaceChildren(built.length === 0
        ? h('p', { testId: 'empty-state', className: 'empty-state', text: preview ? EMPTY_PREVIEW : EMPTY_MONTH })
        : h('ul', { className: 'items' }, built.map((row) => row.element)));
      if (screen.viewed !== shownMonth) {
        shownMonth = screen.viewed;
        element.scrollTop = 0;
      }
      if (focused !== null) focusItem(focused.itemId, focused.pay);
    },
  };
}
