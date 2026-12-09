#!/usr/bin/env python3
"""
Creates SYNTHETIC cheque data in the same format as the app's JSON export, so
you can try the evaluation pipeline before you have enough real cheques.

The "model mistakes" are random corruptions with made-up rates. The results
say NOTHING about the real model. Never report them as findings.

    python -m evaluation.make_demo_data --count 40 --out private-data/demo-synthetic.json
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from evaluation.rules import FIELD_KEYS, is_valid_legal_id, is_valid_national_code, is_valid_sheba, validate_cheque  # noqa: E402

ONES = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه"]
TEENS = ["ده", "یازده", "دوازده", "سیزده", "چهارده",
         "پانزده", "شانزده", "هفده", "هجده", "نوزده"]
TENS = ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"]
HUNDREDS = ["", "یکصد", "دویست", "سیصد", "چهارصد",
            "پانصد", "ششصد", "هفتصد", "هشتصد", "نهصد"]
SCALES = [(10**9, "میلیارد"), (10**6, "میلیون"), (10**3, "هزار")]

BANKS = [("013", "بانک رفاه کارگران"), ("012", "بانک ملت"), ("017", "بانک ملی ایران"), ("019", "بانک صادرات ایران"),
         ("018", "بانک تجارت"), ("015", "بانک سپه"), ("056", "بانک سامان"), ("054", "بانک پارسیان")]
FIRST_NAMES = ["علی", "مریم", "حسین", "زهرا",
               "رضا", "نرگس", "امیر", "سارا", "مهدی", "لیلا"]
LAST_NAMES = ["احمدی", "کریمی", "رحمانی", "حسینی",
              "موسوی", "قاسمی", "نوروزی", "صادقی", "جعفری", "اکبری"]
COMPANIES = ["شرکت نمونه ساز", "تجارت آریا",
             "بازرگانی پارس", "صنایع آفتاب", "گروه توسعه دانش"]
PURPOSES = ["خرید کالا", "بابت اجاره",
            "تسویه حساب", "خرید خودرو", "پیش‌پرداخت"]
BRANCHES = ["مرکزی کد 101", "ولیعصر کد 215",
            "جمهوری کد 122", "پونک کد 330", "آزادی کد 047"]

# Made-up probabilities that the "model" gets a field wrong (only for the demo).
ERROR_RATE = {
    "sheba": 0.35, "sayad_id": 0.25, "payee_national_id": 0.2, "issuer_national_id": 0.2, "account_number": 0.2,
    "amount_numeric": 0.08, "amount_words": 0.1, "due_date": 0.1, "series_serial": 0.1, "bank_name": 0.08,
    "branch": 0.15, "payee_name": 0.12, "issuer_name": 0.12, "purpose": 0.12, "amount_unit": 0.1, "has_signature": 0.02,
}
CONFUSIONS = {"ر": "ز", "د": "ذ", "ج": "چ", "ع": "غ",
              "ف": "ق", "س": "ش", "ب": "پ", "ن": "ت", "ح": "خ", "ه": "ة"}


def below_1000(n: int) -> str:
    parts = []
    hundreds, rest = divmod(n, 100)
    if hundreds:
        parts.append(HUNDREDS[hundreds])
    if 10 <= rest < 20:
        parts.append(TEENS[rest - 10])
    else:
        tens, ones = divmod(rest, 10)
        if tens >= 2:
            parts.append(TENS[tens])
        if ones:
            parts.append(ONES[ones])
    return " و ".join(parts)


def number_to_words(n: int) -> str:
    parts = []
    for scale, name in SCALES:
        group, n = divmod(n, scale)
        if group:
            parts.append(f"{below_1000(group)} {name}")
    if n:
        parts.append(below_1000(n))
    return " و ".join(parts)


def national_code(rng: random.Random) -> str:
    while True:
        first = "".join(str(rng.randint(0, 9)) for _ in range(9))
        total = sum(int(first[i]) * (10 - i) for i in range(9))
        r = total % 11
        code = first + str(r if r < 2 else 11 - r)
        if is_valid_national_code(code):
            return code


def legal_id(rng: random.Random) -> str:
    while True:
        first = [rng.randint(0, 9) for _ in range(10)]
        first[0] = 1
        offset = first[9] + 2
        coefficients = [29, 27, 23, 19, 17, 29, 27, 23, 19, 17]
        total = sum((first[i] + offset) * coefficients[i] for i in range(10))
        r = total % 11
        code = "".join(map(str, first)) + str(0 if r == 10 else r)
        if is_valid_legal_id(code):
            return code


def make_sheba(bank_code: str, account: str) -> str:
    bban = bank_code + account.zfill(19)
    check = 98 - int(bban + "182700") % 97
    sheba = f"IR{check:02d}{bban}"
    assert is_valid_sheba(sheba)
    return sheba


def jalali_date(rng: random.Random) -> str:
    month = rng.randint(1, 12)
    day = rng.randint(1, 31 if month <= 6 else 30)
    return f"{rng.choice([1404, 1405])}/{month:02d}/{day:02d}"


def make_truth(rng: random.Random) -> dict[str, str]:
    bank_code, bank_name = rng.choice(BANKS)
    account = "".join(str(rng.randint(0, 9))
                      for _ in range(rng.choice([9, 10])))
    amount = rng.choice([5, 12, 40, 150, 400, 1400, 2500]) * \
        10**6 + rng.choice([0, 0, 200_000])
    is_company = rng.random() < 0.5
    return {
        "sayad_id": "" if rng.random() < 0.3 else "".join(str(rng.randint(0, 9)) for _ in range(16)),
        "series_serial": f"{rng.randint(100000, 999999)}/{rng.randint(100000, 999999)}",
        "bank_name": bank_name,
        "branch": rng.choice(BRANCHES),
        "account_number": account,
        "sheba": make_sheba(bank_code, account),
        "due_date": jalali_date(rng),
        "amount_numeric": str(amount),
        "amount_words": number_to_words(amount) + " ریال",
        "amount_unit": "rial",
        "payee_name": rng.choice(COMPANIES) if is_company else f"{rng.choice(FIRST_NAMES)} {rng.choice(LAST_NAMES)}",
        "payee_national_id": legal_id(rng) if is_company else national_code(rng),
        "purpose": "" if rng.random() < 0.25 else rng.choice(PURPOSES),
        "issuer_name": f"{rng.choice(FIRST_NAMES)} {rng.choice(LAST_NAMES)}",
        "issuer_national_id": national_code(rng),
        "has_signature": "yes",
    }


def change_digit(rng: random.Random, value: str) -> str:
    positions = [i for i, c in enumerate(value) if c.isdigit()]
    if not positions:
        return value
    i = rng.choice(positions)
    return value[:i] + rng.choice([d for d in "0123456789" if d != value[i]]) + value[i + 1:]


def drop_char(rng: random.Random, value: str) -> str:
    return value[: (i := rng.randrange(len(value)))] + value[i + 1:] if value else value


def corrupt(rng: random.Random, key: str, value: str) -> str:
    """The synthetic 'model' makes a mistake in this field."""
    if value == "":
        return rng.choice(["1234567890123456", "جمهوری"]) if key in ("sayad_id", "purpose") else value
    if key == "sheba":
        zeros = value.rfind("0000")
        if rng.random() < 0.6 and zeros > 0:
            # lost one zero from a long run
            return value[:zeros] + value[zeros + 1:]
        return change_digit(rng, value)
    if key in ("sayad_id", "account_number", "series_serial", "due_date"):
        return drop_char(rng, value) if rng.random() < 0.4 else change_digit(rng, value)
    if key in ("payee_national_id", "issuer_national_id"):
        return value.lstrip("0") if value.startswith("0") and rng.random() < 0.6 else change_digit(rng, value)
    if key == "amount_numeric":
        return value[:-1] if rng.random() < 0.5 else value + "0"
    if key == "amount_words":
        words = value.split(" ")
        words[rng.randrange(len(words))] = rng.choice(
            ["دو", "پنج", "هشتصد", "هزار"])
        return " ".join(words)
    if key == "amount_unit":
        return ""
    if key == "has_signature":
        return "no"
    letters = [i for i, c in enumerate(
        value) if c in CONFUSIONS]  # text fields
    if letters:
        i = rng.choice(letters)
        return value[:i] + CONFUSIONS[value[i]] + value[i + 1:]
    return drop_char(rng, value)


def confidence_for(rng: random.Random, correct: bool, empty: bool) -> str:
    if empty:
        return rng.choice(["low", "low", "high"])
    weights = [0.9, 0.08, 0.02] if correct else [0.45, 0.30, 0.25]
    return rng.choices(["high", "medium", "low"], weights)[0]


def make_record(rng: random.Random, index: int, start: datetime) -> dict:
    truth = make_truth(rng)
    model, confidence = {}, {}
    for key in FIELD_KEYS:
        wrong = rng.random() < ERROR_RATE[key]
        model[key] = corrupt(rng, key, truth[key]) if wrong else truth[key]
        confidence[key] = confidence_for(
            rng, model[key] == truth[key], truth[key] == "" and model[key] == "")
    issues = validate_cheque(truth)
    return {
        "id": f"demo-{index:04d}",
        "confirmedAt": (start + timedelta(minutes=3 * index)).strftime("%Y-%m-%dT%H:%M:%S.000Z"),
        "model": "SYNTHETIC-DEMO",
        "values": truth,
        "original": model,
        "confidence": confidence,
        "validation": {
            "errors": sum(1 for v in issues.values() for i in v if i.severity == "error"),
            "warnings": sum(1 for v in issues.values() for i in v if i.severity == "warning"),
        },
        "acknowledgedErrors": False,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Create SYNTHETIC cheque data to try the evaluation script.")
    parser.add_argument("--count", type=int, default=40)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--out", default="private-data/demo-synthetic.json")
    args = parser.parse_args()

    rng = random.Random(args.seed)
    start = datetime(2026, 1, 1, 9, 0, tzinfo=timezone.utc)
    records = [make_record(rng, i + 1, start) for i in range(args.count)]
    payload = {
        "app": "SayadScan",
        "format": 1,
        "synthetic": True,
        "exportedAt": start.isoformat(),
        "count": len(records),
        "records": records,
    }
    path = Path(args.out)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False,
                    indent=2), encoding="utf-8")
    print(f"Wrote {len(records)} SYNTHETIC records to {path}")


if __name__ == "__main__":
    main()
