import { useEffect, useRef, useState } from "react";
import type {
  Correction,
  CorrectionHistory,
  CorrectionInput,
  DeletionReceipt,
} from "@monolith/contracts";
import { api, ApiError } from "./api";
interface Props {
  captureId: string;
  onDeleted: (receipt: DeletionReceipt) => void;
  onState: (busy: boolean, dirty: boolean) => void;
  onCorrected?: () => void;
  /** Changes when the note or its interpretations may have changed. */
  revision?: number;
}
export function MemoryControls({
  captureId,
  onDeleted,
  onState,
  onCorrected,
  revision,
}: Props) {
  const [versions, setVersions] = useState<Correction[]>([]),
    [nextVersion, setNextVersion] = useState<number | null>(null);
  const [text, setText] = useState(""),
    [baseline, setBaseline] = useState(""),
    [baseVersion, setBaseVersion] = useState(0);
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false),
    [confirmDelete, setConfirmDelete] = useState(false),
    [conflict, setConflict] = useState(false);
  const [attempt, setAttempt] = useState<CorrectionInput | null>(null);
  const [noteVersion, setNoteVersion] = useState<number>();
  const path = "/api/captures/" + captureId;
  const clean = useRef(true);
  clean.current = text === baseline && attempt === null;
  const latest = versions[0];
  // Answers use a correction only for the version it was made for.
  const unused = Boolean(
    latest?.text &&
    latest.noteVersion !== undefined &&
    noteVersion !== undefined &&
    latest.noteVersion !== noteVersion,
  );
  useEffect(() => {
    onState(busy, text !== baseline || attempt !== null);
  }, [busy, text, baseline, attempt, onState]);
  useEffect(() => {
    let alive = true;
    api<CorrectionHistory>(path + "/corrections")
      .then((result) => {
        if (!alive) return;
        setVersions(result.corrections);
        setNextVersion(result.nextVersion);
        setNoteVersion(result.noteVersion);
        const latest = result.corrections[0];
        setText(latest?.text ?? "");
        setBaseline(latest?.text ?? "");
        setBaseVersion(latest?.version ?? 0);
        setReady(true);
      })
      .catch((e) => {
        if (alive) setError((e as Error).message);
      });
    return () => {
      alive = false;
      onState(false, false);
    };
  }, [path, onState]);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    api<CorrectionHistory>(path + "/corrections")
      .then((result) => {
        if (!alive) return;
        setNoteVersion(result.noteVersion);
        // Unsaved words stay; a competing save is reported when they are saved.
        if (!clean.current) return;
        const latest = result.corrections[0];
        setVersions(result.corrections);
        setNextVersion(result.nextVersion);
        setText(latest?.text ?? "");
        setBaseline(latest?.text ?? "");
        setBaseVersion(latest?.version ?? 0);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [revision]);
  async function save(reuse?: CorrectionInput) {
    if (busy || !ready) return;
    setBusy(true);
    setError("");
    setNotice("");
    const input = attempt ??
      reuse ?? {
        text,
        expectedVersion: baseVersion,
        idempotencyKey: crypto.randomUUID(),
      };
    setAttempt(input);
    try {
      const { correction } = await api<{ correction: Correction }>(
        path + "/corrections",
        { method: "POST", body: JSON.stringify(input) },
      );
      setVersions((previous) => [
        correction,
        ...previous.filter((x) => x.id !== correction.id),
      ]);
      setBaseVersion(correction.version);
      setNoteVersion(correction.noteVersion);
      setBaseline(correction.text);
      setText(correction.text);
      setAttempt(null);
      setNotice("Interpretation saved.");
      onCorrected?.();
    } catch (e) {
      setError((e as Error).message);
      if (
        e instanceof ApiError &&
        [400, 404, 409, 413, 429].includes(e.status)
      ) {
        setAttempt(null);
        setConflict(e.status === 409);
      }
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const result = await api<CorrectionHistory>(path + "/corrections");
      const latest = result.corrections[0];
      setVersions(result.corrections);
      setNextVersion(result.nextVersion);
      setNoteVersion(result.noteVersion);
      setBaseVersion(latest?.version ?? 0);
      setBaseline(latest?.text ?? "");
      // Initial load never populated the editor; a conflict keeps the user's text.
      if (!ready) setText(latest?.text ?? "");
      setConflict(false);
      setReady(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function more() {
    if (nextVersion === null) return;
    setBusy(true);
    try {
      const result = await api<CorrectionHistory>(
        path + "/corrections?before=" + nextVersion,
      );
      setVersions((previous) => [...previous, ...result.corrections]);
      setNextVersion(result.nextVersion);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError("");
    try {
      onDeleted(await api<DeletionReceipt>(path, { method: "DELETE" }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="memory-controls" aria-label="Your memory, your control">
      <p className="basic-label">YOUR INTERPRETATION · WRITTEN BY YOU</p>
      <p className="small-note">
        Add context or correct your understanding. The original stays untouched.
      </p>
      {unused && (
        <div className="unused-correction">
          <p className="small-note" role="status">
            Made for an earlier version, not used in answers.
          </p>
          {text === baseline && !attempt && (
            <button
              className="text-button"
              disabled={busy || conflict}
              onClick={() =>
                void save({
                  text: latest!.text,
                  expectedVersion: latest!.version,
                  noteVersion,
                  idempotencyKey: crypto.randomUUID(),
                })
              }
            >
              Use for this version
            </button>
          )}
        </div>
      )}
      <label className="sr-only" htmlFor="interpretation">
        Your interpretation
      </label>
      <textarea
        id="interpretation"
        className="interpretation-input"
        value={text}
        maxLength={10000}
        disabled={!ready || busy}
        readOnly={attempt !== null}
        onChange={(e) => {
          setText(e.target.value);
          onState(busy, e.target.value !== baseline || attempt !== null);
          setNotice("");
        }}
        placeholder="What does this thought mean to you now?"
      />
      <div className="lifecycle-actions">
        <button
          className="primary-button"
          disabled={
            !ready || busy || conflict || (!attempt && text === baseline)
          }
          onClick={() => void save()}
        >
          {busy ? "Working…" : "Save interpretation"}
        </button>
        <button
          className="text-button"
          disabled={busy}
          onClick={() => setHistoryOpen(!historyOpen)}
        >
          Correction history
        </button>
      </div>
      {notice && (
        <p className="small-note" role="status">
          {notice}
        </p>
      )}
      {attempt && !busy && (
        <p className="small-note">
          Retry to confirm this interpretation before editing.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {(conflict || !ready) && (
        <button
          className="text-button"
          disabled={busy}
          onClick={() => void refresh()}
        >
          Review latest version
        </button>
      )}
      {historyOpen && (
        <div className="correction-history">
          <h3>Correction history</h3>
          <p className="small-note">
            Versions are kept in order. To restore an earlier interpretation,
            copy it into a new version.
          </p>
          {versions.length === 0 && (
            <p className="small-note">No interpretations yet.</p>
          )}
          <ol>
            {versions.map((version) => (
              <li key={version.id}>
                <span className="basic-label">
                  Version {version.version} · You
                </span>
                <time dateTime={version.createdAt}>
                  {new Date(version.createdAt).toLocaleString()}
                </time>
                <p>{version.text || "Interpretation cleared."}</p>
              </li>
            ))}
          </ol>
          {nextVersion !== null && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() => void more()}
            >
              Older versions
            </button>
          )}
        </div>
      )}
      <div className="delete-section">
        {confirmDelete ? (
          <div
            className="delete-confirmation"
            role="group"
            aria-label="Confirm deletion"
          >
            <h3>Let this thought go?</h3>
            <p>
              This removes the note, its revisions and interpretation history
              from active storage.
            </p>
            <p className="small-note">
              This does not erase backups or exported files. Your operator
              manages backup expiration.
            </p>
            <div className="lifecycle-actions">
              <button
                className="danger-button"
                disabled={busy}
                onClick={() => void remove()}
              >
                Delete permanently
              </button>
              <button
                autoFocus
                className="text-button"
                disabled={busy}
                onClick={() => setConfirmDelete(false)}
              >
                Keep thought
              </button>
            </div>
          </div>
        ) : (
          <button
            className="text-button delete-button"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            Delete thought
          </button>
        )}
      </div>
    </section>
  );
}
