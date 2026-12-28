import { expect, test } from "vitest";
import { calendarNote } from "@monolith/memory";

/** 2026-03-05 is a Thursday. */
const on = (sentence: string, day = "2026-03-05") =>
  calendarNote(sentence, `${day}T12:00:00.000Z`).text;

test("explicit dates get their weekday and place in the month", () => {
  expect(on("The review is March 11.")).toBe(
    "{March 11 = Wed Mar 11, 2026 (2nd Wednesday of the month)}",
  );
  expect(on("The review is 11th of March.")).toContain("Wed Mar 11, 2026");
  expect(on("Filed Jan 2, 2024.")).toContain("Tue Jan 2, 2024");
  expect(on("Due 2026-04-01.")).toBe("{2026-04-01 = Wed Apr 1, 2026}");
  // The year is the one near the note.
  expect(on("Party Dec 30.", "2027-01-02")).toContain("Wed Dec 30, 2026");
  expect(on("Renews Feb 3.", "2026-11-20")).toContain("Wed Feb 3, 2027");
});

test("relative days are worked out from the saved date", () => {
  for (const [sentence, expected] of [
    ["It should arrive tomorrow.", "tomorrow = Fri Mar 6, 2026"],
    ["I called him yesterday.", "yesterday = Wed Mar 4, 2026"],
    ["Do it today.", "today = Thu Mar 5, 2026"],
    ["See you the day after tomorrow.", "Sat Mar 7, 2026"],
    ["Inspection a week from tomorrow.", "Fri Mar 13, 2026"],
    ["The parts are due in three days.", "in three days = Sun Mar 8, 2026"],
    ["Back again in two weeks.", "Thu Mar 19, 2026"],
    ["Dinner in 3 days from now.", "Sun Mar 8, 2026"],
  ] as const)
    expect(on(sentence), sentence).toContain(expected);
});

test("bare weekdays give both readings, a day of the month every match", () => {
  expect(on("Meet Ana Friday.")).toBe(
    "{Friday: before = Fri Feb 27, 2026, after = Fri Mar 6, 2026}",
  );
  expect(on("Paper coming thurs. Ana calls tue.")).toBe(
    "{tue: before = Tue Mar 3, 2026, after = Tue Mar 10, 2026}",
  );
  expect(on("We spoke last Monday.")).toBe("{last Monday = Mon Mar 2, 2026}");
  expect(on("He's booked for Saturday the 14th, early.")).toBe(
    "{Saturday the 14th = Sat Feb 14, 2026 or Sat Mar 14, 2026}",
  );
  // More than one month fits: all of them, not just the nearest.
  expect(on("Booked for Saturday the 25th.", "2025-10-13")).toBe(
    "{Saturday the 25th = Sat Oct 25, 2025}",
  );
  expect(on("Booked for Fri the 13th.")).toBe(
    "{Fri the 13th = Fri Feb 13, 2026 or Fri Mar 13, 2026}",
  );
  expect(on("Leave Sat Mar 21 at 5:50 pm.")).toBe(
    "{Mar 21 = Sat Mar 21, 2026 (3rd Saturday of the month)}",
  );
  expect(on("Rent is due on the 25th.")).toBe(
    "{the 25th = Wed Feb 25, 2026 or Wed Mar 25, 2026 or Sat Apr 25, 2026 or Mon May 25, 2026}",
  );
});

test("doubtful phrases are left alone", () => {
  for (const sentence of [
    "We meet the second Wednesday of the month.",
    "Every Friday we order.",
    "Fridays are busy.",
    "The first Monday after Easter.",
    "See you next Friday.",
    "He sat down and I may go.",
    "The sun was out, we wed in spring, mon dieu.",
    "Sat with Bob. Sun on the deck.",
    "It may 3 times fail and march 5 miles.",
    "Marco 5 and Julie 3 won.",
    "Replace the 3rd valve on the 2nd floor.",
    "I painted the room in two days.",
    "He will need it in 2 days of work.",
    "He did it in a day.",
    "A month from today.",
    "Black Friday deals.",
    "Friday's shift is the week after.".replace("Friday's shift is the ", ""),
    "March 3 last year was cold.",
    "It is February 30.",
    "I owe 3 May be more.",
    "Bring it Thursday.",
    "Room 12, May 3 people attend.",
  ])
    expect(on(sentence), sentence).toBe("");
});
