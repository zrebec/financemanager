import { createExportFile } from './app/export-file';
import { mountApp } from './app/mount';
import { detectPlatform, registerServiceWorker } from './app/pwa';
import { createThemeHost } from './app/theme';
import { createIndexedDbBackend, createLocalStorageBackend, createPersistence } from './storage/index';
import type { KeyValueBackend } from './storage/index';

// Adresa súboru sa uvoľní až po chvíli: prehliadač ho číta až po kliknutí na odkaz.
const REVOKE_AFTER_MS = 60_000;

function browserBackends(): KeyValueBackend[] {
  const backends = [createLocalStorageBackend(window.localStorage)];
  // Bez IndexedDB beží appka iba nad localStorage (6.4).
  if (typeof indexedDB !== 'undefined') backends.push(createIndexedDbBackend(indexedDB));
  return backends;
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}

// Zdieľanie aj jeho kontrola chýbajú napr. vo Firefoxe na počítači: vtedy ostane stiahnutie (9.2).
const exportFile = createExportFile({
  canShare: typeof navigator.canShare === 'function' ? (data) => navigator.canShare(data) : undefined,
  share: typeof navigator.share === 'function' ? (data) => navigator.share(data) : undefined,
  download,
});

// V dev serveri by service worker podával staré súbory; registruje sa iba produkčný build (10.2).
const updates = import.meta.env.PROD && 'serviceWorker' in navigator
  ? registerServiceWorker(navigator.serviceWorker, () => window.location.reload())
  : undefined;

const root = document.getElementById('app');
if (root === null) throw new Error('Chýba prvok #app.');

void mountApp(root, {
  now: () => new Date(),
  newId: () => crypto.randomUUID(),
  persistence: createPersistence(browserBackends()),
  localStorage: window.localStorage,
  storageManager: 'storage' in navigator ? navigator.storage : null,
  exportFile,
  appVersion: __APP_VERSION__,
  platform: detectPlatform(window),
  updates,
  theme: createThemeHost(window),
});
