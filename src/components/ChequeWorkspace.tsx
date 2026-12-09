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
        className="mx-auto flex w-fit gap-1 rounded-xl bg-slate-100 p-1"
      >
        {MODES.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={mode === item.value}
            onClick={() => setMode(item.value)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              mode === item.value
                ? "bg-white text-emerald-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {notice && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-xl p-3 text-sm ${
            notice.warning
              ? "bg-amber-50 text-amber-900"
              : "bg-emerald-50 text-emerald-900"
          }`}
        >
          <span>
            {notice.text}{" "}
            <a href="#records" className="underline">
              مشاهدهٔ فهرست
            </a>
          </span>
          <button
            type="button"
            className="text-xs underline"
            onClick={() => setNotice(null)}
          >
            بستن
          </button>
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