"""Invented examples of parallel request decomposition."""
import unittest

from parallel_slots import requests


class ParallelSlotsTests(unittest.TestCase):
    def test_open_vocabulary(self):
        self.assertEqual(requests("What are the inlet pressure and outlet temperature of Cedar?"),
                         ["What are the inlet pressure of Cedar?", "What are the outlet temperature of Cedar?"])
        self.assertEqual(requests("What are the amperage and the wattage for Cedar?"),
                         ["What are the amperage for Cedar?", "What are the wattage for Cedar?"])

    def test_date_scope(self):
        self.assertEqual(requests("On May 6, 2024, list the readings; identify the inspector."),
                         ["On May 6, 2024, list the readings.", "On May 6, 2024, identify the inspector."])
        self.assertEqual(requests("List the readings and show me the inspector, as of May 6, 2024."),
                         ["List the readings, as of May 6, 2024.", "show me the inspector, as of May 6, 2024."])

    def test_shared_trailing_scope(self):
        self.assertEqual(requests("List the amperage and the wattage, as of May 2024."),
                         ["List the amperage, as of May 2024.", "List the wattage, as of May 2024."])
        self.assertEqual(requests("What are the rates for freight and the fees for storage?"),
                         ["What are the rates for freight?", "What are the fees for storage?"])

    def test_nested_complement_is_not_split(self):
        q = "What is the color of the roof and the door?"
        self.assertEqual(requests(q), [q])

    def test_compounds_are_not_split(self):
        for q in ("What is the research and development budget?",
                  "What is the terms and conditions document?",
                  "What are the specifications of the pump and the motor?"):
            self.assertEqual(requests(q), [q])


if __name__ == "__main__":
    unittest.main()
