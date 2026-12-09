"""
Python port of the app's validation rules.

It mirrors src/lib/normalize.ts, validators.ts, persian-number.ts,
iran-banks.ts and validation.ts, so that we can ask a research question the
app itself cannot answer: "how many of the model's mistakes would the rules
have caught?"  Standard library only.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

# --------------------------------------------------------------------------
# Field definitions (same order and kinds as src/lib/cheque-fields.ts)
# --------------------------------------------------------------------------

FIELDS = [
    {"key": "sayad_id", "label": "شناسه صیاد", "kind": "digits"},
    {"key": "series_serial", "label": "سری و سریال چک", "kind": "code"},
    {"key": "bank_name", "label": "نام بانک", "kind": "text"},
    {"key": "branch", "label": "شعبه", "kind": "text"},
    {"key": "account_number", "label": "شماره حساب", "kind": "code"},
    {"key": "sheba", "label": "شماره شبا", "kind": "code"},
    {"key": "due_date", "label": "تاریخ سررسید", "kind": "date"},
    {"key": "amount_numeric", "label": "مبلغ (عدد)", "kind": "digits"},
    {"key": "amount_words", "label": "مبلغ (حروف)", "kind": "text"},
    {"key": "amount_unit", "label": "واحد مبلغ",
        "kind": "select", "options": ["rial", "toman"]},
    {"key": "payee_name", "label": "در وجه", "kind": "text"},
    {"key": "payee_national_id", "label": "کد/شناسه ملی گیرنده", "kind": "digits"},
    {"key": "purpose", "label": "بابت", "kind": "text"},
    {"key": "issuer_name", "label": "نام صادرکننده", "kind": "text"},
    {"key": "issuer_national_id", "label": "کد/شناسه ملی صادرکننده", "kind": "digits"},
    {"key": "has_signature", "label": "وجود امضا",
        "kind": "select", "options": ["yes", "no"]},
]

FIELD_KEYS = [f["key"] for f in FIELDS]
FIELD_BY_KEY = {f["key"]: f for f in FIELDS}

# NOTE: regexes use [0-9] on purpose. Python's \d also matches Persian digits,
# but JavaScript's \d does not, and we want identical behaviour.

# --------------------------------------------------------------------------
# Normalization (normalize.ts)
# --------------------------------------------------------------------------


def to_latin_digits(text: str) -> str:
    out = []
    for ch in text:
        code = ord(ch)
        if 0x06F0 <= code <= 0x06F9:
            out.append(str(code - 0x06F0))
        elif 0x0660 <= code <= 0x0669:
            out.append(str(code - 0x0660))
        else:
            out.append(ch)
    return "".join(out)


_REMOVED_MARKS = re.compile(
    "[\u200e\u200f\u202a-\u202e\u2066-\u2069\u0640\u064b-\u065f\u0670]")


def normalize_text(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = re.sub("[\u064a\u0649]", "\u06cc", text)
    text = text.replace("\u0643", "\u06a9")
    text = _REMOVED_MARKS.sub("", text)
    return re.sub(r"\s+", " ", text).strip()


_UNIT_MAP = {"rial": "rial", "ریال": "rial",
             "toman": "toman", "تومان": "toman", "تومن": "toman"}
_SIGNATURE_MAP = {"yes": "yes", "no": "no", "بله": "yes",
                  "دارد": "yes", "خیر": "no", "ندارد": "no"}


def normalize_field_value(key: str, kind: str, raw: str) -> str:
    value = normalize_text(raw or "")
    if value == "":
        return ""

    if kind == "digits":
        return re.sub("[\\s,\u060c\u066c.]", "", to_latin_digits(value))

    if kind == "date":
        latin = to_latin_digits(value)
        latin = re.sub(r"\s", "", latin)
        latin = re.sub("[-.\u066b]", "/", latin)
        match = re.fullmatch(r"([0-9]{4})/([0-9]{1,2})/([0-9]{1,2})", latin)
        if match:
            return f"{match[1]}/{match[2].zfill(2)}/{match[3].zfill(2)}"
        return latin

    if kind == "code":
        latin = to_latin_digits(value)
        if key == "sheba":
            return re.sub(r"[\s-]", "", latin).upper()
        return latin

    if kind == "select":
        lower = value.lower()
        table = _UNIT_MAP if key == "amount_unit" else _SIGNATURE_MAP
        return table.get(lower, lower)

    return value


def normalize_values(values: dict[str, str]) -> dict[str, str]:
    return {f["key"]: normalize_field_value(f["key"], f["kind"], values.get(f["key"], "")) for f in FIELDS}


# --------------------------------------------------------------------------
# Validators (validators.ts)
# --------------------------------------------------------------------------


def mod97(digits: str) -> int:
    remainder = 0
    for char in digits:
        remainder = (remainder * 10 + int(char)) % 97
    return remainder


def is_valid_sheba(sheba: str) -> bool:
    if not re.fullmatch(r"IR[0-9]{24}", sheba):
        return False
    return mod97(sheba[4:] + "1827" + sheba[2:4]) == 1


def suggest_sheba_fix(sheba: str) -> str | None:
    match = re.fullmatch(r"IR([0-9]+)", sheba)
    if not match:
        return None
    digits = match[1]
    if len(digits) not in (23, 25):
        return None

    candidates = set()
    for run in re.finditer(r"([0-9])\1{2,}", digits):
        start = run.start()
        if len(digits) == 23:
            candidates.add(digits[:start] + run[1] + digits[start:])
        else:
            candidates.add(digits[:start] + digits[start + 1:])

    valid = [c for c in candidates if is_valid_sheba("IR" + c)]
    return "IR" + valid[0] if len(valid) == 1 else None


def is_valid_national_code(code: str) -> bool:
    if not re.fullmatch(r"[0-9]{10}", code):
        return False
    if re.fullmatch(r"([0-9])\1{9}", code):
        return False
    total = sum(int(code[i]) * (10 - i) for i in range(9))
    remainder = total % 11
    check = int(code[9])
    return check == remainder if remainder < 2 else check == 11 - remainder


def is_valid_legal_id(code: str) -> bool:
    if not re.fullmatch(r"[0-9]{11}", code):
        return False
    if int(code[3:9]) == 0:
        return False
    digits = [int(c) for c in code]
    offset = digits[9] + 2
    coefficients = [29, 27, 23, 19, 17, 29, 27, 23, 19, 17]
    total = sum((digits[i] + offset) * coefficients[i] for i in range(10))
    remainder = total % 11
    if remainder == 10:
        remainder = 0
    return remainder == digits[10]


def check_national_id(value: str) -> tuple[bool, str]:
    """Returns (is_valid, kind) where kind is person / legal / unknown."""
    if re.fullmatch(r"[0-9]{10}", value):
        return is_valid_national_code(value), "person"
    if re.fullmatch(r"[0-9]{11}", value):
        return is_valid_legal_id(value), "legal"
    return False, "unknown"


def suggest_national_id_fix(value: str) -> str | None:
    if not re.fullmatch(r"[0-9]{8,9}", value):
        return None
    padded = value.zfill(10)
    return padded if is_valid_national_code(padded) else None


def is_valid_jalali_date(value: str) -> bool:
    match = re.fullmatch(r"([0-9]{4})/([0-9]{2})/([0-9]{2})", value)
    if not match:
        return False
    year, month, day = int(match[1]), int(match[2]), int(match[3])
    if year < 1300 or year > 1500:
        return False
    if month < 1 or month > 12:
        return False
    return 1 <= day <= (31 if month <= 6 else 30)


# --------------------------------------------------------------------------
# Amount in words (persian-number.ts)
# --------------------------------------------------------------------------

_SMALL = {
    "صفر": 0, "یک": 1, "دو": 2, "سه": 3, "چهار": 4, "پنج": 5, "شش": 6, "شیش": 6,
    "هفت": 7, "هشت": 8, "نه": 9, "ده": 10, "یازده": 11, "دوازده": 12, "سیزده": 13,
    "چهارده": 14, "پانزده": 15, "شانزده": 16, "شونزده": 16, "هفده": 17, "هجده": 18,
    "نوزده": 19, "بیست": 20, "سی": 30, "چهل": 40, "پنجاه": 50, "شصت": 60,
    "هفتاد": 70, "هشتاد": 80, "نود": 90, "صد": 100, "یکصد": 100, "دویست": 200,
    "سیصد": 300, "چهارصد": 400, "پانصد": 500, "پانسد": 500, "ششصد": 600,
    "شیشصد": 600, "هفتصد": 700, "هشتصد": 800, "نهصد": 900,
}
_SCALES = {"هزار": 10**3, "میلیون": 10**6, "میلیارد": 10**9, "تریلیون": 10**12}
_IGNORED = {"و", "ریال", "تومان", "تومن", "فقط", "مبلغ"}


def words_to_number(words: str) -> int | None:
    tokens = [t for t in normalize_text(
        words).replace("\u200c", " ").split(" ") if t]
    total = 0
    current = 0
    last_scale = float("inf")
    last_unit = 0
    saw_number = False

    for token in tokens:
        if token in _IGNORED:
            continue
        if token == "صد" and last_unit > 0:
            current += last_unit * 99
            last_unit = 0
            saw_number = True
            continue
        if token in _SMALL:
            value = _SMALL[token]
            current += value
            last_unit = value if 1 <= value <= 9 else 0
            saw_number = True
            continue
        if token in _SCALES:
            scale = _SCALES[token]
            if scale >= last_scale:
                return None
            total += (1 if current == 0 else current) * scale
            current = 0
            last_scale = scale
            last_unit = 0
            saw_number = True
            continue
        return None

    return total + current if saw_number else None


def unit_from_words(words: str) -> str | None:
    text = normalize_text(words)
    if "تومان" in text or "تومن" in text:
        return "toman"
    if "ریال" in text:
        return "rial"
    return None


# --------------------------------------------------------------------------
# Banks (iran-banks.ts)
# --------------------------------------------------------------------------

IRAN_BANKS = [
    ("011", ["صنعت و معدن"]), ("012", ["ملت"]
                               ), ("013", ["رفاه"]), ("014", ["مسکن"]),
    ("015", ["سپه"]), ("016", ["کشاورزی"]
                       ), ("017", ["ملی"]), ("018", ["تجارت"]),
    ("020", ["توسعه صادرات"]), ("019", ["صادرات"]), ("021", ["پست بانک"]),
    ("022", ["توسعه تعاون"]), ("054", ["پارسیان"]), ("055", ["اقتصاد نوین"]),
    ("056", ["سامان"]), ("057", ["پاسارگاد"]
                         ), ("058", ["سرمایه"]), ("059", ["سینا"]),
    ("061", ["شهر"]), ("062", ["آینده"]
                       ), ("064", ["گردشگری"]), ("066", ["دی"]),
    ("069", ["ایران زمین"]), ("078", ["خاورمیانه"]),
]


def find_bank_code(name: str) -> str | None:
    text = " " + normalize_text(name).replace("\u200c", " ") + " "
    for code, keywords in IRAN_BANKS:
        if any(f" {keyword} " in text for keyword in keywords):
            return code
    return None


# --------------------------------------------------------------------------
# Cheque-level rules (validation.ts)
# --------------------------------------------------------------------------

REQUIRED_FIELDS = [
    "series_serial", "bank_name", "due_date", "amount_numeric",
    "amount_words", "payee_name", "issuer_name",
]


@dataclass(frozen=True)
class Issue:
    severity: str  # "error" or "warning"
    code: str


def _looks_like_national_id(digits: str) -> bool:
    return len(digits) in (10, 11) and check_national_id(digits)[0]


def validate_cheque(values: dict[str, str]) -> dict[str, list[Issue]]:
    """Returns {field_key: [Issue, ...]} for one cheque (values are normalized first)."""
    n = normalize_values(values)
    issues: dict[str, list[Issue]] = {}

    def add(key: str, severity: str, code: str) -> None:
        issues.setdefault(key, []).append(Issue(severity, code))

    for key in REQUIRED_FIELDS:
        if n[key] == "":
            add(key, "warning", "empty")

    for field in FIELDS:
        if field["kind"] == "select" and n[field["key"]] != "" and n[field["key"]] not in field["options"]:
            add(field["key"], "error", "select_invalid")

    if n["sayad_id"] == "":
        add("sayad_id", "warning", "sayad_empty")
    elif not re.fullmatch(r"[0-9]{16}", n["sayad_id"]):
        add("sayad_id", "error", "sayad_length")

    sheba_ok = is_valid_sheba(n["sheba"])
    if n["sheba"] != "":
        if sheba_ok:
            bank_code = find_bank_code(n["bank_name"])
            if bank_code is not None and bank_code != n["sheba"][4:7]:
                add("sheba", "warning", "sheba_bank_mismatch")
                add("bank_name", "warning", "sheba_bank_mismatch")
        else:
            add("sheba", "error", "sheba_invalid")

    if n["account_number"] != "":
        digits_only = re.sub(r"[^0-9]", "", n["account_number"])
        account_digits = digits_only.lstrip("0")
        if _looks_like_national_id(digits_only):
            add("account_number", "warning", "account_looks_like_national_id")
        if sheba_ok and account_digits != "":
            sheba_account = n["sheba"][7:].lstrip("0")
            if not sheba_account.endswith(account_digits) and not account_digits.endswith(sheba_account):
                add("account_number", "warning", "account_sheba_mismatch")

    for key in ("payee_national_id", "issuer_national_id"):
        value = n[key]
        if value == "":
            continue
        if not re.fullmatch(r"[0-9]+", value):
            add(key, "error", "national_id_not_digits")
            continue
        if check_national_id(value)[0]:
            continue
        add(key, "error", "national_id_invalid")

    if n["due_date"] != "" and not is_valid_jalali_date(n["due_date"]):
        add("due_date", "error", "date_invalid")

    numeric = n["amount_numeric"]
    numeric_is_digits = bool(re.fullmatch(r"[0-9]+", numeric))
    if numeric != "":
        if not numeric_is_digits:
            add("amount_numeric", "error", "amount_not_digits")
        elif int(numeric) == 0:
            add("amount_numeric", "error", "amount_zero")
        elif len(numeric) > 15:
            add("amount_numeric", "warning", "amount_too_big")

    if numeric_is_digits and len(numeric) <= 15 and n["amount_words"] != "":
        words_value = words_to_number(n["amount_words"])
        if words_value is None:
            add("amount_words", "warning", "words_unparsed")
        elif words_value != int(numeric):
            add("amount_numeric", "error", "amount_mismatch")
            add("amount_words", "error", "amount_mismatch")

    words_unit = unit_from_words(n["amount_words"])
    if n["amount_unit"] == "":
        add("amount_unit", "warning", "unit_missing")
    elif words_unit and n["amount_unit"] in ("rial", "toman") and words_unit != n["amount_unit"]:
        add("amount_unit", "warning", "unit_mismatch")

    if n["has_signature"] == "no":
        add("has_signature", "warning", "no_signature")

    return issues
