"""Unit tests for the Python port. Run:  python -m unittest evaluation.test_rules -v"""

import unittest

from evaluation.rules import (
    check_national_id,
    is_valid_jalali_date,
    is_valid_sheba,
    normalize_field_value,
    suggest_national_id_fix,
    suggest_sheba_fix,
    words_to_number,
)


class NormalizeTests(unittest.TestCase):
    def test_digits_and_separators(self):
        self.assertEqual(normalize_field_value(
            "amount_numeric", "digits", "۱٬۴۰۲٬۰۰۰٬۰۰۰"), "1402000000")

    def test_letters_and_presentation_forms(self):
        self.assertEqual(normalize_field_value(
            "bank_name", "text", "بانك رفاه"), "بانک رفاه")
        self.assertEqual(normalize_field_value(
            "branch", "text", "ک\ufea9"), "کد")

    def test_dates_sheba_and_selects(self):
        self.assertEqual(normalize_field_value(
            "due_date", "date", "1404/7/5"), "1404/07/05")
        self.assertEqual(normalize_field_value(
            "due_date", "date", "۱۴۰۴-۰۷-۲۵"), "1404/07/25")
        self.assertEqual(
            normalize_field_value(
                "sheba", "code", "ir06 2960 0000 0010 0324 2000 01"),
            "IR062960000000100324200001",
        )
        self.assertEqual(normalize_field_value(
            "amount_unit", "select", "ریال"), "rial")
        self.assertEqual(normalize_field_value(
            "has_signature", "select", "ندارد"), "no")


class ValidatorTests(unittest.TestCase):
    VALID_SHEBA = "IR062960000000100324200001"  # well-known public example

    def test_sheba(self):
        self.assertTrue(is_valid_sheba(self.VALID_SHEBA))
        self.assertFalse(is_valid_sheba("IR062960000000100324200002"))
        self.assertFalse(is_valid_sheba("IR06296000000100324200001"))

    def test_sheba_repair(self):
        self.assertEqual(suggest_sheba_fix(
            "IR06296000000100324200001"), self.VALID_SHEBA)
        self.assertIsNone(suggest_sheba_fix("IR0629600000100324200001"))

    def test_national_ids(self):
        self.assertEqual(check_national_id("0013542419"), (True, "person"))
        self.assertFalse(check_national_id("0013542418")[0])
        self.assertEqual(check_national_id("10380284790"), (True, "legal"))
        self.assertFalse(check_national_id("10380284791")[0])
        self.assertEqual(suggest_national_id_fix("13542419"), "0013542419")
        self.assertIsNone(suggest_national_id_fix("13542418"))

    def test_jalali_dates(self):
        self.assertTrue(is_valid_jalali_date("1404/07/25"))
        self.assertTrue(is_valid_jalali_date("1404/06/31"))
        self.assertFalse(is_valid_jalali_date("1404/07/31"))
        self.assertFalse(is_valid_jalali_date("1404/13/01"))
        self.assertFalse(is_valid_jalali_date("14/07/25"))

    def test_words_to_number(self):
        self.assertEqual(words_to_number(
            "یک میلیارد و چهارصد و دو میلیون"), 1_402_000_000)
        self.assertEqual(words_to_number("چهار میلیارد ریال"), 4_000_000_000)
        self.assertEqual(words_to_number("دو هزار و پانصد"), 2500)
        self.assertEqual(words_to_number(
            "سیصد و بیست و پنج هزار تومان"), 325_000)
        self.assertEqual(words_to_number("چهار صد"), 400)
        self.assertEqual(words_to_number("صد و بیست"), 120)
        self.assertIsNone(words_to_number(""))
        self.assertIsNone(words_to_number("سلام"))
        self.assertIsNone(words_to_number("هزار و پانصد میلیون"))


if __name__ == "__main__":
    unittest.main()
