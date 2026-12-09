#!/usr/bin/env python3
"""
Accuracy evaluation for SayadScan.

Input : one or more JSON exports from the app (the "JSON" button in the list).
Idea  : the reviewer's approved values are the ground truth; the model's
        answer (after normalization) is what we grade.

Outputs (aggregates only, safe to commit) go to --out; a CSV with the actual
wrong values (personal data!) goes to --errors-csv, which lives in the
git-ignored private-data folder.

Run from the repository root:
    python -m evaluation.evaluate private-data/sayadscan-cheques-*.json
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

if __package__ in (None, ""):  # allows `python evaluation/evaluate.py ...`
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import matplotlib

matplotlib.use("Agg")  # draw to files, no window needed
import matplotlib.pyplot as plt  # noqa: E402
import pandas as pd  # noqa: E402

from evaluation.rules import FIELD_BY_KEY, FIELD_KEYS, validate_cheque  # noqa: E402

# Fields whose mistakes cost the most (an error here changes the money or the date).
CRITICAL_FIELDS = ["amount_numeric", "amount_words", "due_date", "sheba"]
CONFIDENCE_ORDER = ["high", "medium", "low"]
CONFIDENCE_LABEL = {"high": "بالا", "medium": "متوسط", "low": "پایین"}


# ---------------------------------------------------------------------------
# Small statistics helpers
# ---------------------------------------------------------------------------


def levenshtein(a: str, b: str) -> int:
    """Minimum number of single-character edits that turn a into b."""
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, start=1):
        current = [i]
        for j, cb in enumerate(b, start=1):
            current.append(
                min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ca != cb)))
        previous = current
    return previous[-1]


def wilson(successes: int, total: int, z: float = 1.96) -> tuple[float, float]:
    """95% Wilson confidence interval for a proportion (works well for small n)."""
    if total == 0:
        return (math.nan, math.nan)
    p = successes / total
    denominator = 1 + z * z / total
    centre = (p + z * z / (2 * total)) / denominator
    half = z * math.sqrt(p * (1 - p) / total + z * z /
                         (4 * total * total)) / denominator
    # Rounding can make the interval end a hair inside p (for example p = 1.0);
    # clamping keeps the error bars of the charts from becoming negative.
    return (min(p, max(0.0, centre - half)), max(p, min(1.0, centre + half)))


def ratio(successes: int, total: int) -> float:
    return successes / total if total else math.nan


def pct(value: float) -> str:
    return "—" if value is None or (isinstance(value, float) and math.isnan(value)) else f"{value * 100:.1f}%"


def interval(low: float, high: float) -> str:
    return "—" if math.isnan(low) else f"{low * 100:.0f}–{high * 100:.0f}%"


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------


def expand_inputs(patterns: list[str]) -> list[Path]:
    files: list[Path] = []
    for pattern in patterns:
        path = Path(pattern)
        if path.is_dir():
            files.extend(sorted(path.glob("*.json")))
        else:
            # Windows cmd does not expand * for us
            matches = sorted(glob.glob(pattern))
            files.extend(Path(m)
                         for m in matches) if matches else files.append(path)
    return files


def is_valid_record(record: object) -> bool:
    return (
        isinstance(record, dict)
        and isinstance(record.get("id"), str)
        and isinstance(record.get("values"), dict)
        and isinstance(record.get("original"), dict)
        and isinstance(record.get("confidence"), dict)
    )


def load_records(files: list[Path]) -> tuple[list[dict], int]:
    records: dict[str, dict] = {}
    skipped = 0
    for file in files:
        data = json.loads(file.read_text(encoding="utf-8-sig"))
        items = data.get("records", []) if isinstance(data, dict) else data
        for item in items:
            if is_valid_record(item):
                # the same cheque exported twice counts once
                records[item["id"]] = item
            else:
                skipped += 1
    ordered = sorted(records.values(), key=lambda r: str(
        r.get("confirmedAt", "")))
    return ordered, skipped


# ---------------------------------------------------------------------------
# Observations: one row per (cheque, field)
# ---------------------------------------------------------------------------


def classify(model: str, final: str) -> str:
    if model == final:
        return "correct"
    if model == "":
        return "missed"  # the model left it empty, but the cheque has a value
    if final == "":
        return "spurious"  # the model invented a value for an empty field
    return "wrong"


def build_observations(records: list[dict]) -> pd.DataFrame:
    rows = []
    for index, record in enumerate(records):
        original = {key: (record["original"].get(key) or "")
                    for key in FIELD_KEYS}
        # the rules look at the MODEL's answer only
        flags = validate_cheque(original)
        for key in FIELD_KEYS:
            model = original[key]
            final = record["values"].get(key) or ""
            issues = flags.get(key, [])
            rows.append(
                {
                    "record": index,
                    "record_id": record["id"],
                    "model": record.get("model", "?"),
                    "field": key,
                    "label": FIELD_BY_KEY[key]["label"],
                    "model_value": model,
                    "final_value": final,
                    "confidence": record["confidence"].get(key, "low"),
                    "status": classify(model, final),
                    "edit_distance": levenshtein(model, final),
                    "final_length": len(final),
                    "rule_flag": bool(issues),
                    "rule_error": any(i.severity == "error" for i in issues),
                    "rule_codes": ",".join(sorted({i.code for i in issues})),
                }
            )
    obs = pd.DataFrame(rows)
    obs["is_error"] = obs["status"] != "correct"
    obs["is_active"] = (obs["model_value"] != "") | (obs["final_value"] != "")
    obs["is_present"] = obs["final_value"] != ""
    return obs


# ---------------------------------------------------------------------------
# Tables
# ---------------------------------------------------------------------------


def field_table(obs: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for key in FIELD_KEYS:
        sub = obs[obs["field"] == key]
        present = sub[sub["is_present"]]
        correct = int((present["status"] == "correct").sum())
        low, high = wilson(correct, len(present))
        empty_truth = len(sub) - len(present)
        spurious = int((sub["status"] == "spurious").sum())
        length = int(sub["final_length"].sum())
        rows.append(
            {
                "field": key,
                "label": FIELD_BY_KEY[key]["label"],
                "n_cheques": len(sub),
                "n_present": len(present),
                "correct": correct,
                "acc_present": ratio(correct, len(present)),
                "ci_low": low,
                "ci_high": high,
                "wrong": int((sub["status"] == "wrong").sum()),
                "missed": int((sub["status"] == "missed").sum()),
                "spurious": spurious,
                "false_fill_rate": ratio(spurious, empty_truth),
                "cer": ratio(int(sub["edit_distance"].sum()), length),
            }
        )
    return pd.DataFrame(rows)


def overall_stats(obs: pd.DataFrame) -> dict:
    per_record = obs.groupby("record")["is_error"].sum()
    critical = obs[obs["field"].isin(CRITICAL_FIELDS)].groupby("record")[
        "is_error"].sum()
    present = obs[obs["is_present"]]
    correct_present = int((present["status"] == "correct").sum())
    low, high = wilson(correct_present, len(present))
    perfect = int((per_record == 0).sum())
    critical_ok = int((critical == 0).sum())
    return {
        "n_cheques": int(obs["record"].nunique()),
        "n_field_observations": len(obs),
        "present_field_accuracy": ratio(correct_present, len(present)),
        "present_field_ci": [low, high],
        "n_present_fields": len(present),
        "perfect_cheques": perfect,
        "perfect_cheque_rate": ratio(perfect, len(per_record)),
        "perfect_cheque_ci": list(wilson(perfect, len(per_record))),
        "critical_fields": CRITICAL_FIELDS,
        "critical_ok_cheques": critical_ok,
        "critical_ok_rate": ratio(critical_ok, len(critical)),
        "critical_ok_ci": list(wilson(critical_ok, len(critical))),
        "mean_errors_per_cheque": float(per_record.mean()),
        "models": sorted(obs["model"].unique().tolist()),
    }


def calibration_table(obs: pd.DataFrame) -> pd.DataFrame:
    active = obs[obs["is_active"]]
    rows = []
    for level in CONFIDENCE_ORDER:
        sub = active[active["confidence"] == level]
        correct = int((sub["status"] == "correct").sum())
        low, high = wilson(correct, len(sub))
        rows.append(
            {
                "confidence": level,
                "label": CONFIDENCE_LABEL[level],
                "n": len(sub),
                "correct": correct,
                "accuracy": ratio(correct, len(sub)),
                "ci_low": low,
                "ci_high": high,
                "errors": len(sub) - correct,
            }
        )
    return pd.DataFrame(rows)


def rule_precision_table(obs: pd.DataFrame) -> pd.DataFrame:
    flagged = obs[obs["rule_flag"]].copy()
    flagged["code"] = flagged["rule_codes"].str.split(",")
    exploded = flagged.explode("code")
    rows = []
    for code, sub in exploded.groupby("code"):
        errors = int(sub["is_error"].sum())
        rows.append(
            {
                "rule": code,
                "flags": len(sub),
                "real_errors": errors,
                "precision": ratio(errors, len(sub)),
            }
        )
    table = pd.DataFrame(
        rows, columns=["rule", "flags", "real_errors", "precision"])
    return table.sort_values("flags", ascending=False).reset_index(drop=True)


def strategy_table(obs: pd.DataFrame) -> pd.DataFrame:
    """If a reviewer only looked at some fields, how many errors would still be found?"""
    errors_total = int(obs["is_error"].sum())
    not_high = obs["confidence"] != "high"
    strategies = {
        "check every field": pd.Series(True, index=obs.index),
        "only fields with confidence below high": not_high,
        "only fields flagged by the rules": obs["rule_flag"],
        "only fields where a rule found an error": obs["rule_error"],
        "confidence below high OR any rule flag": not_high | obs["rule_flag"],
    }
    rows = []
    for name, mask in strategies.items():
        checked = int(mask.sum())
        found = int((mask & obs["is_error"]).sum())
        low, high = wilson(found, errors_total)
        rows.append(
            {
                "strategy": name,
                "fields_to_check": checked,
                "workload": ratio(checked, len(obs)),
                "errors_found": found,
                "errors_total": errors_total,
                "error_recall": ratio(found, errors_total),
                "recall_ci_low": low,
                "recall_ci_high": high,
                "precision": ratio(found, checked),
            }
        )
    return pd.DataFrame(rows)


def validation_summary(obs: pd.DataFrame) -> dict:
    errors = obs[obs["is_error"]]
    return {
        "errors_total": len(errors),
        "caught_by_any_rule": int(errors["rule_flag"].sum()),
        "caught_by_error_rule": int(errors["rule_error"].sum()),
        "high_confidence_errors": int((errors["confidence"] == "high").sum()),
        "high_confidence_errors_caught_by_rules": int(((errors["confidence"] == "high") & errors["rule_flag"]).sum()),
    }


# ---------------------------------------------------------------------------
# Charts (English field keys: matplotlib cannot shape Persian text by itself)
# ---------------------------------------------------------------------------

GREEN, DARK, AMBER, RED, GREY = "#10b981", "#065f46", "#f59e0b", "#ef4444", "#94a3b8"


def chart_accuracy(fields: pd.DataFrame, path: Path) -> None:
    df = fields.dropna(subset=["acc_present"]).sort_values("acc_present")
    if df.empty:
        return
    fig, ax = plt.subplots(figsize=(8, 0.45 * len(df) + 1.6))
    err = [(df["acc_present"] - df["ci_low"]) * 100,
           (df["ci_high"] - df["acc_present"]) * 100]
    ax.barh(df["field"], df["acc_present"] * 100,
            xerr=err, color=GREEN, ecolor=DARK, capsize=3)
    for y, (n, acc) in enumerate(zip(df["n_present"], df["acc_present"])):
        ax.text(101, y, f"{acc * 100:.0f}%  (n={n})", va="center", fontsize=8)
    ax.set_xlim(0, 125)
    ax.set_xlabel(
        "Accuracy on fields that are present on the cheque (%), with 95% interval")
    ax.set_title("Per-field accuracy of the model's first answer")
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def chart_errors(fields: pd.DataFrame, path: Path) -> None:
    df = fields.assign(total=fields["wrong"] +
                       fields["missed"] + fields["spurious"])
    df = df[df["total"] > 0].sort_values("total")
    if df.empty:
        return
    fig, ax = plt.subplots(figsize=(8, 0.45 * len(df) + 1.6))
    ax.barh(df["field"], df["wrong"], color=RED, label="wrong value")
    ax.barh(df["field"], df["missed"], left=df["wrong"],
            color=AMBER, label="missed (left empty)")
    ax.barh(df["field"], df["spurious"], left=df["wrong"] +
            df["missed"], color=GREY, label="invented (should be empty)")
    ax.set_xlabel("Number of cheques")
    ax.set_title("What kind of mistakes does the model make?")
    ax.legend(loc="lower right")
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def chart_calibration(calibration: pd.DataFrame, path: Path) -> None:
    df = calibration[calibration["n"] > 0]
    if df.empty:
        return
    fig, ax = plt.subplots(figsize=(6, 4))
    err = [(df["accuracy"] - df["ci_low"]) * 100,
           (df["ci_high"] - df["accuracy"]) * 100]
    ax.bar(df["confidence"], df["accuracy"] * 100, yerr=err,
           color=[GREEN, AMBER, RED][: len(df)], capsize=4)
    for x, (n, acc) in enumerate(zip(df["n"], df["accuracy"])):
        ax.text(x, 3, f"n={n}", ha="center", fontsize=9, color="white")
        ax.text(x, acc * 100 + 3, f"{acc * 100:.0f}%", ha="center", fontsize=9)
    ax.set_ylim(0, 115)
    ax.set_ylabel("Share of answers that were correct (%)")
    ax.set_xlabel("Confidence reported by the model")
    ax.set_title("Is the model's confidence trustworthy?")
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def chart_strategies(strategies: pd.DataFrame, path: Path) -> None:
    df = strategies.iloc[::-1]
    fig, ax = plt.subplots(figsize=(9, 3.6))
    positions = range(len(df))
    ax.barh([p + 0.2 for p in positions], df["workload"] * 100,
            height=0.38, color=GREY, label="fields to check (%)")
    ax.barh([p - 0.2 for p in positions], df["error_recall"].fillna(0)
            * 100, height=0.38, color=GREEN, label="errors found (%)")
    ax.set_yticks(list(positions))
    ax.set_yticklabels(df["strategy"], fontsize=8)
    ax.set_xlim(0, 110)
    ax.set_xlabel("%")
    ax.set_title("Selective review: workload vs. errors found")
    ax.legend(loc="lower right", fontsize=8)
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Report
# ---------------------------------------------------------------------------


def md_table(headers: list[str], rows: list[list[str]]) -> str:
    lines = ["| " + " | ".join(headers) + " |", "|" +
             "|".join("---" for _ in headers) + "|"]
    lines += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return "\n".join(lines)


def build_report(summary: dict, fields: pd.DataFrame, calibration: pd.DataFrame, strategies: pd.DataFrame,
                 rules: pd.DataFrame, validation: dict, synthetic: bool, charts: bool) -> str:
    n = summary["n_cheques"]
    out = ["# گزارش ارزیابی دقت SayadScan", ""]
    out.append(
        f"تاریخ تولید: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} · مدل‌ها: {', '.join(summary['models'])}")
    out.append("")
    if synthetic:
        out += ["> **هشدار: این گزارش روی داده‌های ساختگی (demo) ساخته شده و فقط برای نمایش کارکرد اسکریپت است. این عددها نتیجهٔ واقعی مدل نیستند و نباید در ارائه به‌عنوان نتیجه گزارش شوند.**", ""]
    if n < 30:
        out += [
            f"> **توجه:** فقط {n} چک تحلیل شده است. با این تعداد، بازه‌های اطمینان پهن‌اند و عددها را باید «تقریبی» خواند. برای نتیجهٔ معتبرتر، دست‌کم ۳۰ چک (ترجیحاً بیشتر) لازم است.", ""]

    out += ["## ۱. خلاصه", ""]
    out.append(md_table(
        ["معیار", "مقدار", "بازهٔ اطمینان ۹۵٪"],
        [
            ["تعداد چک‌ها", str(n), ""],
            ["دقت روی فیلدهای موجود (بدون ویرایش ماندن)", f"{pct(summary['present_field_accuracy'])} ({summary['n_present_fields']} مشاهده)", interval(
                *summary["present_field_ci"])],
            ["چک‌هایی که هیچ فیلدی ویرایش نشد", f"{pct(summary['perfect_cheque_rate'])} ({summary['perfect_cheques']} از {n})", interval(
                *summary["perfect_cheque_ci"])],
            ["چک‌هایی که فیلدهای حساس (" + "، ".join(summary["critical_fields"]) + ") همه درست بود",
             f"{pct(summary['critical_ok_rate'])} ({summary['critical_ok_cheques']} از {n})", interval(*summary["critical_ok_ci"])],
            ["میانگین فیلد اشتباه در هر چک",
                f"{summary['mean_errors_per_cheque']:.2f}", ""],
        ],
    ))
    out += ["",
            "«درست» یعنی جواب مدل (پس از نرمال‌سازی) با مقدار تأییدشدهٔ بازبین یکی بود.", ""]

    out += ["## ۲. دقت هر فیلد", ""]
    out.append(md_table(
        ["فیلد", "عنوان", "موجود روی چک", "دقت", "بازهٔ ۹۵٪",
            "اشتباه", "جاافتاده", "اضافه", "CER"],
        [[r.field, r.label, r.n_present, pct(r.acc_present), interval(
            r.ci_low, r.ci_high), r.wrong, r.missed, r.spurious, pct(r.cer)] for r in fields.itertuples()],
    ))
    out += ["", "- **اشتباه:** مقدار هر دو طرف پر است ولی فرق دارد. **جاافتاده:** مدل خالی گذاشته ولی روی چک مقدار بود. **اضافه:** مدل چیزی نوشته ولی فیلد واقعاً خالی بود.",
            "- **CER (نرخ خطای نویسه):** مجموع فاصلهٔ ویرایشی (Levenshtein) تقسیم بر مجموع طول مقدار درست. عدد کوچک‌تر بهتر است.", ""]
    if charts:
        out += ["![دقت هر فیلد](accuracy_by_field.png)",
                "", "![نوع خطاها](error_types.png)", ""]

    out += ["## ۳. آیا اطمینانِ اعلام‌شدهٔ مدل قابل اتکاست؟", ""]
    out.append(md_table(
        ["اطمینان مدل", "تعداد پاسخ", "درست", "دقت", "بازهٔ ۹۵٪"],
        [[r.label, r.n, r.correct, pct(r.accuracy), interval(
            r.ci_low, r.ci_high)] for r in calibration.itertuples()],
    ))
    out += ["",
            "فقط فیلدهایی حساب شده‌اند که حداقل یکی از دو طرف (مدل یا مقدار نهایی) خالی نبود. اگر مدل خوب کالیبره باشد، دقتِ «بالا» باید به‌روشنی از «متوسط» و «پایین» بیشتر باشد.", ""]
    if charts:
        out += ["![کالیبراسیون](calibration.png)", ""]

    out += ["## ۴. قوانین اعتبارسنجی چه کمکی می‌کنند؟", ""]
    total = validation["errors_total"]
    out.append(
        f"از {total} خطای مدل، قوانین {validation['caught_by_any_rule']} مورد ({pct(ratio(validation['caught_by_any_rule'], total))}) را علامت زدند "
        f"({validation['caught_by_error_rule']} مورد با سطح «خطا»). "
        f"{validation['high_confidence_errors']} خطا با اطمینان «بالا» اعلام شده بود و قوانین از این میان "
        f"{validation['high_confidence_errors_caught_by_rules']} مورد را گرفتند."
    )
    out += ["", "### دقت (precision) هر قانون", ""]
    out.append(md_table(
        ["قانون", "تعداد هشدار", "هشدار درست (واقعاً خطا)", "precision"],
        [[r.rule, r.flags, r.real_errors, pct(r.precision)] for r in rules.itertuples()] or [
            ["—", 0, 0, "—"]],
    ))

    out += ["", "## ۵. بازبینی انتخابی: چقدر کار، چقدر خطای پیداشده؟", ""]
    out.append(md_table(
        ["راهبرد", "فیلد برای بازبینی", "سهم از کل",
            "خطاهای پیداشده", "recall", "بازهٔ ۹۵٪ recall"],
        [[r.strategy, r.fields_to_check, pct(r.workload), f"{r.errors_found} از {r.errors_total}", pct(
            r.error_recall), interval(r.recall_ci_low, r.recall_ci_high)] for r in strategies.itertuples()],
    ))
    out += ["", "هر ردیف می‌گوید اگر بازبین فقط همان فیلدها را نگاه می‌کرد، چند درصد خطاها را پیدا می‌کرد. این جدول به انتخاب میان «سرعت» و «ایمنی» کمک می‌کند. توصیهٔ این پروژه برای داده‌های مالی: همهٔ فیلدهای حساس همیشه بازبینی شوند.", ""]
    if charts:
        out += ["![بازبینی انتخابی](review_strategies.png)", ""]

    out += [
        "## ۶. محدودیت‌ها (صادقانه)", "",
        "1. **حقیقت زمینی خودش خطا دارد.** مقدار «درست» همان چیزی است که بازبین تأیید کرد. بازبین‌ها گاهی جواب مدل را بدون دقت می‌پذیرند، پس دقت واقعی مدل احتمالاً کمی کمتر از اعداد بالاست.",
        "2. **تعداد نمونه کم است** و بازهٔ اطمینان‌ها این را نشان می‌دهند. تنوع دست‌خط، بانک و کیفیت تصویر هم در نمونه محدود است.",
        "3. **ویرایش با پیشنهاد سیستم هم «ویرایش» حساب می‌شود.** اگر کاربر دکمهٔ «اعمال اصلاح» را زده باشد، فیلد ویرایش‌شده شمرده می‌شود (درست هم هست، چون جواب اولیهٔ مدل غلط بوده).",
        "4. **قوانین فقط جواب اولیهٔ مدل را می‌سنجند** و بخشی از آن‌ها (مثل کد بانک) به جدول تقریبی بانک‌ها وابسته‌اند.",
        "5. اگر چند مدل (مثلاً اصلی و پشتیبان) در داده‌ها قاطی شده باشند، عددها میانگین آن‌هاست.",
        "",
    ]
    return "\n".join(out)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Evaluate the accuracy of SayadScan from its JSON exports.")
    parser.add_argument(
        "inputs", nargs="+", help="JSON export files, folders, or patterns (e.g. private-data/*.json)")
    parser.add_argument("--out", default="evaluation/results",
                        help="folder for tables, charts and the report (aggregates only)")
    parser.add_argument("--errors-csv", default="private-data/evaluation-errors.csv",
                        help="where to write the wrong values (personal data! keep it git-ignored)")
    parser.add_argument(
        "--model", help="only use records answered by this model (to compare models, run once per model)")
    parser.add_argument("--no-charts", action="store_true",
                        help="skip drawing charts")
    args = parser.parse_args(argv)

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    files = expand_inputs(args.inputs)
    missing = [str(f) for f in files if not f.exists()]
    if missing:
        print("File not found:", ", ".join(missing))
        return 1

    records, skipped = load_records(files)
    if not records:
        print(
            "No valid records found. Export the list with the JSON button in the app first.")
        return 1

    if args.model:
        available = sorted({str(r.get("model", "?")) for r in records})
        records = [r for r in records if r.get("model") == args.model]
        if not records:
            print(
                f"No records answered by model '{args.model}'. Models in the data: {', '.join(available)}")
            return 1

    synthetic = any("SYNTHETIC" in str(r.get("model", "")).upper()
                    for r in records)
    obs = build_observations(records)

    fields = field_table(obs)
    summary = overall_stats(obs)
    calibration = calibration_table(obs)
    strategies = strategy_table(obs)
    rules = rule_precision_table(obs)
    validation = validation_summary(obs)

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    fields.to_csv(out_dir / "field_accuracy.csv",
                  index=False, encoding="utf-8-sig")
    calibration.to_csv(out_dir / "confidence_calibration.csv",
                       index=False, encoding="utf-8-sig")
    strategies.to_csv(out_dir / "review_strategies.csv",
                      index=False, encoding="utf-8-sig")
    rules.to_csv(out_dir / "rule_precision.csv",
                 index=False, encoding="utf-8-sig")
    (out_dir / "summary.json").write_text(
        json.dumps({**summary, "validation": validation, "skipped_records": skipped,
                   "synthetic": synthetic}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    charts = not args.no_charts
    if charts:
        chart_accuracy(fields, out_dir / "accuracy_by_field.png")
        chart_errors(fields, out_dir / "error_types.png")
        chart_calibration(calibration, out_dir / "calibration.png")
        chart_strategies(strategies, out_dir / "review_strategies.png")

    (out_dir / "report.md").write_text(
        build_report(summary, fields, calibration, strategies,
                     rules, validation, synthetic, charts),
        encoding="utf-8",
    )

    errors_path = Path(args.errors_csv)
    errors_path.parent.mkdir(parents=True, exist_ok=True)
    obs[obs["is_error"]][["record_id", "field", "model_value", "final_value", "confidence", "status", "rule_codes"]].to_csv(
        errors_path, index=False, encoding="utf-8-sig"
    )

    print(
        f"Cheques analysed : {summary['n_cheques']} (skipped invalid records: {skipped})")
    print(f"Models           : {', '.join(summary['models'])}")
    print(
        f"Present-field accuracy : {pct(summary['present_field_accuracy'])}  95% CI {interval(*summary['present_field_ci'])}")
    print(f"Perfect cheques        : {pct(summary['perfect_cheque_rate'])}")
    print(
        f"Errors caught by rules : {validation['caught_by_any_rule']} of {validation['errors_total']}")
    print(f"Report  : {out_dir / 'report.md'}")
    print(f"Wrong values (private): {errors_path}")
    if synthetic:
        print("WARNING: synthetic demo data detected - these numbers are NOT real results.")
    if summary["n_cheques"] < 30:
        print("NOTE: fewer than 30 cheques - treat the numbers as rough.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
