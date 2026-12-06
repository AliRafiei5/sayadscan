"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { ExtractApiResponse } from "@/lib/api-types";
import { CHEQUE_FIELDS } from "@/lib/cheque-fields";
import { extractCheque } from "@/lib/extract-client";
import { compressImage } from "@/lib/image-utils";

type Status = "idle" | "compressing" | "ready" | "extracting" | "done";
type Success = Extract<ExtractApiResponse, { ok: true }>;

const MAX_ORIGINAL_BYTES = 25 * 1024 * 1024;

const CONFIDENCE_STYLE = {
  high: { label: "اطمینان بالا", className: "bg-emerald-100 text-emerald-800" },
  medium: { label: "اطمینان متوسط", className: "bg-amber-100 text-amber-800" },
  low: { label: "اطمینان پایین", className: "bg-red-100 text-red-800" },
} as const;

const primaryButton =
  "rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024).toLocaleString("fa-IR")} کیلوبایت`;
  }
  const megabytes = (bytes / (1024 * 1024)).toLocaleString("fa-IR", {
    maximumFractionDigits: 1,
  });
  return `${megabytes} مگابایت`;
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent"
    />
  );
}

export default function ChequeUploader() {
  const [status, setStatus] = useState<Status>("idle");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sizes, setSizes] = useState<{ before: number; after: number } | null>(
    null,
  );
  const [result, setResult] = useState<Success | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [dragging, setDragging] = useState(false);

  const previewRef = useRef<string | null>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const busy = status === "compressing" || status === "extracting";

  // Free the preview URL when the component disappears.
  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  // Count the seconds while waiting for the answer.
  useEffect(() => {
    if (status !== "extracting") return;
    const id = setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(id);
  }, [status]);

  async function handleFile(selected: File | undefined) {
    if (!selected) return;

    setError(null);
    setResult(null);

    if (!selected.type.startsWith("image/")) {
      setError("فقط فایل تصویری (JPG، PNG یا WEBP) انتخاب کنید.");
      return;
    }
    if (selected.size > MAX_ORIGINAL_BYTES) {
      setError("حجم فایل بیش از ۲۵ مگابایت است.");
      return;
    }

    setStatus("compressing");
    try {
      const compressed = await compressImage(selected);

      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      const url = URL.createObjectURL(compressed);
      previewRef.current = url;

      setPreviewUrl(url);
      setFile(compressed);
      setSizes({ before: selected.size, after: compressed.size });
      setStatus("ready");
    } catch (err) {
      console.error(err);
      setError(
        "این تصویر قابل پردازش نیست. یک عکس JPG یا PNG دیگر امتحان کنید.",
      );
      setStatus(previewRef.current ? "ready" : "idle");
    }
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    event.target.value = ""; // allows choosing the same file again
    void handleFile(selected);
  }

  async function handleExtract() {
    if (!file) return;

    setError(null);
    setResult(null);
    setElapsed(0);
    setStatus("extracting");

    const response = await extractCheque(file);

    if (response.ok) {
      setResult(response);
      setStatus("done");
    } else {
      setError(response.error);
      setStatus("ready");
    }
  }

  function reset() {
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    setPreviewUrl(null);
    setFile(null);
    setSizes(null);
    setResult(null);
    setError(null);
    setStatus("idle");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* ------------------------- Upload card ------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold">۱. بارگذاری چک</h2>

        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-900">
          فقط چک‌های نمونه یا جعلی بارگذاری کنید. تصویر برای خواندن به سرویس
          Gemini گوگل ارسال می‌شود (در پلن رایگان ممکن است برای بهبود محصولات
          گوگل استفاده شود) و روی سرور ما ذخیره نمی‌شود.
        </p>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void handleFile(event.dataTransfer.files?.[0]);
          }}
          className={`mt-4 flex min-h-56 flex-col items-center justify-center rounded-xl border-2 border-dashed p-3 text-center transition ${
            dragging
              ? "border-emerald-500 bg-emerald-50"
              : "border-slate-300 bg-slate-50"
          }`}
        >
          {status === "compressing" ? (
            <div className="flex flex-col items-center gap-3">
              <Spinner />
              <p className="text-sm text-slate-600">در حال آماده‌سازی تصویر…</p>
            </div>
          ) : previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt="پیش‌نمایش چک"
              className="max-h-96 w-full rounded-lg object-contain"
            />
          ) : (
            <p className="max-w-xs text-sm leading-7 text-slate-500">
              تصویر چک را اینجا رها کنید یا با دکمه‌های زیر یک عکس یا اسکن
              انتخاب کنید.
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={secondaryButton}
            disabled={busy}
            onClick={() => galleryInputRef.current?.click()}
          >
            انتخاب فایل
          </button>
          <button
            type="button"
            className={secondaryButton}
            disabled={busy}
            onClick={() => cameraInputRef.current?.click()}
          >
            گرفتن عکس
          </button>
          {previewUrl && (
            <button
              type="button"
              className={secondaryButton}
              disabled={busy}
              onClick={reset}
            >
              حذف تصویر
            </button>
          )}
        </div>

        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={onInputChange}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={onInputChange}
        />

        {sizes && (
          <p className="mt-3 text-xs text-slate-500">
            حجم تصویر ارسالی: {formatSize(sizes.after)} (قبل از فشرده‌سازی:{" "}
            {formatSize(sizes.before)})
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800"
          >
            {error}
          </p>
        )}

        <button
          type="button"
          className={`${primaryButton} mt-5 w-full`}
          disabled={!file || busy}
          onClick={handleExtract}
        >
          {status === "extracting" ? "در حال خواندن…" : "استخراج اطلاعات"}
        </button>
      </section>

      {/* ------------------------- Result card ------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold">۲. نتیجه</h2>

        {status === "extracting" && (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <Spinner />
            <p className="text-sm text-slate-700">
              در حال خواندن چک… {elapsed.toLocaleString("fa-IR")} ثانیه
            </p>
            <p className="text-xs text-slate-500">
              ممکن است تا حدود یک دقیقه طول بکشد.
            </p>
          </div>
        )}

        {status !== "extracting" && !result && (
          <p className="py-12 text-center text-sm leading-7 text-slate-500">
            پس از بارگذاری تصویر و زدن دکمهٔ «استخراج اطلاعات»، نتیجه اینجا
            نمایش داده می‌شود.
          </p>
        )}

        {result && status !== "extracting" && (
          <div className="mt-3">
            {!result.data.is_cheque && (
              <p
                role="alert"
                className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800"
              >
                این تصویر به نظر چک نیست؛ نتیجه قابل اتکا نیست.
              </p>
            )}

            <ul className="divide-y divide-slate-100">
              {CHEQUE_FIELDS.map((field) => {
                const item = result.data.fields[field.key];
                const style = CONFIDENCE_STYLE[item.confidence];
                return (
                  <li
                    key={field.key}
                    className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <span className="text-sm text-slate-500">{field.label}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        dir="auto"
                        className={`font-medium break-all ${
                          item.value === null ? "text-slate-400" : ""
                        }`}
                      >
                        {item.value ?? "خوانده نشد"}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${style.className}`}
                      >
                        {style.label}
                      </span>
                    </div>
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
            <p className="mt-2 rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-900">
              این نتایج هنوز اعتبارسنجی نشده‌اند و قابل ویرایش نیستند. اعتبارسنجی
              و فرم بازبینی در قدم‌های بعد اضافه می‌شوند.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}