import { canToggleTemplate, findItem, formatEur, isValidIsoDate, paymentsOfItem } from '../../core/index';
import type { AppState, IsoDate, Payment } from '../../core/index';
import { button, h, setCents, setText } from '../dom';
import { amountText } from '../format';

export interface SheetHandlers {
  undoPayment(itemId: string): void;
  setPaymentDate(paymentId: string, paidOn: IsoDate): void;
  toggleTemplate(itemId: string): void;
  edit(itemId: string): void;
  remove(itemId: string): void;
  close(): void;
}

export interface SheetView {
  readonly backdrop: HTMLElement;
  readonly element: HTMLElement;
  render(state: AppState, itemId: string | null): void;
  focus(): void;
}

interface PaymentList {
  readonly element: HTMLElement;
  render(payments: Payment[]): void;
}

function createPaymentList(onDate: (paymentId: string, paidOn: IsoDate) => void): PaymentList {
  const element = h('div', { testId: 'sheet-payments', className: 'payments' });
  let shownKey: string | null = null;
  let inputs = new Map<string, HTMLInputElement>();

  function paymentRow(payment: Payment, index: number): HTMLElement {
    const input = h('input', { testId: 'sheet-payment-date', className: 'payment-date' });
    input.type = 'date';
    input.setAttribute('aria-label', 'Dátum zaplatenia');
    input.addEventListener('change', () => {
      if (isValidIsoDate(input.value)) onDate(payment.id, input.value);
    });
    inputs.set(payment.id, input);
    const row = h('li', { testId: 'sheet-payment', className: 'payment' }, [
      h('span', { className: 'payment-order', text: `${index + 1}.` }),
      h('span', { className: 'payment-amount', text: formatEur(payment.amountCents) }),
      input,
    ]);
    row.dataset.paymentId = payment.id;
    setCents(row, payment.amountCents);
    return row;
  }

  return {
    element,
    render(payments) {
      // Pri zmene dátumu ostávajú tie isté prvky: pole s otvoreným výberom dátumu sa nesmie vymeniť.
      const key = payments.map((payment) => payment.id).join(' ');
      if (key !== shownKey) {
        shownKey = key;
        inputs = new Map();
        element.replaceChildren(payments.length === 0
          ? h('p', { className: 'payments-empty', text: 'Zatiaľ nič zaplatené.' })
          : h('ol', { className: 'payments-list' }, payments.map(paymentRow)));
      }
      for (const payment of payments) {
        const input = inputs.get(payment.id);
        if (input !== undefined && input.value !== payment.paidOn) input.value = payment.paidOn;
      }
    },
  };
}

export function createSheet(handlers: SheetHandlers): SheetView {
  let itemId: string | null = null;
  const forItem = (action: (id: string) => void) => (): void => {
    if (itemId !== null) action(itemId);
  };

  const title = h('h2', { testId: 'sheet-title', className: 'sheet-title' });
  const subtitle = h('p', { testId: 'sheet-subtitle', className: 'sheet-subtitle' });
  const payments = createPaymentList(handlers.setPaymentDate);
  const undo = button({
    testId: 'sheet-undo-payment',
    className: 'sheet-action',
    text: 'Vrátiť poslednú platbu',
    onClick: forItem(handlers.undoPayment),
  });
  const edit = button({ testId: 'sheet-edit', className: 'sheet-action', text: 'Upraviť', onClick: forItem(handlers.edit) });
  const template = button({ testId: 'sheet-template', className: 'sheet-action', onClick: forItem(handlers.toggleTemplate) });
  const remove = button({
    testId: 'sheet-delete',
    className: 'sheet-action is-danger',
    text: 'Zmazať',
    onClick: forItem(handlers.remove),
  });
  const close = button({ testId: 'sheet-close', className: 'sheet-close', text: 'Zavrieť', onClick: handlers.close });

  const element = h('section', { testId: 'item-sheet', className: 'sheet' }, [
    h('div', { className: 'sheet-head' }, [title, subtitle]),
    payments.element,
    h('div', { className: 'sheet-actions' }, [undo, edit, template, remove]),
    close,
  ]);
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.tabIndex = -1;
  element.hidden = true;

  // Mimo poradia klávesnice: panel sa z klávesnice zatvára tlačidlom Zavrieť alebo Escape.
  const backdrop = button({ testId: 'sheet-backdrop', className: 'backdrop', label: 'Zavrieť', onClick: handlers.close });
  backdrop.tabIndex = -1;
  backdrop.hidden = true;

  return {
    backdrop,
    element,
    render(state, openId) {
      const item = openId === null ? null : findItem(state, openId);
      itemId = item?.id ?? null;
      element.hidden = item === null;
      backdrop.hidden = item === null;
      if (item === null) return;
      const paid = paymentsOfItem(state, item.id);
      setText(title, item.name);
      element.setAttribute('aria-label', item.name);
      setText(subtitle, amountText(item.amountCents, item.frequency));
      setCents(subtitle, item.amountCents);
      payments.render(paid);
      undo.hidden = paid.length === 0;
      template.hidden = !canToggleTemplate(state, item.id);
      setText(template, item.isTemplate ? 'Zrušiť šablónu' : 'Nastaviť ako šablónu');
    },
    focus: () => element.focus(),
  };
}
