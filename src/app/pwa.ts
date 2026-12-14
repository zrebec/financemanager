export interface Platform {
  ios: boolean;            // iPhone alebo iPad
  standalone: boolean;     // appka beží z plochy
}

export interface UpdateSource {
  onReady(listener: () => void): () => void;  // listener sa zavolá, keď čaká nová verzia; vráti odpojenie
  apply(): void;                               // prepne na novú verziu
  check(): void;                               // opýta sa servera na novú verziu
}

const SW_URL = './sw.js';
const SKIP_WAITING = { type: 'SKIP_WAITING' } as const;
const IOS_DEVICES = /iPhone|iPad|iPod/;

export function registerServiceWorker(container: ServiceWorkerContainer, reload: () => void): UpdateSource {
  const listeners = new Set<() => void>();
  // Posledná ohlásená čakajúca verzia; null, kým žiadna nečaká.
  let waiting: ServiceWorker | null = null;
  let applied = false;
  let reloaded = false;

  function announce(worker: ServiceWorker): void {
    waiting = worker;
    for (const listener of listeners) listener();
  }

  // Prvá inštalácia sa neohlasuje: stránku ešte neriadi žiadny starší worker.
  function track(worker: ServiceWorker): void {
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && container.controller) announce(worker);
    });
  }

  function watch(registration: ServiceWorkerRegistration): ServiceWorkerRegistration {
    if (registration.waiting) announce(registration.waiting);
    if (registration.installing) track(registration.installing);
    registration.addEventListener('updatefound', () => {
      if (registration.installing) track(registration.installing);
    });
    return registration;
  }

  const registration = container.register(SW_URL).then(watch);
  // Bez registrácie appka beží ďalej, iba sa o novej verzii nedozvie.
  void registration.catch(() => undefined);

  // Zmena riadiaceho workera bez apply (napr. prvá inštalácia) stránku neobnovuje.
  container.addEventListener('controllerchange', () => {
    if (!applied || reloaded) return;
    reloaded = true;
    reload();
  });

  return {
    // Kto sa prihlási neskôr, dozvie sa o už čakajúcej verzii hneď.
    onReady(listener) {
      listeners.add(listener);
      if (waiting !== null) listener();
      return () => {
        listeners.delete(listener);
      };
    },
    apply() {
      if (waiting === null) return;
      applied = true;
      waiting.postMessage(SKIP_WAITING);
    },
    // Bez signálu sa kontrola potichu vzdá; skúsi sa pri ďalšom návrate do appky.
    check() {
      void registration.then((current) => current.update()).catch(() => undefined);
    },
  };
}

// jsdom matchMedia nemá.
function displayStandalone(win: Window): boolean {
  return typeof win.matchMedia === 'function' && win.matchMedia('(display-mode: standalone)').matches;
}

export function detectPlatform(win: Window): Platform {
  const nav = win.navigator;
  // iPad so systémom iPadOS sa hlási ako Mac; prezradí ho dotyková obrazovka.
  const ios = IOS_DEVICES.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  // navigator.standalone pozná iba Safari na iPhone a iPade.
  const standalone = displayStandalone(win) || ('standalone' in nav && nav.standalone === true);
  return { ios, standalone };
}
