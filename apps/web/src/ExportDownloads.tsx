import { useState } from "react";
import type { MemoryExportDocument } from "@monolith/contracts";
import { api, readMarkdownArchive } from "./api";

async function readStructuredExport() {
  const document = await api<MemoryExportDocument>(
    "/api/export",
    undefined,
    30000,
  );
  if (
    document.schemaVersion !== "monolith.memory-export.v1" ||
    document.complete !== true
  )
    throw new Error(
      "Export was incomplete. No file was created. Please retry.",
    );
  return new Blob([JSON.stringify(document, null, 2)], {
    type: "application/json",
  });
}

export function ExportDownloads({
  busy,
  error,
  onState,
}: {
  busy: "json" | "markdown" | null;
  error: string;
  onState: (busy: "json" | "markdown" | null, error: string) => void;
}) {
  async function download(format: "json" | "markdown") {
    onState(format, "");
    let error = "";
    try {
      const blob = await (format === "json"
        ? readStructuredExport()
        : readMarkdownArchive());
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        format === "json" ? "monolith-memories-v1.json" : "monolith-notes.zip";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      onState(null, error);
    }
  }

  return (
    <>
      <button
        className="text-button"
        disabled={!!busy}
        onClick={() => void download("markdown")}
      >
        {busy === "markdown" ? "Preparing Markdown…" : "Export Markdown"}
      </button>
      <button
        className="text-button"
        disabled={!!busy}
        onClick={() => void download("json")}
      >
        {busy === "json" ? "Preparing export…" : "Export my memories"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

export function useExportStatus() {
  const [state, setState] = useState<{
    busy: "json" | "markdown" | null;
    error: string;
  }>({ busy: null, error: "" });
  return {
    ...state,
    onState: (busy: typeof state.busy, error: string) =>
      setState({ busy, error }),
  };
}
