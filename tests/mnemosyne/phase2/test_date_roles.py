import unittest

from date_roles import conflicts, event_years


class DateRolesTest(unittest.TestCase):
    def test_introductory_and_trailing_dates(self):
        self.assertEqual(event_years("The 1872 expedition crossed the ridge."), {"1872"})
        self.assertEqual(event_years("In 2174, Neris recalibrated the array."), {"2174"})
        self.assertEqual(event_years("Neris recalibrated the array in 2174."), {"2174"})

    def test_document_dates_are_separate(self):
        for text in (
            "The 2021 report says Neris recalibrated the array in 2018.",
            "The report dated 2021 says Neris recalibrated the array in 2018.",
            "The report was published in 2021. Neris recalibrated the array in 2018.",
            "The 2021 edition says Neris recalibrated the array in 2018.",
        ):
            with self.subTest(text=text):
                self.assertEqual(event_years(text), {"2018"})

    def test_conflict_and_uncertainty(self):
        question = "Who recalibrated the array in 2019?"
        self.assertTrue(conflicts(question, "Neris recalibrated the array in 2018."))
        self.assertFalse(conflicts(question, "The 2019 report says Neris recalibrated the array in 2019."))
        self.assertFalse(conflicts(question, "Neris recalibrated the array around 2018."))
        self.assertFalse(conflicts(question, "Neris recalibrated the array in 2018 or 2020."))
        self.assertFalse(conflicts("Who recalibrated the array between 2018 and 2020?",
                                   "Neris recalibrated the array in 2017."))
        self.assertFalse(conflicts(question, "Neris inspected the garden in 2018."))

    def test_numeric_values_are_not_dates(self):
        self.assertEqual(event_years("Neris measured 2018 units in 2024."), {"2024"})
        self.assertEqual(event_years("Neris measured 2018 units."), set())

    def test_multiple_event_dates_remain_undecided(self):
        self.assertFalse(conflicts("Who recalibrated the array in 2019?",
                                   "Neris recalibrated the array in 2018 and in 2020."))

    def test_metadata_question(self):
        self.assertTrue(conflicts("Was the survey published in 2022?",
                                  "The survey was published in 2021."))
        self.assertFalse(conflicts("What does the 2022 survey say about the array?",
                                   "The 2022 survey says the array was rebuilt in 2021."))


if __name__ == "__main__":
    unittest.main()

