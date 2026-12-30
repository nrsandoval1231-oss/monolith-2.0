import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type RefObject,
} from "react";
import type { Capture, CaptureList, CreateCapture } from "@monolith/contracts";
import {
  readConversations,
  type Provider,
  type Conversation,
} from "./conversation-import";
import { api } from "./api";
import "./connections.css";

const providers = {
  ChatGPT: {
    chat: "https://chatgpt.com/",
    guide:
      "https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data",
  },
  Claude: {
    chat: "https://claude.ai/new",
    guide:
      "https://support.claude.com/en/articles/9450526-export-your-claude-data",
  },
  Gemini: {
    chat: "https://gemini.google.com/app",
    guide: "https://support.google.com/gemini/answer/16920332?hl=en",
  },
};
type Plan = {
  available: boolean;
  connected?: boolean;
  sharing: boolean;
  account?: string;
  connection?: string;
  revocationPending?: boolean;
};
type Model = { slug: string; displayName: string };
const route = "/api/connections/chatgpt";
const command = <T,>(body: object, signal?: AbortSignal) =>
  api<T>(route, { method: "POST", body: JSON.stringify(body), signal }, 195000);
type Props = {
  guard: RefObject<(() => boolean) | null>;
  onSources: () => void;
  onImported: (id: string) => void;
  revision: number;
};

