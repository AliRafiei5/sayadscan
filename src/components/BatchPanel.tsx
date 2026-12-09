"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { ExtractSuccess } from "@/lib/api-types";
import {
  DEFAULT_QUEUE_CONFIG,
  processQueue,
  type ItemStatus,
  type Outcome,
  type QueueEvent,
} from "@/lib/batch-queue";
import { extractCheque } from "@/lib/extract-client";
import { compressImage } from "@/lib/image-utils";
import { createId, type ChequeRecord } from "@/lib/records";
import ReviewForm from "./ReviewForm";

interface BatchItem {
  id: string;
  name: string;
  previewUrl: string | null;
  status: ItemStatus;
  error: string | null;
  result: ExtractSuccess | null;
  /** The resized image is ready, so this cheque can be (re)queued. */
  ready: boolean;
}

type RunState = "idle" | "running" | "daily-limit";

const MAX_BATCH = 40;
const MAX_ORIGINAL_BYTES = 25 * 1024 * 1024;
const SECONDS_PER_CHEQUE = DEFAULT_QUEUE_CONFIG.minIntervalMs / 1000;

const STATUS_LABEL: Record<ItemStatus, { text: string; className: string }> = {
  preparing: { text: "در حال آماده‌سازی…", className: "bg-slate-100 text-slate-700" },
  queued: { text: "در صف", className: "bg-slate-100 text-slate-700" },
  running: { text: "در حال خواندن…", className: "bg-sky-100 text-sky-800" },
  waiting: { text: "منتظر سقف دقیقه‌ای", className: "bg-amber-100 text-amber-800" },
  done: { text: "آمادهٔ بازبینی", className: "bg-emerald-100 text-emerald-800" },
  failed: { text: "ناموفق", className: "bg-red-100 text-red-800" },
  confirmed: { text: "تأیید شد ✓", className: "bg-emerald-600 text-white" },
};

const primaryButton =
  "rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

const fa = (value: number) => value.toLocaleString("fa-IR");

/** Waits `ms` milliseconds, or less if the signal is aborted. */
function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

interface BatchPanelProps {
  onConfirm: (record: ChequeRecord) => void;
}

