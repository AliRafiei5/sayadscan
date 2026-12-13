"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { ExtractSuccess } from "@/lib/api-types";
import { extractCheque } from "@/lib/extract-client";
import { compressImage } from "@/lib/image-utils";
import type { ChequeRecord } from "@/lib/records";
import ReviewForm from "./ReviewForm";

type Status = "idle" | "compressing" | "ready" | "extracting" | "done";

const MAX_ORIGINAL_BYTES = 25 * 1024 * 1024;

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

interface ChequeUploaderProps {
  onConfirm: (record: ChequeRecord) => void;
}

export default function ChequeUploader({ onConfirm }: ChequeUploaderProps) {
  const [status, setStatus] = useState<Status>("idle");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sizes, setSizes] = useState<{ before: number; after: number } | null>(
    null,
  );
  const [result, setResult] = useState<ExtractSuccess | null>(null);
  const [resultKey, setResultKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [dragging, setDragging] = useState(false);

  const previewRef = useRef<string | null>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLElement>(null);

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
    // On phones the result card is below the upload card, so bring it into view.
    if (window.innerWidth < 1024) {
      setTimeout(
        () => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
        50,
      );
    }

    const response = await extractCheque(file);

    if (response.ok) {
      setResult(response);
      setResultKey((key) => key + 1); // new key = the review form starts fresh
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
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-4 lg:self-start">
        <h2 className="font-semibold">۱. بارگذاری چک</h2>


        <div
          onClick={() => {
            if (!previewUrl && !busy) galleryInputRef.current?.click();
          }}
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
          className={`mt-4 flex min-h-56 flex-col items-center justify-center rounded-xl border-2 border-dashed p-3 text-center transition ${previewUrl ? "" : "cursor-pointer"} ${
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
              className="max-h-80 sm:max-h-[32rem] w-full rounded-lg object-contain"
            />
          ) : (
            <p className="max-w-xs text-sm leading-7 text-slate-500">
              برای انتخاب عکس یا اسکن چک اینجا بزنید، یا فایل را رها کنید.
            </p>
          )}
        </div>

        {previewUrl && (
          <a
            href={previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-block rounded-md px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
          >
            باز کردن تصویر در تب جدید (برای بزرگنمایی)
          </a>
        )}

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
            className={`${secondaryButton} hidden pointer-coarse:block`}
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
          {status === "extracting"
            ? "در حال خواندن…"
            : status === "done"
              ? "استخراج دوباره"
              : "استخراج اطلاعات"}
        </button>
        {status === "done" && (
          <p className="mt-2 text-xs text-slate-500">
            با استخراج دوباره، ویرایش‌های فعلی پاک می‌شود.
          </p>
        )}
      </section>

      {/* ------------------------- Result card ------------------------- */}
      <section
        ref={resultRef}
        className={`scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${
          status === "extracting" || result ? "" : "hidden lg:block"
        }`}
      >
        <h2 className="font-semibold">۲. بازبینی و تأیید</h2>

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
            پس از بارگذاری تصویر و زدن دکمهٔ «استخراج اطلاعات»، فرم بازبینی
            اینجا نمایش داده می‌شود.
          </p>
        )}

        {result && status !== "extracting" && (
          <ReviewForm key={resultKey} result={result} onConfirm={onConfirm} />
        )}
      </section>
    </div>
  );
}