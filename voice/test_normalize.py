import unittest
from normalize import normalize


class T(unittest.TestCase):
    def test_cases(self):
        for given, expected in {
            "50% off": "fifty percent off",
            "until 7:30.": "until seven thirty.",
            "at 9:05": "at nine oh five",
            "It costs $5": "It costs five dollars",
            "$1,200": "one thousand two hundred dollars",
            "I have 3.": "I have three.",
            "in 2026": "in twenty twenty six",
            "pi is 3.14": "pi is three point one four",
            "Hmph.": "humph.",
        }.items():
            self.assertEqual(normalize(given), expected, given)


if __name__ == "__main__":
    unittest.main()
