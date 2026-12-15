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

export default function ChequeWorkspace() {
  // The list lives in the browser's localStorage; React re-renders when it changes.
  const records = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [uploaderKey, setUploaderKey] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);

  /** Saves a confirmed cheque; only a failed save is reported to the user. */
  function handleConfirm(record: ChequeRecord) {
    setSaveFailed(!addRecord(record));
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

      <ChequeUploader key={uploaderKey} onConfirm={handleConfirm} />

      <RecordsList
        records={records}
        onRemove={removeRecord}
        onClear={clearRecords}
      />
    </div>
  );
}