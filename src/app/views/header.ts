import { monthLabel } from '../../core/index';
import type { Month } from '../../core/index';
import { button, h, setText } from '../dom';
import { icon } from '../icons';
import type { Screen } from '../screen';

export interface HeaderHandlers {
  go(month: Month): void;
  openMenu(): void;
}

export interface HeaderView {
  readonly element: HTMLElement;
  render(screen: Screen): void;
  // Po zavretí menu sa zameranie vráti na jeho tlačidlo.
  focusMenu(): void;
}

export function createHeader(handlers: HeaderHandlers): HeaderView {
  let prevMonth: Month | null = null;
  let nextMonth: Month | null = null;
  const follow = (month: Month | null): void => {
    if (month !== null) handlers.go(month);
  };

  const prev = button(
    { testId: 'month-prev', className: 'icon-button', label: 'Predchádzajúci mesiac', onClick: () => follow(prevMonth) },
    [icon('back')],
  );
  const label = h('h1', { testId: 'month-label', className: 'month-label' });
  const next = button(
    { testId: 'month-next', className: 'icon-button', label: 'Nasledujúci mesiac', onClick: () => follow(nextMonth) },
    [icon('forward')],
  );
  const menu = button(
    { testId: 'menu-open', className: 'icon-button menu-open', label: 'Nastavenia', onClick: handlers.openMenu },
    [icon('more')],
  );
  const element = h('header', { className: 'header' }, [h('div', { className: 'month-nav' }, [prev, label, next]), menu]);

  return {
    element,
    render(screen) {
      prevMonth = screen.nav.prev;
      nextMonth = screen.nav.next;
      setText(label, monthLabel(screen.viewed));
      prev.disabled = prevMonth === null;
      next.disabled = nextMonth === null;
    },
    focusMenu: () => menu.focus(),
  };
}
