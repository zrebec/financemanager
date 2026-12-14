import {
  DomainError,
  addItem,
  deleteItem,
  dismissLeftover,
  ensureMonth,
  findItem,
  formatEur,
  hasMonth,
  itemSummary,
  latestMonth,
  monthNav,
  monthOf,
  monthSummary,
  payItem,
  previewSummary,
  restoreItem,
  setPaymentDate,
  setTemplate,
  undoLastPayment,
  updateItem,
} from '../core/index';
import type { AppState, Ctx, Draft, Month, Summary } from '../core/index';
import {
  STATE_KEY,
  addToQuarantine,
  backupFileName,
  exportJson,
  loadLocal,
  loadQuarantine,
  saveLocal,
} from '../storage/index';
import type { LoadResult, LocalSettings, Persistence, SavedDraft, Theme } from '../storage/index';
import { backupReminder, importQuestion, quarantineFileName, readBackup, snoozeUntil } from './backup';
import { h } from './dom';
import { checkFields, draftOf, itemEditing, newEditing, restoredEditing, savedDraftOf } from './draft';
import type { Editing, EditorSession } from './draft';
import { createPanelHistory } from './history';
import { installHint, watchInstallPrompt } from './install';
import { protectStorage } from './protection';
import type { Platform, UpdateSource } from './pwa';
import type { Screen } from './screen';
import { createStore } from './store';
import { resolveTheme } from './theme';
import type { ThemeHost } from './theme';
import { watchViewport } from './viewport';
import { createBanners } from './views/banners';
import type { CorruptNotice } from './views/banners';
import { createBar } from './views/bar';
import { createEditor } from './views/editor';
import { createHeader } from './views/header';
import { createImportConfirm } from './views/import-confirm';
import { createList } from './views/list';
import { createMenu } from './views/menu';
import { createSheet } from './views/sheet';
import { createToast } from './views/toast';

export type { Platform, UpdateSource } from './pwa';

export interface AppDeps {
  now: () => Date;
  newId: () => string;
  persistence: Persistence;
  localStorage: Storage;
  toastMs?: number;
  storageManager?: Pick<StorageManager, 'persist' | 'persisted'> | null;
  exportFile?: (file: { name: string; text: string }) => Promise<boolean>;
  appVersion?: string;
  platform?: Platform;
  updates?: UpdateSource;
  theme?: ThemeHost;
}

export interface AppHandle {
  destroy(): void;
  getState(): AppState;
  viewedMonth(): Month;
  refreshClock(): void;
  whenIdle(): Promise<void>;
}

interface ExportedFile {
  name: string;
  text: string;
}

const DEFAULT_TOAST_MS = 6000;
const DEFAULT_PLATFORM: Platform = { ios: false, standalone: false };
const FAILED_TEXT = 'Toto sa nepodarilo. Skús to znova.';

function summaryOf(screen: Screen, draft: Draft | undefined): Summary {
  return screen.nav.kind === 'preview'
    ? previewSummary(screen.state, screen.viewed)
    : monthSummary(screen.state, screen.viewed, draft);
}

// monthNav vyhodí MONTH_NOT_FOUND iba pre mesiac bez záznamu, ktorý je skôr ako najnovší (4.6).
function isViewable(state: AppState, month: Month): boolean {
  const latest = latestMonth(state);
  return hasMonth(state, month) || latest === null || month > latest;
}

// Poškodené kópie idú do karantény; nikdy sa neprepíšu potichu (9.4, 11).
function quarantineCorrupt(result: LoadResult, storage: Storage, now: Date): CorruptNotice | null {
  if (result.corruptTexts.length === 0) return null;
  const savedAt = now.toISOString();
  addToQuarantine(storage, result.corruptTexts.map(({ backend, text }) => ({ savedAt, backend, text })));
  return result.found ? 'recovered' : 'lost';
}

