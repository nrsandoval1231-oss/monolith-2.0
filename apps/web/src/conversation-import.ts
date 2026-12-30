export type Provider = "ChatGPT" | "Claude" | "Gemini";
export type Conversation = { title: string; text: string };

type RecordValue = Record<string, unknown>;
function record(value: unknown): RecordValue {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordValue)
    : {};
}
function string(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
function turns(speaker: unknown, body: string, provider: Provider) {
  if (!body) return [];
  if (speaker === "user" || speaker === "human") return ["You: " + body];
  return speaker === "assistant" ? [provider + ": " + body] : [];
}

// Follow the branch visible at export time. Never concatenate alternate answers,
// tool messages, hidden context, attachments or provider metadata.
function openai(chat: RecordValue) {
  const map = record(chat.mapping);
  const visited = new Set<string>();
  const lines: string[] = [];
  let key = string(chat.current_node);
  while (key && Object.hasOwn(map, key)) {
    if (visited.has(key)) return [];
    visited.add(key);
    const node = record(map[key]);
    const message = record(node.message);
    const content = record(message.content);
    if (
      !record(message.metadata).is_visually_hidden_from_conversation &&
      (!message.recipient || message.recipient === "all") &&
      (!content.content_type ||
        ["text", "multimodal_text"].includes(string(content.content_type))) &&
      Array.isArray(content.parts)
    ) {
      lines.push(
        ...turns(
          record(message.author).role,
          content.parts.map(string).filter(Boolean).join("\n"),
          "ChatGPT",
        ),
      );
    }
    key = string(node.parent);
  }
  return lines.reverse();
}
function claude(chat: RecordValue) {
  if (!Array.isArray(chat.chat_messages)) return [];
  return chat.chat_messages.flatMap((item) => {
    const msg = record(item);
    const blocks = Array.isArray(msg.content)
      ? msg.content
          .map(record)
          .filter((b) => b.type === "text")
          .map((b) => string(b.text))
          .join("\n")
      : "";
    return turns(msg.sender, string(msg.text) || blocks, "Claude");
  });
}
export function parseExport(json: string, provider: Provider): Conversation[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data)) return [];
  const results: Conversation[] = [];
  for (const entry of data) {
    const chat = record(entry);
    let title = string(chat.title) || string(chat.name);
    let lines: string[];
    if (provider === "Gemini") {
      if (!/^(gemini( apps)?|bard)$/i.test(string(chat.header)) || !title)
        continue;
      const prompt = title.replace(/^Prompted\s+/i, "");
      title = "Prompt only · " + prompt.slice(0, 64);
      lines = ["You: " + prompt];
    } else {
      lines = provider === "Claude" ? claude(chat) : openai(chat);
    }
    if (!lines.length) continue;
    title ||= lines[0].slice(0, 70);
    results.push({
      title,
      text: [provider + " · " + title, ...lines].join("\n\n"),
    });
  }
  return results;
}

const maxBytes = 32 * 1024 * 1024;
export async function readConversations(
  file: File,
  provider: Provider,
): Promise<Conversation[]> {
  if (file.size > maxBytes)
    throw new Error(
      "Choose a file under 32 MB. For a larger export, paste the conversation you want.",
    );
  if (/\.(txt|md)$/i.test(file.name)) {
    const text = (await file.text()).trim();
    return text ? [{ title: file.name, text: provider + "\n\n" + text }] : [];
  }
  if (/\.json$/i.test(file.name))
    return parseExport(await file.text(), provider);
  if (!/\.zip$/i.test(file.name)) return [];
  const { Unzip, UnzipInflate } = await import("fflate");
  const result: Conversation[] = [];
  const match =
    provider === "Gemini"
      ? /(?:^|\/)MyActivity\.json$/i
      : /(?:^|\/)conversations(?:-\d+)?\.json$/i;
  let total = 0,
    count = 0;
  const archive = new Unzip((entry) => {
    if (!match.test(entry.name)) return;
    if (++count > 100) throw new Error("Choose one extracted JSON file.");
    const decoder = new TextDecoder();
    let json = "";
    entry.ondata = (error, chunk, last) => {
      if (error) throw error;
      total += chunk.length;
      if (total > maxBytes) throw new Error("Choose one extracted JSON file.");
      json += decoder.decode(chunk, { stream: !last });
      if (last)
        for (const conversation of parseExport(json, provider))
          result.push(conversation);
    };
    entry.start();
  });
  archive.register(UnzipInflate);
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Bound decompression per push even when the archive lies about inflated size.
  for (let i = 0; i < bytes.length; i += 8192)
    archive.push(bytes.subarray(i, i + 8192), i + 8192 >= bytes.length);
  return result;
}
