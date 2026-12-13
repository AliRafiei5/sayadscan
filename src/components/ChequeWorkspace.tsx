"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { ChequeRecord } from "@/lib/records";
import {
  addRecord,
  clearRecords,
  getServerSnapshot,
  getSnapshot,
  removeRecord,
  subscribe,
} from "@/lib/records-store";
import BatchPanel from "./BatchPanel";
import ChequeUploader from "./ChequeUploader";
import RecordsList from "./RecordsList";

interface Notice {
  text: string;
  warning: boolean;
}

type Mode = "single" | "batch";

const MODES: { value: Mode; label: string }[] = [
  { value: "single", label: "یک چک" },
  { value: "batch", label: "چند چک (دسته‌ای)" },
];

export default function ChequeWorkspace() {
  // The list lives in the browser's localStorage; React re-renders when it changes.
  const records = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [mode, setMode] = useState<Mode>("single");
  const [uploaderKey, setUploaderKey] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);

  // A success popup closes by itself; a warning stays until the user closes it.
  useEffect(() => {
    if (!notice || notice.warning) return;
    const id = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(id);
  }, [notice]);

  function viewRecords() {
    setNotice(null);
    document.getElementById("records")?.scrollIntoView({ behavior: "smooth" });
  }

  /** Saves a confirmed cheque and tells the user whether saving worked. */
  function saveRecord(record: ChequeRecord) {
    const saved = addRecord(record);
    setNotice(
      saved
        ? { text: "چک تأیید شد و در مرورگر ذخیره شد.", warning: false }
        : {
            text: "چک تأیید شد، اما ذخیره در مرورگر ممکن نشد (حافظه پر است یا مرورگر آن را مسدود کرده). همین حالا از فهرست خروجی بگیرید.",
            warning: true,
          },
    );
  }

  function handleSingleConfirm(record: ChequeRecord) {
    saveRecord(record);
    // A new `key` makes React build a fresh, empty uploader for the next cheque.
    setUploaderKey((key) => key + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="space-y-8">
      <div
        role="group"
        aria-label="حالت کار"
        className="mx-auto grid w-full max-w-sm grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
      >
        {MODES.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={mode === item.value}
            onClick={() => setMode(item.value)}
            className={`rounded-lg px-3 py-2.5 text-sm font-medium transition ${
              mode === item.value
                ? "bg-white text-emerald-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <p className="rounded-xl bg-amber-50 p-3 text-xs leading-6 text-amber-900">
        فقط چک‌های نمونه یا جعلی بارگذاری کنید. تصویر برای خواندن به سرویس Gemini
        گوگل ارسال می‌شود (در پلن رایگان ممکن است برای بهبود محصولات گوگل استفاده
        شود) و روی سرور ما ذخیره نمی‌شود.
      </p>

      {notice && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center p-4">
          <div
            role="status"
            className={`toast-in pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border p-4 shadow-lg ${
              notice.warning
                ? "border-amber-200 bg-amber-50 text-amber-900"
                : "border-emerald-200 bg-emerald-50 text-emerald-900"
            }`}
          >
            <span
              aria-hidden="true"
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm text-white ${
                notice.warning ? "bg-amber-600" : "bg-emerald-600"
              }`}
            >
              {notice.warning ? "!" : "✓"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm leading-6">{notice.text}</p>
              <button
                type="button"
                className="mt-2 rounded-lg bg-white/70 px-3 py-1.5 text-xs font-semibold hover:bg-white"
                onClick={viewRecords}
              >
                مشاهدهٔ فهرست
              </button>
            </div>
            <button
              type="button"
              aria-label="بستن"
              className="rounded-md px-2 text-xl leading-6 hover:bg-black/5"
              onClick={() => setNotice(null)}
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Both panels stay mounted (only hidden), so a running batch is not lost when you switch tabs. */}
      <div className={mode === "single" ? "" : "hidden"}>
        <ChequeUploader key={uploaderKey} onConfirm={handleSingleConfirm} />
      </div>
      <div className={mode === "batch" ? "" : "hidden"}>
        <BatchPanel onConfirm={saveRecord} />
      </div>

      <RecordsList
        records={records}
        onRemove={removeRecord}
        onClear={clearRecords}
      />
    </div>
  );
}