export async function mountApp(root: HTMLElement, deps: AppDeps): Promise<AppHandle> {
  // Prekresľuje sa až po prvom vykreslení a nikdy po destroy.
  let mounted = false;
  // Téma ide ako prvá, ešte pred načítaním dát (13.3). Bez hostiteľa sa na stránke nič nemení.
  const systemDark = (): boolean => deps.theme?.systemDark() ?? false;
  deps.theme?.apply(resolveTheme(loadLocal(deps.localStorage).theme, systemDark()));
  // Kým si používateľ tému nevybral, riadi ju systém; do nastavení sa nič nezapisuje.
  const stopSystemTheme = deps.theme?.onSystemChange(() => {
    if (loadLocal(deps.localStorage).theme !== null) return;
    deps.theme?.apply(resolveTheme(null, systemDark()));
    if (mounted) render();
  });
  // Žiadosť o ochranu úložiska beží od štartu; Firefox pri nej čaká na odpoveď používateľa (9.4).
  const protection = protectStorage(deps.storageManager, () => {
    if (mounted) render();
  });
  // Výzva na inštaláciu môže prísť skôr, než sa dáta načítajú (10.3).
  const installPrompt = watchInstallPrompt(window, () => {
    if (mounted) render();
  });
  const platform = deps.platform ?? DEFAULT_PLATFORM;
  const loaded = await deps.persistence.load();
  // Karanténa sa zapíše skôr, než prvé uloženie poškodenú kópiu prepíše (9.4).
  let corrupt = quarantineCorrupt(loaded, deps.localStorage, deps.now());
  let quarantined = loadQuarantine(deps.localStorage).length > 0;
  const store = createStore(loaded.state, deps.persistence);
  const ctx = (): Ctx => ({ now: deps.now(), newId: deps.newId });
  let changedThisRun = false;

  let current = monthOf(deps.now());
  dispatch((state) => ensureMonth(state, current, ctx()));
  let viewed = current;
  let openItemId: string | null = null;
  let editing: EditorSession | null = null;
  let menuOpen = false;
  let pendingImport: AppState | null = null;
  let importError: string | null = null;
  let saveFailed = false;
  let updateReady = false;

  const toast = createToast(deps.toastMs ?? DEFAULT_TOAST_MS);
  const panelHistory = createPanelHistory(window);

  // Nastavenia zariadenia sa vždy načítajú nanovo a mení sa iba dané pole: draft ani počítadlo sa neprepíšu.
  function updateLocal(change: (local: LocalSettings) => Partial<LocalSettings>): void {
    const local = loadLocal(deps.localStorage);
    saveLocal(deps.localStorage, { ...local, ...change(local) });
  }

  // Každá zmena stavu cez dispatch sa počíta do pripomienky zálohy (9.2) a prvá znova žiada o ochranu (9.4).
  function noteChange(): void {
    const now = deps.now().toISOString();
    updateLocal((local) => ({
      changesSinceExport: local.changesSinceExport + 1,
      firstChangeAt: local.firstChangeAt ?? now,
    }));
    if (changedThisRun) return;
    changedThisRun = true;
    protection.retry();
  }

  // Počítadlo sa zapíše skôr, než sa obrazovka prekreslí.
  function dispatch(transition: (state: AppState) => AppState): void {
    const state = store.getState();
    const next = transition(state);
    if (next === state) return;
    noteChange();
    store.dispatch(() => next);
  }

  // Nový stav nemusí mať zobrazený mesiac; vtedy sa ukáže aktuálny.
  function replaceAll(next: AppState, persist: boolean): void {
    if (!isViewable(next, viewed)) viewed = current;
    store.replaceState(next, { persist });
  }

  // DomainError appku nezhodí: stav ostane a ukáže sa oznam (7.8). Iné chyby idú ďalej.
  function act(transition: (state: AppState, ctx: Ctx) => AppState): boolean {
    try {
      dispatch((state) => transition(state, ctx()));
      return true;
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      toast.show({ text: FAILED_TEXT });
      return false;
    }
  }

  function show(month: Month): void {
    viewed = month;
    render();
  }

  function pay(itemId: string): void {
    const item = findItem(store.getState(), itemId);
    if (!act((state, c) => payItem(state, itemId, c)) || item === null) return;
    toast.show({
      text: `Zaplatené: ${item.name} ${formatEur(item.amountCents)}`,
      cents: item.amountCents,
      undo: () => act((state, c) => undoLastPayment(state, itemId, c)),
    });
  }

  // Panel akcií sa po zmazaní zavrie sám pri vykreslení: položka už neexistuje.
  function remove(itemId: string): void {
    const item = findItem(store.getState(), itemId);
    if (!act((state, c) => deleteItem(state, itemId, c)) || item === null) return;
    toast.show({
      text: `Zmazané: ${item.name}`,
      undo: () => act((state, c) => restoreItem(state, itemId, c)),
    });
  }

  function toggleTemplate(itemId: string): void {
    act((state, c) => setTemplate(state, itemId, findItem(state, itemId)?.isTemplate !== true, c));
  }

  function openSheet(itemId: string): void {
    openItemId = itemId;
    panelHistory.open(closeSheet);
    render();
    sheet.focus();
  }

  function closeSheet(): void {
    const itemId = openItemId;
    if (itemId === null) return;
    openItemId = null;
    panelHistory.close();
    render();
    list.focusItem(itemId);
  }

  function storeDraft(draft: SavedDraft | null): void {
    updateLocal(() => ({ draft }));
  }

  // Volá sa synchrónne v obsluhe ťuknutia: inak iPhone pri zameraní názvu neotvorí klávesnicu (8.2).
  function openEditor(next: Editing): void {
    // Z panelu akcií (Upraviť) prevezme formulár jeho záznam v histórii.
    openItemId = null;
    editing = next.session;
    editor.open(next.session, next.fields);
    panelHistory.open(closeEditor);
    render();
    editor.focusName();
  }

  // Zrušenie aj uloženie: rozpísaný stav sa zmaže (8.6).
  function closeEditor(): void {
    if (editing === null) return;
    editing = null;
    editor.close();
    storeDraft(null);
    panelHistory.close();
    render();
  }

  function editItem(itemId: string): void {
    const item = findItem(store.getState(), itemId);
    if (item !== null) openEditor(itemEditing(store.getState(), item));
  }

  function save(): void {
    const session = editing;
    if (session === null) return;
    const state = store.getState();
    const item = session.itemId === null ? null : findItem(state, session.itemId);
    const check = checkFields(editor.fields(), item === null ? 0 : itemSummary(state, item).paidCount);
    if (!check.ok) {
      editor.showError(check.field, check.message);
      return;
    }
    const saved = act((s, c) => (session.itemId === null
      ? addItem(s, session.month, check.input, c)
      : updateItem(s, session.itemId, check.input, c)));
    if (!saved) return;
    // addItem pridá novú položku na koniec items.
    const savedId = session.itemId ?? store.getState().items.at(-1)?.id;
    closeEditor();
    if (savedId !== undefined) list.reveal(savedId);
  }

  // Hlavné tlačidlo: bez formulára ho otvorí, s formulárom ukladá (8.2, 8.5).
  function onAction(): void {
    if (editing === null) openEditor(newEditing(store.getState(), viewed));
    else save();
  }

  function onEditorChange(): void {
    if (editing === null) return;
    storeDraft(savedDraftOf(editing, editor.fields()));
    renderBar(screenOf(store.getState()));
  }

  // Zrušenie alebo chyba pri ukladaní súboru sa berie ako false: nič sa nemení (9.2).
  // exportFile sa volá synchrónne v obsluhe ťuknutia, inak prehliadač zdieľanie odmietne.
  async function saveFile(file: ExportedFile): Promise<boolean> {
    if (deps.exportFile === undefined) return false;
    try {
      return await deps.exportFile(file);
    } catch {
      return false;
    }
  }

  function exportBackup(): void {
    const now = deps.now();
    void saveFile({ name: backupFileName(now), text: exportJson(store.getState(), now) }).then((done) => {
      if (!done) return;
      updateLocal(() => ({ lastExportAt: now.toISOString(), changesSinceExport: 0 }));
      toast.show({ text: 'Záloha je hotová.' });
      render();
    });
  }

  function downloadQuarantine(): void {
    const text = JSON.stringify(loadQuarantine(deps.localStorage));
    void saveFile({ name: quarantineFileName(deps.now()), text });
  }

  function snoozeBackup(): void {
    updateLocal(() => ({ backupSnoozedUntil: snoozeUntil(deps.now()) }));
    render();
  }

  function dismissCorrupt(): void {
    corrupt = null;
    render();
  }

  function onUpdateReady(): void {
    updateReady = true;
    if (mounted) render();
  }

  function applyUpdate(): void {
    deps.updates?.apply();
  }

  // Upozornenie zmizne natrvalo; rada v menu ostáva (10.3).
  function dismissInstall(): void {
    updateLocal(() => ({ installHintDismissed: true }));
    render();
  }

  // Ťuknutie pripne tému aj vtedy, keď už platí podľa systému; uloženú rovnakú voľbu nezapisuje (13.2).
  function setTheme(theme: Theme): void {
    if (loadLocal(deps.localStorage).theme === theme) return;
    updateLocal(() => ({ theme }));
    deps.theme?.apply(theme);
    render();
  }

  function openMenu(): void {
    menuOpen = true;
    importError = null;
    panelHistory.open(closeMenu);
    render();
    menu.focus();
  }

  function closeMenu(): void {
    if (!menuOpen) return;
    menuOpen = false;
    panelHistory.close();
    render();
    header.focusMenu();
  }

  function importFile(file: File): void {
    void readBackup(file).then((result) => {
      // Kým sa súbor čítal, mohol sa otvoriť iný panel: výsledok sa zahodí (najviac jeden panel, 6.4).
      if (!mounted || editing !== null || openItemId !== null) return;
      if (result.ok) {
        openImportConfirm(result.state);
        return;
      }
      importError = result.message;
      render();
    });
  }

  // Potvrdenie prevezme záznam menu v histórii (8.8).
  function openImportConfirm(backup: AppState): void {
    menuOpen = false;
    pendingImport = backup;
    panelHistory.open(closeImportConfirm);
    render();
    importConfirm.focus();
  }

  function closeImportConfirm(): void {
    if (pendingImport === null) return;
    pendingImport = null;
    panelHistory.close();
    render();
    header.focusMenu();
  }

  // Nahradený stav má rev vyšší ako oba, aby ho kópie v úložisku nepreskočili (9.3).
  function withHigherRev(next: AppState): AppState {
    return { ...next, rev: Math.max(store.getState().rev, next.rev) + 1 };
  }

  // Aktuálny mesiac sa doplní ešte pred nastavením: obrazovka nikdy neukáže stav bez neho.
  // Upozornenie na poškodenú kópiu po obnove zmizne; karanténa ostáva v menu (9.3).
  function confirmImport(): void {
    const backup = pendingImport;
    if (backup === null) return;
    const previous = store.getState();
    closeImportConfirm();
    corrupt = null;
    viewed = current;
    store.replaceState(ensureMonth(withHigherRev(backup), current, ctx()));
    toast.show({
      text: 'Dáta sú obnovené zo zálohy.',
      undo: () => replaceAll(withHigherRev(previous), true),
    });
  }

  const header = createHeader({ go: show, openMenu });
  const banners = createBanners({
    open: show,
    dismiss: (month) => act((state, c) => dismissLeftover(state, month, c)),
    dismissCorrupt,
    exportBackup,
    snoozeBackup,
    applyUpdate,
    install: installPrompt.prompt,
    dismissInstall,
  });
  const list = createList({ open: openSheet, pay });
  const editor = createEditor({ change: onEditorChange, submit: save, cancel: closeEditor });
  const bar = createBar(onAction);
  const sheet = createSheet({
    undoPayment: (itemId) => act((state, c) => undoLastPayment(state, itemId, c)),
    setPaymentDate: (paymentId, paidOn) => act((state, c) => setPaymentDate(state, paymentId, paidOn, c)),
    toggleTemplate,
    edit: editItem,
    remove,
    close: closeSheet,
  });
  const menu = createMenu({
    setTheme,
    exportBackup,
    importFile,
    downloadQuarantine,
    install: installPrompt.prompt,
    close: closeMenu,
  });
  const importConfirm = createImportConfirm({ confirm: confirmImport, cancel: closeImportConfirm });

  // Každá časť má vlastný koreň, ktorý ostáva v DOM; prekresľuje sa iba jeho obsah.
  // Formulár a lišta majú spoločný obal: oznam stojí nad ním a nikdy ich neprekryje (7.7).
  // Pri otvorenom paneli je oznam hore na obrazovke, nad stmaveným pozadím.
  const dock = h('div', { className: 'dock' }, [toast.element, editor.element, bar.element]);
  const app = h('div', { className: 'app' }, [
    header.element,
    banners.element,
    list.element,
    dock,
    sheet.backdrop,
    sheet.element,
    menu.backdrop,
    menu.element,
    importConfirm.backdrop,
    importConfirm.element,
  ]);
  root.replaceChildren(app);

  function screenOf(state: AppState): Screen {
    return { state, viewed, current, nav: monthNav(state, viewed) };
  }

  // Rozpísaná položka sa do sumy počíta iba v mesiaci, do ktorého patrí (2.3).
  function renderBar(screen: Screen): void {
    const draft = editing !== null && editing.month === screen.viewed
      ? draftOf(editor.fields(), editing.itemId)
      : undefined;
    bar.render({
      summary: summaryOf(screen, draft),
      preview: screen.nav.kind === 'preview',
      mode: editing === null ? 'add' : 'save',
    });
  }

  function render(): void {
    const state = store.getState();
    if (openItemId !== null && findItem(state, openItemId) === null) {
      openItemId = null;
      panelHistory.close();
    }
    const screen = screenOf(state);
    const local = loadLocal(deps.localStorage);
    const panelOpen = openItemId !== null || menuOpen || pendingImport !== null;
    const install = installHint(platform, installPrompt.available());
    header.render(screen);
    banners.render({
      screen,
      suppressed: editing !== null,
      saveFailed,
      corrupt,
      backup: backupReminder(local, deps.now()),
      update: updateReady,
      install: local.installHintDismissed ? null : install,
    });
    list.render(screen);
    renderBar(screen);
    sheet.render(state, openItemId);
    menu.render({
      open: menuOpen,
      theme: resolveTheme(local.theme, systemDark()),
      lastExportAt: local.lastExportAt,
      storageStatus: protection.status(),
      hasQuarantine: quarantined,
      importError,
      version: deps.appVersion,
      installHint: install,
    });
    importConfirm.render(pendingImport === null ? null : importQuestion(pendingImport, state));
    app.classList.toggle('is-editing', editing !== null);
    app.classList.toggle('has-panel', panelOpen);
    for (const part of [header.element, list.element]) part.toggleAttribute('inert', panelOpen || editing !== null);
    // Oznam v obale ostáva aktívny aj pod panelom: na Vrátiť sa dá ťuknúť (7.7).
    for (const part of [banners.element, editor.element, bar.element]) part.toggleAttribute('inert', panelOpen);
  }

  function restoreDraft(): void {
    const saved = loadLocal(deps.localStorage).draft;
    if (saved === null) return;
    const restored = restoredEditing(store.getState(), saved);
    if (restored === null) {
      storeDraft(null);
      return;
    }
    viewed = restored.session.month;
    openEditor(restored);
  }

  function refreshClock(): void {
    const next = monthOf(deps.now());
    if (viewed === current) viewed = next;
    current = next;
    dispatch((state) => ensureMonth(state, next, ctx()));
    render();
  }

  function closeOpenPanel(): boolean {
    if (editing !== null) closeEditor();
    else if (openItemId !== null) closeSheet();
    else if (menuOpen) closeMenu();
    else if (pendingImport !== null) closeImportConfirm();
    else return false;
    return true;
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && closeOpenPanel()) event.preventDefault();
  }

  // Prehliadač môže appku na pozadí zastaviť: rozbehnuté uloženia sa nechajú dobehnúť (9.4).
  function waitForSaves(): void {
    void store.whenIdle();
  }

  // Pri návrate do appky sa zistí aj nová verzia (10.2).
  function onVisibilityChange(): void {
    if (document.visibilityState !== 'visible') {
      waitForSaves();
      return;
    }
    refreshClock();
    deps.updates?.check();
  }

  // Iné okno zmenilo stav: novší sa prevezme bez ukladania (9.4).
  function onStorage(event: StorageEvent): void {
    if (event.key !== STATE_KEY) return;
    void deps.persistence.load().then((result) => {
      if (!mounted) return;
      const notice = quarantineCorrupt(result, deps.localStorage, deps.now());
      if (notice !== null) {
        corrupt = notice;
        quarantined = true;
      }
      if (result.state.rev > store.getState().rev) replaceAll(result.state, false);
      else render();
    });
  }

  function onSaveResult(ok: boolean): void {
    saveFailed = !ok;
    if (mounted) render();
  }

  const unsubscribe = store.subscribe(render);
  const stopSaveResults = store.onSaveResult((result) => onSaveResult(result.ok));
  const stopUpdates = deps.updates?.onReady(onUpdateReady);
  const unwatchViewport = watchViewport(document.documentElement, window.visualViewport ?? null);
  // Zachytávacia fáza: Escape príde, nech ho pošle ktorýkoľvek prvok stránky.
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('focus', refreshClock);
  window.addEventListener('storage', onStorage);
  window.addEventListener('appinstalled', protection.retry);
  window.addEventListener('pagehide', waitForSaves);
  document.addEventListener('visibilitychange', onVisibilityChange);
  mounted = true;
  render();
  restoreDraft();

  return {
    destroy() {
      mounted = false;
      unsubscribe();
      stopSaveResults();
      stopUpdates?.();
      stopSystemTheme?.();
      installPrompt.dispose();
      unwatchViewport();
      panelHistory.dispose();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('focus', refreshClock);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('appinstalled', protection.retry);
      window.removeEventListener('pagehide', waitForSaves);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      toast.dispose();
      root.replaceChildren();
    },
    getState: () => store.getState(),
    viewedMonth: () => viewed,
    refreshClock,
    whenIdle: () => store.whenIdle(),
  };
}
