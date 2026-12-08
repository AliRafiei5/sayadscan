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
import ChequeUploader from "./ChequeUploader";
import RecordsList from "./RecordsList";

interface Notice {
  text: string;
  warning: boolean;
}

export default function ChequeWorkspace() {
  // The list lives in the browser's localStorage; React re-renders when it changes.
  const records = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [uploaderKey, setUploaderKey] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);

  function handleConfirm(record: ChequeRecord) {
    const saved = addRecord(record);
    // A new `key` makes React build a fresh, empty uploader for the next cheque.
    setUploaderKey((key) => key + 1);
    setNotice(
      saved
        ? { text: "چک تأیید شد و در مرورگر ذخیره شد.", warning: false }
        : {
            text: "چک تأیید شد، اما ذخیره در مرورگر ممکن نشد (حافظه پر است یا مرورگر آن را مسدود کرده). همین حالا از فهرست خروجی بگیرید.",
            warning: true,
          },
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="space-y-8">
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

      <ChequeUploader key={uploaderKey} onConfirm={handleConfirm} />
      <RecordsList
        records={records}
        onRemove={removeRecord}
        onClear={clearRecords}
      />
    </div>
  );
}