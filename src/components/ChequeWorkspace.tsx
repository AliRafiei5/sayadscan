"use client";

import { useState, useSyncExternalStore } from "react";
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
  const [saveFailed, setSaveFailed] = useState(false);

  /** Saves a confirmed cheque; only a failed save is reported to the user. */
  function saveRecord(record: ChequeRecord) {
    setSaveFailed(!addRecord(record));
  }

  function handleSingleConfirm(record: ChequeRecord) {
    saveRecord(record);
    // A new `key` makes React build a fresh, empty uploader for the next cheque.
    setUploaderKey((key) => key + 1);
    // The form disappears and the page gets shorter. Jump once to the list
    // (no animation) so the new row is in view, instead of the page
    // collapsing and then scrolling up, which looks like a refresh.
    requestAnimationFrame(() => {
      document.getElementById("records")?.scrollIntoView({ behavior: "instant", block: "start" });
    });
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

      {saveFailed && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm leading-7 text-amber-900">
          چک تأیید شد، اما ذخیره در مرورگر ممکن نشد (حافظه پر است یا مرورگر آن را
          مسدود کرده). همین حالا از فهرست خروجی بگیرید.
        </p>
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