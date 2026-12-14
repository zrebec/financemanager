export type PersistStatus = 'persisted' | 'denied' | 'unsupported';

export async function requestPersistence(
  manager: Pick<StorageManager, 'persist' | 'persisted'> | null | undefined,
): Promise<PersistStatus> {
  // Typy tvrdia, že metódy existujú; starší prehliadač ich však mať nemusí.
  if (manager === null || manager === undefined || typeof manager.persist !== 'function') return 'unsupported';
  try {
    if (typeof manager.persisted === 'function' && (await manager.persisted())) return 'persisted';
    return (await manager.persist()) ? 'persisted' : 'denied';
  } catch {
    return 'unsupported';
  }
}
