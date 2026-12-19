import type { ProcessingSource } from "@monolith/contracts";

const titleLimit = 80;
const labelLimit = 48;
type CollectionKind = "person" | "project" | "topic";
type Collection = { kind: CollectionKind; label: string; key: string };

function clean(text: string) {
  return text.normalize("NFKC").replace(/\s+/gu, " ").trim();
}

const wordCharacter = "[\\p{L}\\p{M}\\p{N}\\p{Pc}]";
const literalPattern = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function explicitContact(text: string, label: string) {
  // Only a directly attached, unambiguous email permits grouping across notes.
  // Keep the mailbox spelling exact and normalize only the domain casing.
  const pattern = new RegExp(
    `(?<!${wordCharacter})${literalPattern(label)}[ \\t]*(?:<([^<>\\s]{3,254})>|\\(([^()\\s]{3,254})\\))`,
    "giu",
  );
  const emails = new Set<string>();
  for (const match of text.matchAll(pattern)) {
    const address = match[1] ?? match[2];
    const parts =
      /^([A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*)@([A-Za-z0-9.-]+)$/.exec(
        address,
      );
    if (!parts || parts[1].length > 64) continue;
    const domain = parts[2].split(".");
    if (
      domain.length < 2 ||
      domain.some(
        (piece) =>
          !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(piece),
      )
    )
      continue;
    emails.add(`${parts[1]}@${parts[2].toLowerCase()}`);
    if (emails.size > 1) return;
  }
  return emails.values().next().value;
}

function fallbackTitle(text: string) {
  const firstLine = text
    .split(/\r\n?|\n|\u2028|\u2029/u)
    .map((line) => clean(line.replace(/[\p{Cc}\p{Cf}]/gu, " ")))
    .find(Boolean);
  if (!firstLine) return "Untitled note";
  const firstSentence = firstLine.split(/(?<=[.!?])\s/u, 1)[0];
  const title = firstSentence.replace(/\.$/u, "") || firstSentence;
  if (title.length <= titleLimit) return title;
  let prefix = "";
  for (const point of title) {
    if (prefix.length + point.length >= titleLimit) break;
    prefix += point;
  }
  const boundary = prefix.lastIndexOf(" ");
  return (
    (boundary >= titleLimit / 2 ? prefix.slice(0, boundary) : prefix) + "…"
  );
}

/** Organization labels describe the current owner-written note, never its interpretation correction. */
export function validateOrganization(source: ProcessingSource, raw: unknown) {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const text = clean(source.originalText).toLowerCase();
  function grounded(value: unknown, limit: number) {
    if (typeof value !== "string" || /[\p{Cc}\p{Cf}]/u.test(value)) return;
    const label = clean(value);
    if (label.length > limit || !/[\p{L}\p{N}]/u.test(label)) return;
    const pattern = literalPattern(label.toLowerCase());
    if (
      new RegExp(
        `(?<!${wordCharacter})${pattern}(?!${wordCharacter})`,
        "u",
      ).test(text)
    )
      return label;
  }
  const tags = new Map<string, string>();
  for (const value of Array.isArray(input.tags)
    ? input.tags.slice(0, 12)
    : []) {
    const label = grounded(value, labelLimit);
    if (!label || tags.has(label.toLowerCase())) continue;
    tags.set(label.toLowerCase(), label);
    if (tags.size === 3) break;
  }
  const collections: Collection[] = [];
  const entries = Array.isArray(input.collections)
    ? input.collections.slice(0, 24)
    : [];
  for (const kind of ["person", "project", "topic"] as const) {
    const labels = new Map<string, string>();
    for (const entry of entries) {
      if (!entry || typeof entry !== "object" || entry.kind !== kind) continue;
      const label = grounded(entry.label, labelLimit);
      if (!label) continue;
      const contact =
        kind === "person"
          ? explicitContact(source.originalText, label)
          : undefined;
      const name = label.toLowerCase();
      const key = contact
        ? `email:${contact}`
        : kind === "person"
          ? `${source.captureId}:${name}`
          : name;
      if (labels.has(key)) continue;
      labels.set(key, label);
      if (labels.size === 2) break;
    }
    for (const [key, label] of labels) collections.push({ kind, label, key });
  }
  return {
    title:
      grounded(input.title, titleLimit) ?? fallbackTitle(source.originalText),
    tags: [...tags.values()],
    collections,
  };
}
