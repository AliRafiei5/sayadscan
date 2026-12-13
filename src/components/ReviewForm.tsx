"use client";

import { useMemo, useState } from "react";
import type { ExtractSuccess } from "@/lib/api-types";
import {
  CHEQUE_FIELD_LIST,
  type ChequeFieldKey,
  type FieldKind,
} from "@/lib/cheque-fields";
import {
  createId,
  normalizeValues,
  toConfidenceMap,
  toFormValues,
  type ChequeRecord,
  type ChequeValues,
} from "@/lib/records";
import { countIssues, validateCheque } from "@/lib/validation";

const CONFIDENCE_STYLE = {
  high: {
    label: "اطمینان بالا",
    badge: "bg-emerald-100 text-emerald-800",
    border: "border-slate-300",
  },
  medium: {
    label: "اطمینان متوسط",
    badge: "bg-amber-100 text-amber-800",
    border: "border-amber-400",
  },
  low: {
    label: "اطمینان پایین",
    badge: "bg-red-100 text-red-800",
    border: "border-red-400",
  },
} as const;

const primaryButton =
  "rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50";

/** Persian text is typed right-to-left; digits and codes left-to-right. */
function directionFor(kind: FieldKind): "rtl" | "ltr" {
  return kind === "text" || kind === "select" ? "rtl" : "ltr";
}

interface ReviewFormProps {
  result: ExtractSuccess;
  onConfirm: (record: ChequeRecord) => void;
}

