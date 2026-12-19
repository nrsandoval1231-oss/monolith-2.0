import { strToU8, zipSync } from "fflate";
import {
  ExportLimitError,
  markdownExportMaxBytes,
  type MarkdownSnapshot,
} from "@monolith/db/export";

function slug(originalTitle: string) {
  // Use the immutable first line and a full UUID so case-folded, normalized
  // and shortened names cannot collide on another filesystem.
  const words = originalTitle
    .normalize("NFC")
    .toLowerCase()
    .match(/[\p{L}\p{N}\p{M}]+/gu);
  return (
    (words && [...words.join("-")].slice(0, 42).join("").replace(/-+$/, "")) ||
    "note"
  );
}

function label(text: string) {
  return text
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .trim()
    .replace(/[\\`*_\[\]<>#!&|]/g, "\\$&");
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

  const entries = new Map(
    notes.map((note) => [
      note.id,
      {
        filename: `${slug(note.original_title)}-${note.id}.md`,
        title:
          label(
            note.title ??
              [...note.text.trim().split(/\r?\n/, 1)[0]].slice(0, 120).join(""),
          ) || "Untitled note",
        links: [] as string[],
      },
    ]),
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
    const captured = note.captured_at.toISOString();
    index.push(
      `- [${entry.title}](./notes/${encodeURIComponent(entry.filename)}) · ${captured.slice(0, 10)}\n`,
    );
    const metadata = `Captured ${captured}  \nSaved ${note.saved_at.toISOString()}  \nRevision ${note.note_version}  \nNote ID \`${note.id}\`\n\n`;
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
