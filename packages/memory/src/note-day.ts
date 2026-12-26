const WEEKDAY = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  timeZone: "UTC",
});

/**
 * How every prompt dates a note: the day it was written and, when its text was changed on a later day,
 * that day, marked as the change it is. The answer, planning, sorting and check prompts all use this.
 */
export function noteDay(saved: string, written?: string, weekday = true) {
  const day = (written ?? saved).slice(0, 10);
  const named = weekday
    ? `${day} (${WEEKDAY.format(new Date(`${day}T12:00:00Z`))})`
    : day;
  return written && written.slice(0, 10) !== saved.slice(0, 10)
    ? `${named}, edited ${saved.slice(0, 10)} (a sentence marked "added" was first saved on the day it names, which is when it became known; a line marked "first written, changed" has no known day; the edit dates nothing else)`
    : named;
}
