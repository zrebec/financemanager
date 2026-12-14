import type { AppState } from '../core/index';
import type { Persistence, SaveResult } from '../storage/index';

export interface Store {
  getState(): AppState;
  dispatch(transition: (state: AppState) => AppState): void;
  replaceState(next: AppState, options?: { persist?: boolean }): void;
  subscribe(listener: (state: AppState) => void): () => void;
  onSaveResult(listener: (result: SaveResult) => void): () => void;
  whenIdle(): Promise<void>;
}

function listenerSet<T>(): {
  add(listener: (value: T) => void): () => void;
  emit(value: T): void;
} {
  const listeners = new Set<(value: T) => void>();
  return {
    add(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(value) {
      for (const listener of [...listeners]) listener(value);
    },
  };
}

export function createStore(initial: AppState, persistence: Persistence): Store {
  let state = initial;
  const stateListeners = listenerSet<AppState>();
  const saveListeners = listenerSet<SaveResult>();
  const saving = new Set<Promise<void>>();

  function startSave(next: AppState): void {
    const task = persistence.save(next).then((result) => saveListeners.emit(result));
    saving.add(task);
    const settle = () => {
      saving.delete(task);
    };
    task.then(settle, settle);
  }

  // Uloženie sa spustí pred odberateľmi: keby niektorý hneď niečo zmenil, jeho uloženie pôjde až po tomto.
  function commit(next: AppState, persist: boolean): void {
    state = next;
    if (persist) startSave(next);
    stateListeners.emit(next);
  }

  return {
    getState: () => state,
    dispatch(transition) {
      const next = transition(state);
      if (next === state) return;
      commit({ ...next, rev: state.rev + 1 }, true);
    },
    replaceState(next, options) {
      commit(next, options?.persist ?? true);
    },
    subscribe: (listener) => stateListeners.add(listener),
    onSaveResult: (listener) => saveListeners.add(listener),
    async whenIdle() {
      while (saving.size > 0) await Promise.all(saving);
    },
  };
}