export default function Connections({
  guard,
  onSources,
  onImported,
  revision,
}: Props) {
  const [provider, choose] = useState<Provider>("ChatGPT");
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{
    id: number;
    text: string;
    revision: number;
  } | null>(null);
  const safeAnswer = answer?.revision === revision ? answer.text : "";
  useEffect(() => {
    if (answer?.text && answer.revision !== revision)
      setAnswer({ ...answer, text: "" });
  }, [answer, revision]);
  return (
    <div className="connections">
      <div className="connections-lead">
        <h3>
          One memory.
          <br />
          Every AI.
        </h3>
        <div role="group" aria-label="Chat app">
          {(Object.keys(providers) as Provider[]).map((name) => (
            <button
              key={name}
              disabled={busy}
              aria-pressed={provider === name}
              onClick={() => {
                if (provider !== name && guard.current?.() !== false) {
                  choose(name);
                  setAnswer(null);
                }
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="connection-tabs">
        <button
          disabled={busy}
          aria-pressed={!importing}
          onClick={() => setImporting(false)}
        >
          Ask with notes
        </button>
        <button
          disabled={busy}
          aria-pressed={importing}
          onClick={() => setImporting(true)}
        >
          Import a chat
        </button>
      </div>
      <div hidden={importing}>
        <Ask
          key={provider}
          {...{ provider, revision, setBusy }}
          onSave={(text) => {
            if (guard.current?.() === false) return;
            setAnswer((previous) => ({
              id: (previous?.id ?? 0) + 1,
              text,
              revision,
            }));
            setImporting(true);
          }}
        />
      </div>
      <div hidden={!importing}>
        <ImportChat
          guard={guard}
          key={provider + (answer?.id ?? 0)}
          {...{ provider, onImported, setBusy }}
          initial={safeAnswer}
        />
      </div>
      <button
        className="text-button"
        disabled={busy}
        onClick={() => {
          if (guard.current?.() !== false) onSources();
        }}
      >
        Sources · GitHub
      </button>
    </div>
  );
}

const bodyOf = (c: Capture) => c.currentText ?? c.originalText;
function NotePicker({
  selected,
  change,
}: {
  selected: Capture[];
  change: (notes: Capture[]) => void;
}) {
  const [query, search] = useState("");
  const [matches, setMatches] = useState<Capture[]>([]);
  const [message, status] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setMatches([]);
    status("Finding notes…");
    const timer = setTimeout(() => {
      void api<CaptureList>(
        "/api/captures?" + new URLSearchParams({ q: query.trim() }),
        { signal: controller.signal },
      )
        .then(({ captures }) => {
          if (controller.signal.aborted) return;
          setMatches(captures);
          status(captures.length ? "" : "No matching notes.");
        })
        .catch(() => {
          if (!controller.signal.aborted)
            status("Couldn’t load notes. Try another search.");
        });
    }, 180);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query]);
  return (
    <div className="note-selector">
      <input
        type="search"
        placeholder="Find a memory…"
        aria-label="Find notes to share"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {message && <p role="status">{message}</p>}
      {matches.map((item) => {
        const checked = selected.some((n) => n.id === item.id);
        return (
          <label key={item.id}>
            <input
              type="checkbox"
              checked={checked}
              onChange={() =>
                change(
                  checked
                    ? selected.filter((n) => n.id !== item.id)
                    : [...selected, item],
                )
              }
            />
            <span>{item.title || bodyOf(item)}</span>
          </label>
        );
      })}
    </div>
  );
}
function Ask({
  provider,
  revision,
  onSave,
  setBusy,
}: {
  provider: Provider;
  revision: number;
  onSave: (text: string) => void;
  setBusy: (v: boolean) => void;
}) {
  const [plan, setPlan] = useState<Plan>();
  const [models, setModels] = useState<Model[]>([]);
  const [model, setModel] = useState("");
  const [question, edit] = useState("");
  const [selected, select] = useState<Capture[]>([]);
  const [picking, pick] = useState(false);
  const [review, preview] = useState("");
  const [manual, setManual] = useState(false);
  const [answer, respond] = useState("");
  const [message, status] = useState("");
  const [pending, wait] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const request = new AbortController();
    if (provider === "ChatGPT")
      void api<Plan>(route, { signal: request.signal })
        .then(setPlan)
        .catch(() => {});
    return () => {
      request.abort();
      active.current?.abort();
    };
  }, [provider]);
  useEffect(() => {
    active.current?.abort();
    select([]);
    preview("");
    pick(false);
    respond("");
    status("");
  }, [revision]);
  async function run(
    label: string,
    operation: (signal: AbortSignal) => Promise<void>,
  ) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    wait(label);
    status("");
    try {
      await operation(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) status((e as Error).message);
    } finally {
      active.current = null;
      setBusy(false);
      wait("");
    }
  }
  const loadModels = () =>
    run("Loading models…", async (signal) => {
      const result = await command<{ models: Model[] }>(
        { action: "models" },
        signal,
      );
      setModels(result.models);
      setModel(result.models[0]?.slug ?? "");
      if (!result.models.length) status("No models available on this plan.");
    });
  const connect = (action: "connect" | "disconnect") =>
    run(
      action === "connect"
        ? "Complete sign-in in the browser on your Windows PC…"
        : "Disconnecting…",
      async (signal) => {
        const next = await command<Plan>(
          action === "connect" ? { action, personalUse: true } : { action },
          signal,
        );
        setPlan(next);
        setModels([]);
        setModel("");
        if (next.revocationPending)
          status(
            "Disconnected on this PC. Remove Monolith in ChatGPT Settings to finish disconnecting.",
          );
        if (action === "connect" && !next.sharing)
          status(
            "ChatGPT plan sharing is off. You can still copy your question.",
          );
      },
    );
  async function latest(signal: AbortSignal) {
    try {
      const notes = await Promise.all(
        selected.map(
          async (n) =>
            (
              await api<{ capture: Capture }>(
                "/api/captures/" + encodeURIComponent(n.id),
                { signal, retryRead: false },
              )
            ).capture,
        ),
      );
      signal.throwIfAborted();
      if (
        !review ||
        notes.every(
          (c, i) =>
            c.id === selected[i].id &&
            c.noteVersion === selected[i].noteVersion &&
            bodyOf(c) === bodyOf(selected[i]),
        )
      )
        return notes;
    } catch {
      signal.throwIfAborted();
    }
    select([]);
    preview("");
    respond("");
    throw new Error(
      "A note changed or could not be verified. Choose your notes and review the message again.",
    );
  }
  const prepare = () =>
    run("Checking selected notes…", async (signal) => {
      const notes = await latest(signal);
      select(notes);
      signal.throwIfAborted();
      setManual(false);
      preview(
        [
          question.trim(),
          ...notes.map(
            (capture, i) => "Note " + (i + 1) + "\n" + bodyOf(capture),
          ),
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
      pick(false);
      respond("");
    });
  const ask = () =>
    run("Waiting for ChatGPT…", async (signal) => {
      await latest(signal);
      signal.throwIfAborted();
      const result = await command<{ text: string }>(
        { action: "ask", model, prompt: review, connection: plan?.connection },
        signal,
      );
      respond(result.text);
    });
  const copy = () =>
    run("Checking selected notes…", async (signal) => {
      await latest(signal);
      signal.throwIfAborted();
      try {
        await navigator.clipboard.writeText(review);
        setManual(true);
        window.open(providers[provider].chat, "_blank", "noopener,noreferrer");
        status("Copied. Paste into " + provider + " and send when ready.");
      } catch {
        setManual(true);
        status(
          "Clipboard unavailable. Select and copy the text above before opening " +
            provider +
            ".",
        );
      }
    });
  return (
    <fieldset disabled={!!pending}>
      {plan?.available && (
        <div className="plan-controls">
          {plan.sharing ? (
            <>
              <span>
                Using ChatGPT plan {plan.account && "· " + plan.account}
              </span>
              <a
                href="https://chatgpt.com/settings/usage"
                target="_blank"
                rel="noreferrer"
              >
                Manage usage
              </a>
            </>
          ) : (
            <>
              <button
                className="primary-button"
                onClick={() => connect("connect")}
              >
                Sign in with ChatGPT
              </button>
              <span>
                Use an eligible plan here for personal, noncommercial projects.
              </span>
            </>
          )}
          {plan.connected && (
            <button onClick={() => connect("disconnect")}>Disconnect</button>
          )}
        </div>
      )}
      {!review ? (
        <>
          <textarea
            aria-label="Question"
            placeholder={"Ask " + provider + " about your notes…"}
            value={question}
            onChange={(e) => edit(e.target.value)}
          />
          {selected.map((c) => (
            <button
              key={c.id}
              className="chosen-note"
              onClick={() => select(selected.filter((n) => n !== c))}
            >
              <span>{c.title || bodyOf(c)}</span> ×
            </button>
          ))}
          <div className="connection-actions">
            <button aria-expanded={picking} onClick={() => pick(!picking)}>
              {picking ? "Done" : "＋ Choose notes"}
            </button>
            <button
              className="primary-button"
              disabled={!question.trim() && !selected.length}
              onClick={prepare}
            >
              Review message
            </button>
          </div>
          {picking && <NotePicker selected={selected} change={select} />}
          <p className="small-note">
            {plan?.sharing
              ? "Only the message you approve goes to ChatGPT. Your normal notebook settings stay the same."
              : "Use your subscription by pasting the reviewed message into " +
                provider +
                ". No automatic access to your notebook."}
          </p>
        </>
      ) : (
        <>
          <textarea
            readOnly
            aria-label="Message to share"
            value={review}
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="connection-actions">
            <button
              onClick={() => {
                preview("");
                status("");
                respond("");
              }}
            >
              Edit
            </button>
            <a
              className={plan?.sharing ? "" : "primary-button"}
              target="_blank"
              rel="noreferrer"
              href={providers[provider].chat}
              onClick={(e) => {
                if (manual) return;
                e.preventDefault();
                void copy();
              }}
            >
              {manual ? "Open" : "Copy & open"} {provider} ↗
            </a>
          </div>
          <p className="small-note">
            Paste into the chat to share. The message will stay on your
            clipboard until replaced.
          </p>
          {plan?.sharing && (
            <div className="connection-actions">
              {models.length ? (
                <>
                  <select
                    aria-label="ChatGPT model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  >
                    {models.map((m) => (
                      <option key={m.slug} value={m.slug}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                  <button
                    className="primary-button"
                    disabled={!model || review.length > 32000}
                    onClick={ask}
                  >
                    Send to ChatGPT
                  </button>
                </>
              ) : (
                <button className="primary-button" onClick={loadModels}>
                  Choose a model to ask here
                </button>
              )}
              {review.length > 32000 && (
                <p>Shorten your message to 32,000 characters to ask here.</p>
              )}
            </div>
          )}
          {answer && (
            <>
              <p className="chat-answer">{answer}</p>
              <button
                className="text-button"
                onClick={() =>
                  onSave("ChatGPT\n\nYou: " + review + "\n\nChatGPT: " + answer)
                }
              >
                Review as a note
              </button>
            </>
          )}
        </>
      )}
      {(message || pending) && <p role="status">{pending || message}</p>}
    </fieldset>
  );
}

function ImportChat({
  guard,
  provider,
  initial,
  onImported,
  setBusy,
}: {
  provider: Provider;
  guard: Props["guard"];
  initial: string;
  onImported: Props["onImported"];
  setBusy: (v: boolean) => void;
}) {
  const [chats, setChats] = useState<Conversation[]>([]);
  const [chosen, choose] = useState(-1);
  const [text, edit] = useState(initial);
  const [message, status] = useState("");
  const [pending, wait] = useState(false);
  const retry = useRef<CreateCapture | null>(null);
  const previousAnswer = useRef(initial);
  useLayoutEffect(() => {
    // A source revision invalidates a generated response. Keep any manual
    // edits as an unsaved, local draft until explicitly discarded or saved.
    if (previousAnswer.current && !initial && chosen === -1 && text) {
      if (text === previousAnswer.current) {
        edit("");
        status("Your notebook changed. Review the sources again.");
      } else {
        status("Your notebook changed. Check this draft before saving.");
      }
    }
    previousAnswer.current = initial;
  }, [initial, chosen, text]);
  const dirty = text !== "" && text !== (chats[chosen]?.text ?? initial);
  function canDiscard() {
    return (
      !pending &&
      (!dirty || window.confirm("Discard your unsaved conversation edits?"))
    );
  }
  useLayoutEffect(() => {
    guard.current = canDiscard;
    const warn = (event: BeforeUnloadEvent) => {
      if (pending || dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      guard.current = null;
      window.removeEventListener("beforeunload", warn);
    };
  }, [pending, dirty, guard]);
  function loading(v: boolean) {
    wait(v);
    setBusy(v);
  }
  async function load(file: File) {
    loading(true);
    status("Reading on this device…");
    try {
      const results = await readConversations(file, provider);
      setChats(results);
      choose(results.length === 1 ? 0 : -1);
      if (results.length) edit(results.length === 1 ? results[0].text : "");
      status(
        results.length
          ? ""
          : "No readable " +
              provider +
              " chats. Try pasting the conversation instead.",
      );
    } catch {
      status(
        "Couldn’t read this export. Choose an extracted JSON or text file under 32 MB, or paste a chat.",
      );
    } finally {
      loading(false);
    }
  }
  async function save() {
    loading(true);
    status("Saving…");
    try {
      if (retry.current?.originalText !== text)
        retry.current = {
          originalText: text,
          capturedAt: new Date().toISOString(),
          idempotencyKey: crypto.randomUUID(),
        };
      const { capture } = await api<{ capture: Capture }>("/api/captures", {
        method: "POST",
        body: JSON.stringify(retry.current),
      });
      retry.current = null;
      edit("");
      choose(-1);
      status("Saved to your notebook.");
      onImported(capture.id);
    } catch (e) {
      status((e as Error).message);
    } finally {
      loading(false);
    }
  }
  return (
    <fieldset disabled={pending}>
      <div className="connection-actions">
        <label className="import-file">
          Choose export
          <input
            aria-label="Choose export"
            type="file"
            accept=".zip,.json,.txt,.md"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file && canDiscard()) void load(file);
            }}
          />
        </label>
        <a href={providers[provider].guide} target="_blank" rel="noreferrer">
          Export help ↗
        </a>
      </div>
      <p className="small-note">
        Open a ZIP, JSON or text file up to 32 MB on this device.{" "}
        {provider === "Gemini"
          ? "Takeout JSON imports prompts only. Paste the chat to include replies."
          : "Only visible conversation text is included."}
      </p>
      {chats.length > 0 && (
        <select
          aria-label="Conversation"
          value={chosen}
          onChange={(e) => {
            if (!canDiscard()) return;
            const i = Number(e.target.value);
            choose(i);
            edit(chats[i].text);
            status("");
          }}
        >
          <option disabled value={-1}>
            Choose a conversation
          </option>
          {chats.map((c, i) => (
            <option value={i} key={i}>
              {c.title}
            </option>
          ))}
        </select>
      )}
      <textarea
        aria-label="Conversation to save"
        placeholder="Paste a conversation or edit an imported chat…"
        value={text}
        onChange={(e) => {
          status("");
          edit(e.target.value);
        }}
      />
      <div className="connection-actions">
        <span>{text.length.toLocaleString()} / 10,000</span>
        <button
          className="primary-button"
          disabled={!text.trim() || text.length > 10000}
          onClick={save}
        >
          Save as note
        </button>
      </div>
      <p className="small-note">
        Saved chats follow your usual notebook settings, including any enabled
        AI processing.
      </p>
      {message && <p role="status">{message}</p>}
    </fieldset>
  );
}
