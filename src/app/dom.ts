import { formatEur } from '../core/index';

export type Child = Node | string;

export interface ElementOptions {
  testId?: string;
  className?: string;
  text?: string;
}

export interface ButtonOptions extends ElementOptions {
  label?: string;
  onClick?: () => void;
}

// Text ide vždy cez textContent alebo textový uzol, nikdy cez HTML (6.4).
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (options.testId !== undefined) element.dataset.testid = options.testId;
  if (options.className !== undefined) element.className = options.className;
  if (options.text !== undefined) element.textContent = options.text;
  element.append(...children);
  return element;
}

export function button(options: ButtonOptions, children: readonly Child[] = []): HTMLButtonElement {
  const element = h('button', options, children);
  element.type = 'button';
  if (options.label !== undefined) element.setAttribute('aria-label', options.label);
  const onClick = options.onClick;
  if (onClick !== undefined) element.addEventListener('click', () => onClick());
  return element;
}

export function setCents(element: HTMLElement, cents: number | null): void {
  if (cents === null) element.removeAttribute('data-cents');
  else element.dataset.cents = String(cents);
}

export function money(cents: number): HTMLSpanElement {
  const element = h('span', { text: formatEur(cents) });
  setCents(element, cents);
  return element;
}

// Rovnaký text sa neprepisuje: živá oblasť by ho inak oznámila znova.
export function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
