import { requestPersistence } from '../storage/index';
import type { PersistStatus } from '../storage/index';

type Manager = Pick<StorageManager, 'persist' | 'persisted'> | null | undefined;

// Žiadosť o trvalé úložisko (9.4). Prvá sa pošle hneď; výsledok sa ukáže, keď príde.
export interface StorageProtection {
  // Výsledok poslednej dobehnutej žiadosti; null, kým prvá nedobehne.
  status(): PersistStatus | null;
  // Požiada znova, ak úložisko ešte nie je chránené.
  retry(): void;
}

export function protectStorage(manager: Manager, onStatus: () => void): StorageProtection {
  let status: PersistStatus | null = null;

  function track(request: Promise<PersistStatus>): Promise<PersistStatus> {
    void request.then((result) => {
      status = result;
      onStatus();
    });
    return request;
  }

  let request = track(requestPersistence(manager));
  return {
    status: () => status,
    // Nová žiadosť čaká na predchádzajúcu, takže výsledky prídu v poradí.
    retry: () => {
      request = track(request.then((result) => (result === 'persisted' ? result : requestPersistence(manager))));
    },
  };
}
