import { strToU8, zipSync } from "fflate";
import {
  ExportLimitError,
  markdownExportMaxBytes,
  type MarkdownSnapshot,
} from "@monolith/db/export";

function label(text: string) {
  return text
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .trim()
    .replace(/[\\`*_\[\]<>#!&|]/g, "\\$&");
}

/** A filename part from a title: letters and digits of any script, within a byte budget. */
function slug(title: string) {
  const words = title
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-");
  let kept = "";
  let size = 0;
  for (const point of words.replace(/^-+/u, "")) {
    size += Buffer.byteLength(point, "utf8");
    // Room is left for the date, the ID and the extension.
    if (size > 100) break;
    kept += point;
  }
  return kept.replace(/-+$/u, "") || "untitled";
}

function literalNote(text: string) {
  let length = 3;
  for (const run of text.matchAll(/~{3,}/g))
    length = Math.max(length, run[0].length + 1);
  const fence = "~".repeat(length);
  // The single line break before the closing fence belongs to the framing.
  return `${fence}text\n${text}\n${fence}\n`;
}

export function createMarkdownArchive({
  notes,
  connections,
}: MarkdownSnapshot) {
  const files: Record<string, Uint8Array> = {};
  let bytes = 0;
  function addFile(path: string, body: string) {
    const encoded = strToU8(body);
    bytes += encoded.byteLength;
    if (bytes > markdownExportMaxBytes) throw new ExportLimitError();
    files[`Monolith/${path}`] = encoded;
  }

  const named = notes.map((note) => {
    const date = note.captured_at.toISOString().slice(0, 10);
    const title =
      note.title ??
      [...note.text.trim().split(/\r?\n/, 1)[0]].slice(0, 120).join("");
    const stem = `${date}-${slug(title)}`;
    return {
      note,
      title,
      stem,
      short: `${stem}-${note.id.slice(0, 8)}`.toUpperCase(),
    };
  });
  const uses = new Map<string, number>();
  for (const { short } of named) uses.set(short, (uses.get(short) ?? 0) + 1);
  const entries = new Map(
    named.map(({ note, title, stem, short }) => {
      const capturedAt = note.captured_at.toISOString();
      const date = capturedAt.slice(0, 10);
      return [
        note.id,
        {
          // Two names that differ only in case would be one file on many systems.
          filename: `${stem}-${uses.get(short)! > 1 ? note.id : note.id.slice(0, 8)}.md`,
          title: label(title) || "Untitled note",
          date,
          capturedAt,
          links: [] as string[],
        },
      ] as const;
    }),
  );
  for (const { from, to, status } of connections) {
    const left = entries.get(from);
    const right = entries.get(to);
    if (!left || !right) continue;
    const state = status === "accepted" ? "confirmed" : "suggested";
    left.links.push(
      `- [${right.title}](./${encodeURIComponent(right.filename)}) (${state})\n`,
    );
    right.links.push(
      `- [${left.title}](./${encodeURIComponent(left.filename)}) (${state})\n`,
    );
  }

  const index = [
    "# Monolith notes\n\n",
    "Open a note below. Keep the folder together when moving it so the relative links continue to work. Each note's stable ID also appears in the structured JSON export.\n\n",
  ];
  for (const note of notes) {
    const entry = entries.get(note.id)!;
    index.push(
      `- [${entry.title}](./notes/${encodeURIComponent(entry.filename)}) · ${entry.date}\n`,
    );
    const metadata = `Captured ${entry.capturedAt}  \nSaved ${note.saved_at.toISOString()}  \nRevision ${note.note_version}  \nNote ID \`${note.id}\`\n\n`;
    addFile(
      `notes/${entry.filename}`,
      `# ${entry.title}\n\n${metadata}${literalNote(note.text)}` +
        (entry.links.length
          ? `\n## Connected notes\n\n${entry.links.join("")}`
          : ""),
    );
  }
  if (!notes.length) index.push("No saved notes.\n");
  addFile("README.md", index.join(""));
  // A fixed DOS-compatible timestamp makes duplicate snapshots reproducible.
  const archive = zipSync(files, { level: 1, mtime: new Date(1980, 0, 1) });
  if (archive.byteLength > markdownExportMaxBytes) throw new ExportLimitError();
  return archive;
}
