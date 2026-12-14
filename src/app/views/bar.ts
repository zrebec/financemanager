import { formatEur } from '../../core/index';
import type { Summary } from '../../core/index';
import { button, h, money, setCents, setText } from '../dom';
import { icon } from '../icons';
import type { IconName } from '../icons';

// add = otvorí formulár, save = uloží otvorený formulár (8.2).
export type BarMode = 'add' | 'save';

export interface BarModel {
  readonly summary: Summary;
  readonly preview: boolean;
  readonly mode: BarMode;
}

export interface BarView {
  readonly element: HTMLElement;
  render(model: BarModel): void;
}

const ACTIONS: Record<BarMode, { label: string; icon: IconName }> = {
  add: { label: 'Pridať platbu', icon: 'plus' },
  save: { label: 'Uložiť', icon: 'save' },
};

export function createBar(onAction: () => void): BarView {
  const label = h('p', { testId: 'summary-label', className: 'summary-label' });
  const remaining = h('p', { testId: 'summary-remaining', className: 'summary-remaining' });
  remaining.setAttribute('aria-live', 'polite');
  const detail = h('p', { testId: 'summary-detail', className: 'summary-detail' });
  const action = button({ testId: 'action-button', className: 'action-button', onClick: onAction });
  const element = h('footer', { testId: 'summary-bar', className: 'summary-bar' }, [label, remaining, detail, action]);

  function showMode(mode: BarMode): void {
    if (action.dataset.mode === mode) return;
    action.dataset.mode = mode;
    action.setAttribute('aria-label', ACTIONS[mode].label);
    action.replaceChildren(icon(ACTIONS[mode].icon));
  }

  return {
    element,
    render({ summary, preview, mode }) {
      setText(label, preview ? 'Očakávané výdavky' : 'Ostáva zaplatiť');
      setText(remaining, formatEur(summary.remainingCents));
      setCents(remaining, summary.remainingCents);
      detail.replaceChildren('z ', money(summary.totalCents), ' · zaplatené ', money(summary.paidCents));
      detail.hidden = preview;
      action.hidden = preview;
      showMode(mode);
    },
  };
}
