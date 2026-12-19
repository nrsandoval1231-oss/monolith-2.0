interface LegacyDraft {
  originalText: string;
  capturedAt: string;
  idempotencyKey: string;
  pending: boolean;
}
const key = (owner: string) => `monolith:v1:draft:${owner}`;
function decode(raw: string | null): LegacyDraft | null {
  try {
    const value = JSON.parse(raw ?? "null");
    if (
      value &&
      typeof value.originalText === "string" &&
      typeof value.capturedAt === "string" &&
      typeof value.idempotencyKey === "string" &&
      typeof value.pending === "boolean"
    )
      return value;
  } catch {
    /* Ignore malformed browser storage. */
  }
  return null;
}
/** Read a draft left by the earlier capture composer during a notebook upgrade. */
export function loadDraft(owner: string): LegacyDraft | null {
  for (const getStorage of [() => sessionStorage, () => localStorage]) {
    try {
      const draft = decode(getStorage().getItem(key(owner)));
      if (draft) return draft;
    } catch {
      /* Try the other storage when one is denied. */
    }
  }
  return null;
}
export function clearDraft(owner: string, idempotencyKey: string) {
  // Only remove the confirmed submission, never another tab's newer draft.
  for (const getStorage of [() => sessionStorage, () => localStorage]) {
    try {
      const storage = getStorage();
      if (
        decode(storage.getItem(key(owner)))?.idempotencyKey === idempotencyKey
      )
        storage.removeItem(key(owner));
    } catch {
      /* Storage may be disabled. */
    }
  }
}
