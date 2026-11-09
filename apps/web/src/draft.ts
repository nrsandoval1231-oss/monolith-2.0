export interface Draft {
  originalText: string;
  capturedAt: string;
  idempotencyKey: string;
  pending: boolean;
}
const key = (owner: string) => `monolith:v1:draft:${owner}`;
export function newDraft(): Draft {
  return {
    originalText: "",
    capturedAt: "",
    idempotencyKey: crypto.randomUUID(),
    pending: false,
  };
}
function decode(raw: string | null): Draft | null {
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
export function loadDraft(owner: string): Draft {
  // Each tab keeps its own working draft across reloads. Local storage is the
  // latest recovery copy when a tab/browser has been closed.
  for (const getStorage of [() => sessionStorage, () => localStorage]) {
    try {
      const draft = decode(getStorage().getItem(key(owner)));
      if (draft) return draft;
    } catch {
      /* Try the other storage when one is denied. */
    }
  }
  return newDraft();
}
export function editDraft(draft: Draft, originalText: string): Draft {
  if (draft.pending) return draft;
  return {
    originalText,
    capturedAt: draft.originalText
      ? draft.capturedAt
      : new Date().toISOString(),
    // No request has been sent yet. Editing a recovered draft creates a new
    // submission identity, so two tabs can develop different thoughts safely.
    idempotencyKey: crypto.randomUUID(),
    pending: false,
  };
}
export function storeDraft(owner: string, draft: Draft): boolean {
  const raw = JSON.stringify(draft);
  let sessionOk = false;
  let localOk = false;
  try {
    sessionStorage.setItem(key(owner), raw);
    sessionOk = true;
  } catch {
    /* Warn caller. */
  }
  try {
    localStorage.setItem(key(owner), raw);
    localOk = true;
  } catch {
    /* Warn caller. */
  }
  return sessionOk && localOk;
}
/** Submission key of the shared local recovery copy, or null when absent or unreadable. */
export function storedDraftKey(owner: string): string | null {
  try {
    return decode(localStorage.getItem(key(owner)))?.idempotencyKey ?? null;
  } catch {
    return null;
  }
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