export default function ReviewForm({ result, onConfirm }: ReviewFormProps) {
  // `original` and `confidence` never change; `values` is what the user edits.
  const [original] = useState<ChequeValues>(() => toFormValues(result.data));
  const [confidence] = useState(() => toConfidenceMap(result.data));
  const [values, setValues] = useState<ChequeValues>(original);
  const [reviewed, setReviewed] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  const isCheque = result.data.is_cheque;

  const issues = useMemo(() => validateCheque(values), [values]);
  const { errors: errorCount, warnings: warningCount } = countIssues(issues);

  const editedCount = CHEQUE_FIELD_LIST.filter(
    (field) => values[field.key] !== original[field.key],
  ).length;
  const lessSureCount = CHEQUE_FIELD_LIST.filter(
    (field) => confidence[field.key] !== "high",
  ).length;

  const canConfirm =
    reviewed && isCheque && (errorCount === 0 || acknowledged);

  function setValue(key: ChequeFieldKey, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }));
  }

  function handleConfirm() {
    const finalValues = normalizeValues(values);
    const validation = countIssues(validateCheque(finalValues));
    onConfirm({
      id: createId(),
      confirmedAt: new Date().toISOString(),
      model: result.meta.model,
      values: finalValues,
      original,
      confidence,
      validation,
      acknowledgedErrors: validation.errors > 0,
    });
  }

  return (
    <div className="mt-3">
      {!isCheque && (
        <p
          role="alert"
          className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800"
        >
          این تصویر به نظر چک نیست؛ نتیجه قابل اتکا نیست و تأیید آن ممکن نیست.
        </p>
      )}

      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-full bg-red-100 px-2 py-1 text-red-800">
          {errorCount.toLocaleString("fa-IR")} خطای اعتبارسنجی
        </span>
        <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-800">
          {warningCount.toLocaleString("fa-IR")} هشدار
        </span>
        <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-700">
          {lessSureCount.toLocaleString("fa-IR")} فیلد با اطمینان کمتر از بالا
        </span>
        <span className="rounded-full bg-emerald-100 px-2 py-1 text-emerald-800">
          {editedCount.toLocaleString("fa-IR")} فیلد ویرایش‌شده
        </span>
      </div>

      <p className="mt-3 text-xs leading-6 text-slate-500">
        ارقام و حروف به‌صورت خودکار استاندارد شده‌اند (مثلاً ۱۲۳ ← 123). قوانین
        اعتبارسنجی هنگام ویرایش دوباره بررسی می‌شوند و فقط پیشنهاد می‌دهند؛
        تصمیم نهایی با شماست.
      </p>

      <ul className="mt-4 space-y-4">
        {CHEQUE_FIELD_LIST.map((field) => {
          const value = values[field.key];
          const level = confidence[field.key];
          const style = CONFIDENCE_STYLE[level];
          const edited = value !== original[field.key];
          const fieldIssues = issues[field.key] ?? [];
          const hasError = fieldIssues.some((issue) => issue.severity === "error");
          const inputId = `field-${field.key}`;
          const borderClass = edited
            ? "border-emerald-500"
            : hasError
              ? "border-red-500"
              : style.border;
          const inputClass = `w-full rounded-lg border bg-white px-3 py-2.5 text-base outline-none sm:text-sm transition focus:ring-2 focus:ring-emerald-500 ${borderClass}`;
          const options = field.options ?? [];
          const isKnownOption =
            value === "" || options.some((option) => option.value === value);

          return (
            <li key={field.key}>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor={inputId}
                  className="text-sm font-medium text-slate-700"
                >
                  {field.label}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {edited && (
                    <button
                      type="button"
                      className="rounded-md px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                      onClick={() => setValue(field.key, original[field.key])}
                    >
                      بازگردانی
                    </button>
                  )}
                  {edited && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">
                      ویرایش‌شده
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${style.badge}`}
                  >
                    {style.label}
                  </span>
                </div>
              </div>

              {field.kind === "select" ? (
                <select
                  id={inputId}
                  className={inputClass}
                  value={value}
                  onChange={(event) => setValue(field.key, event.target.value)}
                >
                  <option value="">نامشخص</option>
                  {options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                  {!isKnownOption && (
                    <option value={value}>{value} (غیراستاندارد)</option>
                  )}
                </select>
              ) : (
                <input
                  id={inputId}
                  type="text"
                  className={inputClass}
                  value={value}
                  dir={directionFor(field.kind)}
                  inputMode={field.kind === "digits" ? "numeric" : "text"}
                  placeholder={field.kind === "date" ? "YYYY/MM/DD" : undefined}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setValue(field.key, event.target.value)}
                />
              )}

              {fieldIssues.length > 0 && (
                <ul className="mt-1 space-y-1">
                  {fieldIssues.map((issue, index) => {
                    const suggestion = issue.suggestion;
                    return (
                      <li
                        key={index}
                        className={`text-xs leading-6 ${
                          issue.severity === "error"
                            ? "text-red-700"
                            : "text-amber-800"
                        }`}
                      >
                        <span>
                          {issue.severity === "error" ? "خطا: " : "هشدار: "}
                          {issue.message}
                        </span>
                        {suggestion && (
                          <button
                            type="button"
                            className="ms-2 rounded-md border border-current px-2 py-0.5 font-medium"
                            onClick={() => setValue(field.key, suggestion.value)}
                          >
                            {suggestion.label}
                            {field.kind !== "select" && (
                              <span dir="ltr" className="ms-1 font-mono">
                                {suggestion.value}
                              </span>
                            )}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {result.data.notes && (
        <p
          dir="auto"
          className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-6 text-slate-600"
        >
          توضیح مدل: {result.data.notes}
        </p>
      )}

      <p className="mt-4 text-xs leading-6 text-slate-500">
        مدل: <span dir="ltr">{result.meta.model}</span> · زمان:{" "}
        {(result.meta.durationMs / 1000).toLocaleString("fa-IR", {
          maximumFractionDigits: 1,
        })}{" "}
        ثانیه · تعداد تلاش: {result.meta.attempts.toLocaleString("fa-IR")}
      </p>

      <label className="mt-5 flex items-start gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 accent-emerald-600"
          checked={reviewed}
          onChange={(event) => setReviewed(event.target.checked)}
        />
        <span>همهٔ فیلدها را با تصویر چک مقایسه کردم و درست هستند.</span>
      </label>

      {errorCount > 0 && (
        <label className="mt-3 flex items-start gap-2 text-sm text-red-800">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 accent-red-600"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>
            می‌دانم {errorCount.toLocaleString("fa-IR")} خطای اعتبارسنجی هنوز
            باقی است؛ مقدارها را با چک اصلی تطبیق داده‌ام و همین‌ها درست است.
          </span>
        </label>
      )}

      <button
        type="button"
        className={`${primaryButton} mt-4 w-full`}
        disabled={!canConfirm}
        onClick={handleConfirm}
      >
        تأیید و افزودن به فهرست
      </button>
    </div>
  );
}