export default function BatchPanel({ onConfirm }: BatchPanelProps) {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [runState, setRunState] = useState<RunState>("idle");
  const [waitSeconds, setWaitSeconds] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  // Files and preview URLs are not React state: they are large objects that never need a re-render.
  const filesRef = useRef(new Map<string, File>());
  const urlsRef = useRef(new Map<string, string>());
  const cancelRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // On unmount: stop the queue and free the preview URLs.
  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      cancelRef.current = true;
      abortRef.current?.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const isRunning = runState === "running";
  const queuedCount = items.filter((item) => item.status === "queued").length;
  const doneCount = items.filter((item) => item.status === "done").length;
  const confirmedCount = items.filter((item) => item.status === "confirmed").length;
  const failedCount = items.filter((item) => item.status === "failed").length;
  const retryableCount = items.filter((item) => item.status === "failed" && item.ready).length;
  const processed = doneCount + confirmedCount + failedCount;
  const percent = items.length === 0 ? 0 : Math.round((processed / items.length) * 100);

  const reviewing = items.find((item) => item.id === reviewingId && item.result !== null) ?? null;

  function updateItem(id: string, patch: Partial<BatchItem>) {
    setItems((previous) =>
      previous.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  /* ----------------------------- Adding images ----------------------------- */

  async function addFiles(fileList: FileList | File[] | null | undefined) {
    if (!fileList) return;
    const images = Array.from(fileList).filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) {
      setMessage("هیچ فایل تصویری انتخاب نشد.");
      return;
    }

    const room = Math.max(MAX_BATCH - items.length, 0);
    const accepted = images.slice(0, room);
    setMessage(
      accepted.length < images.length
        ? `حداکثر ${fa(MAX_BATCH)} تصویر در هر دسته مجاز است؛ ${fa(images.length - accepted.length)} تصویر اضافه نشد.`
        : null,
    );
    if (accepted.length === 0) return;

    const created = accepted.map((file) => ({
      file,
      item: {
        id: createId(),
        name: file.name,
        previewUrl: null,
        status: "preparing" as ItemStatus,
        error: null,
        result: null,
        ready: false,
      } satisfies BatchItem,
    }));
    setItems((previous) => [...previous, ...created.map((entry) => entry.item)]);

    // Resize one by one (keeps memory low).
    for (const { file, item } of created) {
      if (file.size > MAX_ORIGINAL_BYTES) {
        updateItem(item.id, { status: "failed", error: "حجم فایل بیش از ۲۵ مگابایت است." });
        continue;
      }
      try {
        const compressed = await compressImage(file);
        const url = URL.createObjectURL(compressed);
        filesRef.current.set(item.id, compressed);
        urlsRef.current.set(item.id, url);
        updateItem(item.id, { previewUrl: url, status: "queued", ready: true });
      } catch (error) {
        console.error(error);
        updateItem(item.id, { status: "failed", error: "این تصویر قابل پردازش نیست." });
      }
    }
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = ""; // allows choosing the same files again
    void addFiles(selected);
  }

  /* ------------------------------- The queue ------------------------------- */

  async function runItem(id: string): Promise<Outcome> {
    const file = filesRef.current.get(id);
    if (!file) return { kind: "failure", message: "تصویر آماده نیست." };

    const response = await extractCheque(file);
    if (response.ok) {
      updateItem(id, { result: response });
      return { kind: "success" };
    }
    return { kind: "failure", message: response.error, rateLimit: response.rateLimit };
  }

  function handleEvent(event: QueueEvent) {
    switch (event.type) {
      case "start":
        updateItem(event.id, { status: "running", error: null });
        break;
      case "done":
        updateItem(event.id, { status: "done" });
        break;
      case "failed":
        updateItem(event.id, { status: "failed", error: event.message });
        break;
      case "rate-limited":
        updateItem(event.id, { status: "waiting" });
        break;
      case "daily-limit":
        updateItem(event.id, { status: "queued" });
        setMessage(event.message);
        break;
    }
  }

  async function wait(ms: number, reason: "pace" | "rate-limit", signal: AbortSignal) {
    if (reason === "pace") {
      await delay(ms, signal);
      return;
    }
    // A long wait: show a countdown.
    const end = Date.now() + ms;
    while (!signal.aborted) {
      const left = end - Date.now();
      if (left <= 0) break;
      setWaitSeconds(Math.ceil(left / 1000));
      await delay(Math.min(1000, left), signal);
    }
    setWaitSeconds(null);
  }

  async function startQueue() {
    const ids = items.filter((item) => item.status === "queued").map((item) => item.id);
    if (ids.length === 0 || isRunning) return;

    cancelRef.current = false;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunState("running");
    setMessage(null);

    const result = await processQueue(ids, {
      now: () => Date.now(),
      isCancelled: () => cancelRef.current,
      wait: (ms, reason) => wait(ms, reason, controller.signal),
      run: runItem,
      onEvent: handleEvent,
    });

    setWaitSeconds(null);
    // Anything that was interrupted goes back to the queue.
    setItems((previous) =>
      previous.map((item) =>
        item.status === "running" || item.status === "waiting"
          ? { ...item, status: "queued" }
          : item,
      ),
    );
    setRunState(result === "daily-limit" ? "daily-limit" : "idle");
    if (result === "cancelled") {
      setMessage("پردازش متوقف شد؛ چک‌های باقی‌مانده در صف ماندند.");
    } else if (result === "finished") {
      setMessage("پردازش صف تمام شد.");
    }
  }

  function stopQueue() {
    cancelRef.current = true;
    abortRef.current?.abort();
  }

  /* ------------------------------ Item actions ------------------------------ */

  function requeue(id: string) {
    updateItem(id, { status: "queued", error: null });
    setRunState((current) => (current === "daily-limit" ? "idle" : current));
  }

  function requeueAllFailed() {
    setItems((previous) =>
      previous.map((item) =>
        item.status === "failed" && item.ready
          ? { ...item, status: "queued", error: null }
          : item,
      ),
    );
  }

  function removeItem(id: string) {
    const url = urlsRef.current.get(id);
    if (url) URL.revokeObjectURL(url);
    urlsRef.current.delete(id);
    filesRef.current.delete(id);
    setItems((previous) => previous.filter((item) => item.id !== id));
    setReviewingId((current) => (current === id ? null : current));
  }

  function clearAll() {
    urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    urlsRef.current.clear();
    filesRef.current.clear();
    setItems([]);
    setReviewingId(null);
    setMessage(null);
    setRunState("idle");
  }

  function openReview(id: string) {
    setReviewingId(id);
    setTimeout(() => {
      document.getElementById("batch-review")?.scrollIntoView({ behavior: "smooth" });
    }, 50);
  }

  function handleReviewConfirm(record: ChequeRecord) {
    if (!reviewing) return;
    onConfirm(record);
    const next = items.find((item) => item.id !== reviewing.id && item.status === "done");
    updateItem(reviewing.id, { status: "confirmed" });
    setReviewingId(next ? next.id : null);
  }

  /* --------------------------------- Render --------------------------------- */

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold">۱. انتخاب چند تصویر</h2>

        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-900">
          فقط چک‌های نمونه یا جعلی بارگذاری کنید. تصاویر برای خواندن به سرویس
          Gemini گوگل ارسال می‌شوند (در پلن رایگان ممکن است برای بهبود محصولات
          گوگل استفاده شوند) و روی سرور ما ذخیره نمی‌شوند.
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
            void addFiles(event.dataTransfer.files);
          }}
          className={`mt-4 flex min-h-32 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-4 text-center transition ${
            dragging ? "border-emerald-500 bg-emerald-50" : "border-slate-300 bg-slate-50"
          }`}
        >
          <p className="max-w-md text-sm leading-7 text-slate-500">
            چند تصویر چک را اینجا رها کنید یا از دکمه انتخاب کنید (حداکثر{" "}
            {fa(MAX_BATCH)} تصویر در هر دسته).
          </p>
          <button
            type="button"
            className={secondaryButton}
            onClick={() => inputRef.current?.click()}
          >
            انتخاب تصاویر
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={onInputChange}
        />

        <p className="mt-3 text-xs leading-6 text-slate-500">
          برای رعایت سقف دقیقه‌ای پلن رایگان، هر چک حداقل {fa(SECONDS_PER_CHEQUE)}{" "}
          ثانیه بعد از قبلی فرستاده می‌شود (یعنی حدود {fa(Math.round(60 / SECONDS_PER_CHEQUE))}{" "}
          چک در دقیقه). اگر سقف دقیقه‌ای پر شد، خودکار صبر و دوباره تلاش می‌شود؛ اگر
          سقف روزانه پر شد، صف متوقف می‌شود و چک‌ها در صف می‌مانند. تصاویر و نتیجه‌ها
          فقط تا بستن یا رفرش صفحه نگه داشته می‌شوند؛ هر چک تأییدشده در فهرست پایین
          ذخیره می‌شود.
        </p>

        {message && (
          <p role="status" className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
            {message}
          </p>
        )}
      </section>

      {items.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">۲. صف پردازش ({fa(items.length)} تصویر)</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={primaryButton}
                disabled={queuedCount === 0 || isRunning}
                onClick={startQueue}
              >
                {isRunning
                  ? "در حال پردازش…"
                  : `شروع پردازش (${fa(queuedCount)} در صف)`}
              </button>
              {isRunning && (
                <button type="button" className={secondaryButton} onClick={stopQueue}>
                  توقف
                </button>
              )}
              {retryableCount > 0 && !isRunning && (
                <button type="button" className={secondaryButton} onClick={requeueAllFailed}>
                  ناموفق‌ها را دوباره در صف بگذار ({fa(retryableCount)})
                </button>
              )}
              <button
                type="button"
                className={secondaryButton}
                disabled={isRunning}
                onClick={clearAll}
              >
                پاک کردن فهرست
              </button>
            </div>
          </div>

          <div className="mt-4" aria-live="polite">
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${percent}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-slate-600">
              {fa(processed)} از {fa(items.length)} پردازش شد · {fa(doneCount)} آمادهٔ
              بازبینی · {fa(confirmedCount)} تأییدشده · {fa(failedCount)} ناموفق
            </p>
          </div>

          {waitSeconds !== null && (
            <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              سقف دقیقه‌ای پر شده است؛ {fa(waitSeconds)} ثانیه صبر می‌کنیم و دوباره
              تلاش می‌کنیم…
            </p>
          )}

          {runState === "daily-limit" && (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm leading-7 text-red-800">
              سقف روزانه پر شد و صف متوقف شد. چک‌های پردازش‌نشده در صف مانده‌اند.
              بعد از ریست سهمیه (معمولاً نیمهٔ شب به وقت Pacific) یا بعد از عوض
              کردن مدل در تنظیمات سرور، دوباره «شروع پردازش» را بزنید. در این فاصله
              می‌توانید چک‌های آمادهٔ بازبینی را تأیید کنید.
            </p>
          )}

          <ul className="mt-4 divide-y divide-slate-100">
            {items.map((item) => {
              const status = STATUS_LABEL[item.status];
              const locked =
                item.status === "preparing" ||
                item.status === "running" ||
                item.status === "waiting";
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                  {item.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.previewUrl}
                      alt=""
                      className="h-14 w-14 rounded-lg border border-slate-200 object-cover"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-lg bg-slate-100" />
                  )}

                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="truncate text-sm font-medium">
                      {item.name}
                    </p>
                    {item.error && (
                      <p className="mt-1 text-xs leading-5 text-red-700">{item.error}</p>
                    )}
                  </div>

                  <span className={`rounded-full px-2 py-0.5 text-xs ${status.className}`}>
                    {status.text}
                  </span>

                  <div className="flex flex-wrap gap-2 text-xs">
                    {item.status === "done" && (
                      <button
                        type="button"
                        className="rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
                        onClick={() => openReview(item.id)}
                      >
                        بازبینی
                      </button>
                    )}
                    {item.status === "failed" && item.ready && !isRunning && (
                      <button
                        type="button"
                        className="text-emerald-700 underline"
                        onClick={() => requeue(item.id)}
                      >
                        دوباره در صف
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-red-700 underline disabled:opacity-40"
                      disabled={locked}
                      onClick={() => removeItem(item.id)}
                    >
                      حذف
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {reviewing && reviewing.result && (
        <section id="batch-review" className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-4 lg:self-start">
            <h2 dir="auto" className="truncate font-semibold">
              تصویر: {reviewing.name}
            </h2>
            {reviewing.previewUrl && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={reviewing.previewUrl}
                  alt="تصویر چک در حال بازبینی"
                  className="mt-3 max-h-[32rem] w-full rounded-lg object-contain"
                />
                <a
                  href={reviewing.previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-block text-xs text-emerald-700 underline"
                >
                  باز کردن تصویر در تب جدید (برای بزرگنمایی)
                </a>
              </>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold">۳. بازبینی و تأیید</h2>
            <p className="mt-2 text-xs leading-6 text-slate-500">
              بعد از تأیید، چک بعدیِ آمادهٔ بازبینی خودکار باز می‌شود. با رفتن به
              چک دیگر، ویرایش‌های تأییدنشدهٔ این چک از بین می‌رود.
            </p>
            <ReviewForm
              key={reviewing.id}
              result={reviewing.result}
              onConfirm={handleReviewConfirm}
            />
          </div>
        </section>
      )}
    </div>
  );
}