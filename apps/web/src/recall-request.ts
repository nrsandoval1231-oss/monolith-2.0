/**
 * The question as it is sent, and how long to wait. With note answers on, the server also needs the
 * owner's time zone to read relative words in notes, and a written answer can take most of a minute and
 * a half.
 */
export function recallRequest(
  question: string,
  context: string | null | undefined,
  noteAnswers: boolean,
) {
  return {
    body: JSON.stringify({
      question,
      ...(context ? { context } : {}),
      ...(noteAnswers
        ? { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
        : {}),
    }),
    timeoutMs: noteAnswers ? 90_000 : 30_000,
  };
}
