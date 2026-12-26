import { useEffect, useRef, useState } from "react";
import type {
  CollectionList,
  NoteCollection,
  NoteOrganization,
} from "@monolith/contracts";
import {
  ApiError,
  readCollections,
  readOrganization,
  renameCollection,
  saveOrganization,
} from "./api";

const collectionNames = {
  person: "People",
  project: "Projects",
  topic: "Topics",
  date: "Dates",
} satisfies Record<NoteCollection["kind"], string>;

const statusText = {
  disabled: "Automatic organization is off.",
  waiting: "Waiting to organize this note.",
  processing: "Organizing this note…",
  retrying: "Automatic organization will retry.",
  failed: "Automatic organization failed. Review processing for this note.",
  ready: "",
  unavailable: "Automatic organization is unavailable.",
} satisfies Record<NoteOrganization["status"], string>;

const identityOf = (organization: NoteOrganization) =>
  JSON.stringify([organization.title, organization.collections]);

export function NoteOrganizationPanel({
  captureId,
  noteVersion,
  revision,
  hasUnsavedText,
  onChanged,
}: {
  captureId: string;
  noteVersion: number;
  revision: number;
  hasUnsavedText: boolean;
  onChanged: () => void;
}) {
  const [organization, setOrganization] = useState<NoteOrganization | null>(
    null,
  );
  const [loadingError, setLoadingError] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const [titleDraft, setTitleDraft] = useState<string>();
  const [tagsDraft, setTagsDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [pollsPaused, setPollsPaused] = useState(false);
  const [reload, setReload] = useState(0);
  const [renaming, setRenaming] = useState<{ id: string; name: string }>();
  // Loaded when the owner asks to add this note to a collection.
  const [choices, setChoices] = useState<NoteCollection[]>();
  const [choice, setChoice] = useState("");
  const active = useRef(false);
  const writing = useRef(false);
  const readGeneration = useRef(0);
  const latestVersion = useRef(noteVersion);
  const observedOrganization = useRef(JSON.stringify([null, []]));
  const onChange = useRef(onChanged);
  onChange.current = onChanged;
  latestVersion.current = noteVersion;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    let polls = 0;
    setPollsPaused(false);
    async function load() {
      if (writing.current) return;
      const generation = ++readGeneration.current;
      const isCurrent = () => alive && generation === readGeneration.current;
      try {
        const { organization: next } = await readOrganization(captureId);
        if (!isCurrent()) return;
        setLoadingError(false);
        setOrganization(next);
        if (next.noteVersion !== noteVersion) return;
        const identity = identityOf(next);
        if (observedOrganization.current !== identity) {
          observedOrganization.current = identity;
          onChange.current();
        }
        if (["waiting", "processing", "retrying"].includes(next.status)) {
          if (++polls < 20) timer = window.setTimeout(() => void load(), 2500);
          else setPollsPaused(true);
        }
      } catch {
        if (isCurrent()) setLoadingError(true);
      }
    }
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [captureId, noteVersion, revision, reload]);

  async function change(
    changes: Parameters<typeof saveOrganization>[2],
    acknowledged?: () => void,
  ) {
    if (
      !organization ||
      organization.noteVersion !== latestVersion.current ||
      hasUnsavedText ||
      writing.current
    )
      return;
    writing.current = true;
    ++readGeneration.current;
    setBusy(true);
    setSaveError("");
    setNotice("");
    try {
      const { organization: next } = await saveOrganization(
        captureId,
        organization,
        changes,
      );
      if (active.current) {
        if (next.noteVersion === latestVersion.current) {
          setOrganization(next);
          observedOrganization.current = identityOf(next);
        }
        acknowledged?.();
        setNotice("Organization changes saved.");
        onChange.current();
      }
    } catch (error) {
      if (active.current)
        setSaveError(
          error instanceof ApiError && error.status === 409
            ? "Organization changed elsewhere. Review the latest details and try again."
            : "Could not confirm the organization change. Try again.",
        );
    } finally {
      writing.current = false;
      if (active.current) {
        setBusy(false);
        setReload((count) => count + 1);
      }
    }
  }

  async function rename(id: string, name: string | null) {
    if (writing.current) return;
    writing.current = true;
    ++readGeneration.current;
    setBusy(true);
    setSaveError("");
    setNotice("");
    try {
      await renameCollection(id, name);
      if (active.current) {
        setRenaming(undefined);
        if (choices) void loadChoices();
        setNotice("Collection name saved.");
        onChange.current();
      }
    } catch {
      if (active.current)
        setSaveError("Could not confirm the collection name. Try again.");
    } finally {
      writing.current = false;
      if (active.current) {
        setBusy(false);
        setReload((count) => count + 1);
      }
    }
  }

  async function loadChoices() {
    try {
      const all: NoteCollection[] = [];
      let cursor: string | undefined;
      // Bounded: ten pages is 300 collections.
      for (let page = 0; page < 10; page++) {
        const result = await readCollections(cursor);
        all.push(...result.collections);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      if (active.current) setChoices(all);
    } catch {
      if (active.current) setSaveError("Collections could not be loaded.");
    }
  }

  const current =
    organization?.noteVersion === noteVersion ? organization : null;
  const cannotEdit = busy || hasUnsavedText || loadingError;
  const status = loadingError
    ? "Organization could not be loaded."
    : current
      ? statusText[current.status]
      : organization
        ? "Reopen the latest saved version to manage organization."
        : "";
  const titleValue = titleDraft ?? current?.title ?? "";
  const available = (choices ?? []).filter(
    ({ id, kind }) =>
      kind !== "date" &&
      !current?.collections.some((collection) => collection.id === id),
  );

  return (
    <section className="note-organization" aria-label="Note organization">
      {status && (
        <p className="small-note" aria-live="polite">
          {status}
        </p>
      )}
      {(loadingError || pollsPaused) && (
        <button
          className="text-button"
          onClick={() => setReload((count) => count + 1)}
        >
          Reload organization
        </button>
      )}
      {current && (
        <>
          {current.title && (
            <p className="organization-title">{current.title}</p>
          )}
          {current.tags.length > 0 && (
            <ul className="organization-tags" aria-label="Tags">
              {current.tags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
          )}
          {current.collections.length > 0 && (
            <ul className="note-collections" aria-label="Note collections">
              {current.collections.map((collection) => {
                const excluded = current.overrides.excludedCollections;
                const hidden = excluded.includes(collection.id);
                return (
                  <li key={collection.id}>
                    <span>
                      {collection.label}{" "}
                      <small>
                        · {collectionNames[collection.kind]}
                        {hidden ? " · Hidden" : ""}
                      </small>
                    </span>
                    {collection.kind !== "date" && !hidden && (
                      <button
                        className="text-button"
                        disabled={cannotEdit}
                        aria-label={`Rename ${collection.label} collection`}
                        aria-expanded={renaming?.id === collection.id}
                        onClick={() =>
                          setRenaming(
                            renaming?.id === collection.id
                              ? undefined
                              : { id: collection.id, name: collection.label },
                          )
                        }
                      >
                        Rename
                      </button>
                    )}
                    <button
                      className="text-button"
                      disabled={cannotEdit}
                      aria-label={`${hidden ? "Restore" : "Hide"} ${collection.label} collection`}
                      onClick={() =>
                        void change({
                          excludedCollections: hidden
                            ? excluded.filter((id) => id !== collection.id)
                            : [...excluded, collection.id],
                        })
                      }
                    >
                      {hidden ? "Restore" : "Hide"}
                    </button>
                    {renaming?.id === collection.id && !hidden && (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (renaming.name.trim())
                            void rename(collection.id, renaming.name.trim());
                        }}
                      >
                        <label>
                          Collection name
                          <input
                            value={renaming.name}
                            maxLength={64}
                            disabled={busy}
                            onChange={(event) =>
                              setRenaming({
                                id: collection.id,
                                name: event.target.value,
                              })
                            }
                          />
                        </label>
                        <p className="small-note">
                          Renames this collection for every note in it.
                        </p>
                        <div className="organization-actions">
                          <button
                            className="text-button"
                            disabled={cannotEdit || !renaming.name.trim()}
                          >
                            Save name
                          </button>
                          {collection.renamed && (
                            <button
                              type="button"
                              className="text-button"
                              disabled={cannotEdit}
                              onClick={() => void rename(collection.id, null)}
                            >
                              Use automatic name
                            </button>
                          )}
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => setRenaming(undefined)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <details
            onToggle={(event) => {
              if (event.currentTarget.open) void loadChoices();
            }}
          >
            <summary>Add to a collection</summary>
            {choices && !available.length ? (
              <p className="small-note">No other collections yet.</p>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (choice)
                    void change({ addCollection: choice }, () => setChoice(""));
                }}
              >
                <label>
                  Collection to add
                  <select
                    value={choice}
                    disabled={busy || !choices}
                    onChange={(event) => setChoice(event.target.value)}
                  >
                    <option value="">Choose a collection</option>
                    {available.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label} · {collectionNames[item.kind]}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="text-button"
                  disabled={cannotEdit || !choice}
                >
                  Add
                </button>
              </form>
            )}
          </details>
          <details>
            <summary>Edit title and tags</summary>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (titleValue.trim())
                  void change({ title: titleValue.trim() }, () =>
                    setTitleDraft(undefined),
                  );
              }}
            >
              <label>
                Note title
                <input
                  value={titleValue}
                  maxLength={120}
                  disabled={busy}
                  onChange={(event) => setTitleDraft(event.target.value)}
                />
              </label>
              <div className="organization-actions">
                <button
                  className="text-button"
                  disabled={cannotEdit || !titleValue.trim()}
                >
                  Save title
                </button>
                {current.overrides.title !== null && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={cannotEdit}
                    onClick={() =>
                      void change({ title: null }, () =>
                        setTitleDraft(undefined),
                      )
                    }
                  >
                    Use automatic title
                  </button>
                )}
              </div>
            </form>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const value = String(
                  new FormData(event.currentTarget).get("tags") ?? "",
                );
                const tags = value
                  .split(/\r?\n/u)
                  .map((tag) => tag.trim())
                  .filter(Boolean);
                if (tags.length > 5 || tags.some((tag) => tag.length > 48)) {
                  setSaveError(
                    "Use up to five tags, with 48 characters or fewer per tag.",
                  );
                  return;
                }
                void change({ tags }, () => setTagsDraft(undefined));
              }}
            >
              <label>
                Note tags
                <textarea
                  name="tags"
                  maxLength={250}
                  rows={3}
                  disabled={busy}
                  value={tagsDraft ?? current.tags.join("\n")}
                  onChange={(event) => setTagsDraft(event.target.value)}
                />
              </label>
              <p className="small-note">
                Enter up to five tags, one per line. Leave blank to hide
                automatic tags.
              </p>
              <div className="organization-actions">
                <button className="text-button" disabled={cannotEdit}>
                  Save tags
                </button>
                {current.overrides.tags !== null && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={cannotEdit}
                    onClick={() =>
                      void change({ tags: null }, () => setTagsDraft(undefined))
                    }
                  >
                    Use automatic tags
                  </button>
                )}
              </div>
            </form>
          </details>
        </>
      )}
      {saveError && (
        <p className="error" role="alert">
          {saveError}
        </p>
      )}
      {notice && (
        <p className="small-note" aria-live="polite">
          {notice}
        </p>
      )}
    </section>
  );
}

