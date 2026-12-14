import type { Platform } from './pwa';

// Rada k inštalácii na plochu (10.3): prompt = odložená výzva prehliadača (Chrome, Android), ios = návod pre Safari.
export type InstallHint = 'prompt' | 'ios';

export const INSTALL_TEXTS: Record<InstallHint, string> = {
  prompt: 'Pridaj si appku na plochu. Dáta budú lepšie chránené.',
  ios: 'Pridaj si appku na plochu: Zdieľať → Pridať na plochu. Sprav to ako prvé, '
    + 'dáta zadané v Safari sa do appky na ploche neprenesú.',
};

export function installHint(platform: Platform, canPrompt: boolean): InstallHint | null {
  if (platform.standalone) return null;
  if (canPrompt) return 'prompt';
  return platform.ios ? 'ios' : null;
}

// Udalosť beforeinstallprompt; v typoch DOM chýba.
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

function isInstallPromptEvent(event: Event): event is InstallPromptEvent {
  return 'prompt' in event && typeof event.prompt === 'function';
}

export interface InstallPrompt {
  // Je odložená výzva, ktorú ešte možno použiť.
  available(): boolean;
  // Ukáže odloženú výzvu. Dá sa použiť iba raz, potom sa zahodí.
  prompt(): void;
  dispose(): void;
}

export function watchInstallPrompt(win: Window, onChange: () => void): InstallPrompt {
  let deferred: InstallPromptEvent | null = null;

  // Prehliadač vlastnú výzvu neukáže; appka ju ponúkne sama.
  function onBeforeInstallPrompt(event: Event): void {
    if (!isInstallPromptEvent(event)) return;
    event.preventDefault();
    deferred = event;
    onChange();
  }

  function onAppInstalled(): void {
    deferred = null;
    onChange();
  }

  win.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  win.addEventListener('appinstalled', onAppInstalled);
  return {
    available: () => deferred !== null,
    prompt() {
      const event = deferred;
      if (event === null) return;
      deferred = null;
      // prompt() sa volá synchrónne v obsluhe ťuknutia; odmietnutie výzvy nie je chyba appky.
      void Promise.resolve(event.prompt()).catch(() => undefined);
      onChange();
    },
    dispose() {
      win.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      win.removeEventListener('appinstalled', onAppInstalled);
    },
  };
}
