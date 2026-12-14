import { weekdayShort } from '../../core/index';
import type { Weekday } from '../../core/index';
import { button, h } from '../dom';
import { minFrequency, stepFrequency, weekdayFrequency, weekdayHint } from '../draft';
import type { EditorField, EditorFields, EditorSession } from '../draft';
import { icon } from '../icons';

export interface EditorHandlers {
  change(): void;
  submit(): void;
  cancel(): void;
}

export interface EditorView {
  readonly element: HTMLFormElement;
  open(session: EditorSession, fields: EditorFields): void;
  close(): void;
  fields(): EditorFields;
  focusName(): void;
  showError(field: EditorField, message: string): void;
}

const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7];

function textInput(testId: string, attributes: Record<string, string>): HTMLInputElement {
  const input = h('input', { testId, className: 'field-input' });
  input.type = 'text';
  for (const [name, value] of Object.entries(attributes)) input.setAttribute(name, value);
  return input;
}

function field(caption: string, input: HTMLInputElement, className: string): HTMLLabelElement {
  return h('label', { className: `field ${className}` }, [h('span', { className: 'field-label', text: caption }), input]);
}

function onEnter(input: HTMLInputElement, action: () => void): void {
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    action();
  });
}

// DOM formulára vzniká raz. Pri písaní sa nič neprekresľuje, aby pole nestratilo zameranie ani kurzor (8.3).
export function createEditor(handlers: EditorHandlers): EditorView {
  let session: EditorSession | null = null;
  let weekday: Weekday | null = null;

  const name = textInput('editor-name', {
    maxlength: '60',
    autocomplete: 'off',
    autocapitalize: 'sentences',
    enterkeyhint: 'next',
  });
  const amount = textInput('editor-amount', { inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done' });
  const frequency = textInput('editor-frequency', { inputmode: 'numeric' });
  const inputs: Record<EditorField, HTMLInputElement> = { name, amount, frequency };

  const minus = button(
    { testId: 'editor-frequency-minus', className: 'stepper-button', label: 'Menej', onClick: () => step(-1) },
    [icon('minus')],
  );
  const plus = button(
    { testId: 'editor-frequency-plus', className: 'stepper-button', label: 'Viac', onClick: () => step(1) },
    [icon('plus')],
  );

  const weekdayButton = (day: Weekday): HTMLButtonElement => button({
    testId: `editor-weekday-${day}`,
    className: 'weekday',
    text: weekdayShort(day),
    onClick: () => toggleWeekday(day),
  });
  const days = new Map(WEEKDAYS.map((day) => [day, weekdayButton(day)] as const));
  const hint = h('p', { testId: 'editor-weekday-hint', className: 'editor-hint' });

  const template = h('input', { testId: 'editor-template', className: 'check-input' });
  template.type = 'checkbox';
  const templateField = h('label', { className: 'check' }, [
    template,
    h('span', { text: 'Šablóna (aj ďalší mesiac)' }),
  ]);

  const error = h('p', { testId: 'editor-error', className: 'editor-error' });
  error.setAttribute('role', 'alert');
  const cancel = button({ testId: 'editor-cancel', className: 'editor-cancel', text: 'Zrušiť', onClick: handlers.cancel });

  const element = h('form', { testId: 'editor', className: 'editor' }, [
    field('Názov', name, 'field-name'),
    h('div', { className: 'editor-row' }, [
      field('Suma (€)', amount, 'field-amount'),
      h('div', { className: 'stepper' }, [minus, field('Počet v mesiaci', frequency, 'field-count'), plus]),
    ]),
    h('fieldset', { className: 'weekdays' }, [
      h('legend', { className: 'weekdays-legend', text: 'Každý týždeň v' }),
      hint,
      h('div', { className: 'weekday-buttons' }, [...days.values()]),
    ]),
    error,
    h('div', { className: 'editor-foot' }, [templateField, cancel]),
  ]);
  element.noValidate = true;
  hide();

  function hide(): void {
    session = null;
    showWeekday(null);
    clearError();
    delete element.dataset.mode;
    element.hidden = true;
    cancel.hidden = true;
  }

  function clearError(): void {
    error.hidden = true;
    error.textContent = '';
    for (const input of Object.values(inputs)) input.removeAttribute('aria-invalid');
  }

  function changed(): void {
    clearError();
    handlers.change();
  }

  function showWeekday(next: Weekday | null): void {
    weekday = next;
    for (const [day, dayButton] of days) dayButton.setAttribute('aria-pressed', String(day === next));
    const text = next === null || session === null ? '' : weekdayHint(session.month, next);
    hint.textContent = text;
    hint.hidden = text === '';
  }

  function step(delta: number): void {
    if (session === null) return;
    frequency.value = String(stepFrequency(frequency.value, delta, minFrequency(session)));
    changed();
  }

  // Ťuknutie na vybraný deň ho zruší a počet nechá; iný deň počet doplní (8.4).
  function toggleWeekday(day: Weekday): void {
    if (session === null) return;
    if (weekday === day) {
      showWeekday(null);
    } else {
      showWeekday(day);
      frequency.value = String(weekdayFrequency(session.month, day, minFrequency(session)));
    }
    changed();
  }

  // Priamo na poliach: zachytí aj udalosť, ktorá nebublá.
  for (const input of [name, amount, frequency, template]) input.addEventListener('input', changed);
  // Zaškrtávacie pole posiela aj input, aj change; obsluha sa dá zopakovať bez následkov.
  template.addEventListener('change', changed);
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    handlers.submit();
  });
  onEnter(name, () => amount.focus());
  onEnter(amount, handlers.submit);
  onEnter(frequency, handlers.submit);
  frequency.addEventListener('focus', () => frequency.select());

  return {
    element,
    open(next, fields) {
      session = next;
      name.value = fields.name;
      amount.value = fields.amountText;
      frequency.value = fields.frequencyText;
      template.checked = fields.isTemplate;
      template.hidden = !next.templateVisible;
      templateField.hidden = !next.templateVisible;
      showWeekday(fields.weekday);
      clearError();
      element.dataset.mode = next.mode;
      element.hidden = false;
      cancel.hidden = false;
      element.scrollTop = 0;
    },
    close: hide,
    fields: () => ({
      name: name.value,
      amountText: amount.value,
      frequencyText: frequency.value,
      weekday,
      isTemplate: template.checked,
    }),
    focusName: () => name.focus(),
    showError(target, message) {
      clearError();
      error.textContent = message;
      error.hidden = false;
      inputs[target].setAttribute('aria-invalid', 'true');
      inputs[target].focus();
    },
  };
}