type CatalogCollection = CollectionList["collections"][number];

export function CollectionFilter({
  value,
  onChange,
  revision,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  revision: number;
}) {
  const [collections, setCollections] = useState<CatalogCollection[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const sequence = useRef(0);
  async function load(cursor?: string) {
    const request = ++sequence.current;
    setLoading(true);
    setError(false);
    try {
      const result = await readCollections(cursor);
      if (request === sequence.current) {
        setCollections((current) =>
          cursor ? [...current, ...result.collections] : result.collections,
        );
        setNextCursor(result.nextCursor);
      }
    } catch {
      if (request === sequence.current) setError(true);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      ++sequence.current;
    };
  }, [revision]);
  if (!collections.length && !error && !value) return null;
  return (
    <div className="collection-filter">
      {(collections.length > 0 || value) && (
        <>
          <label htmlFor="note-collection-filter">Collection</label>
          <select
            id="note-collection-filter"
            value={value ?? ""}
            onChange={(event) => onChange(event.target.value || null)}
          >
            <option value="">All collections</option>
            {value && !collections.some(({ id }) => id === value) && (
              <option value={value}>Selected collection</option>
            )}
            {Object.entries(collectionNames).map(([kind, label]) => {
              const items = collections.filter(
                (collection) => collection.kind === kind,
              );
              return (
                items.length > 0 && (
                  <optgroup key={kind} label={label}>
                    {items.map((item) => (
                      <option value={item.id} key={item.id}>
                        {item.label}
                        {item.context ? ` · ${item.context}` : ""} (
                        {item.noteCount})
                      </option>
                    ))}
                  </optgroup>
                )
              );
            })}
          </select>
        </>
      )}
      {error && (
        <button className="text-button" onClick={() => void load()}>
          Retry loading collections
        </button>
      )}
      {nextCursor && (
        <button
          className="text-button"
          disabled={loading}
          onClick={() => void load(nextCursor)}
        >
          More collections
        </button>
      )}
    </div>
  );
}
