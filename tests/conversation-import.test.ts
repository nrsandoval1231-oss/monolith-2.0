import { expect, test } from "vitest";
import { zipSync, strToU8 } from "fflate";
import {
  parseExport,
  readConversations,
} from "../apps/web/src/conversation-import";
const node = (parent: string, role: string, text: string) => ({
  parent,
  message: {
    author: { role },
    content: { parts: [text, { ignored: "metadata" }] },
  },
});
test("ChatGPT imports one visible branch without tool, system or hidden content", () => {
  const mapping = {
    a: node("", "system", "ignore"),
    b: node("a", "user", "What day?"),
    c: node("b", "assistant", "First draft"),
    d: node("b", "tool", "Tool data"),
    e: node("d", "assistant", "Monday"),
  };
  expect(
    parseExport(
      JSON.stringify([{ title: "Schedule", current_node: "e", mapping }]),
      "ChatGPT",
    ),
  ).toEqual([
    {
      title: "Schedule",
      text: "ChatGPT · Schedule\n\nYou: What day?\n\nChatGPT: Monday",
    },
  ]);
  mapping.a.parent = "e";
  expect(
    parseExport(JSON.stringify([{ current_node: "e", mapping }]), "ChatGPT"),
  ).toEqual([]);
});
test("Claude archive ignores unrelated files and only includes text blocks", async () => {
  const chat = {
    name: "Review",
    chat_messages: [
      { sender: "human", text: "Hi" },
      {
        sender: "assistant",
        content: [
          { type: "text", text: "Hello" },
          { type: "thinking", text: "hidden" },
        ],
      },
    ],
  };
  const zip = zipSync({
    "archive/conversations.json": strToU8(JSON.stringify([chat])),
    "other.json": strToU8("not json"),
  });
  const file = new File([Uint8Array.from(zip)], "claude.zip");
  expect(await readConversations(file, "Claude")).toEqual([
    { title: "Review", text: "Claude · Review\n\nYou: Hi\n\nClaude: Hello" },
  ]);
  expect(await readConversations(file, "ChatGPT")).toEqual([]);
});
test("Gemini activity excludes unrelated products and HTML", () => {
  const result = parseExport(
    JSON.stringify([
      { header: "Search", title: "Other activity" },
      {
        header: "Gemini Apps",
        title: "Prompted Find a book",
        safeHtmlItem: ["<img>"],
      },
    ]),
    "Gemini",
  );
  expect(result).toEqual([
    {
      title: "Prompt only · Find a book",
      text: "Gemini · Prompt only · Find a book\n\nYou: Find a book",
    },
  ]);
});
