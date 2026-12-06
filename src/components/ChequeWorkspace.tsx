"use client";

import { useState } from "react";
import type { ChequeRecord } from "@/lib/records";
import ChequeUploader from "./ChequeUploader";
import RecordsList from "./RecordsList";

export default function ChequeWorkspace() {
  const [records, setRecords] = useState<ChequeRecord[]>([]);
  const [uploaderKey, setUploaderKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  function handleConfirm(record: ChequeRecord) {
    setRecords((previous) => [record, ...previous]);
    // A new `key` makes React build a fresh, empty uploader for the next cheque.
    setUploaderKey((key) => key + 1);
    setNotice("چک تأیید شد و به فهرست پایین صفحه اضافه شد.");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleRemove(id: string) {
    setRecords((previous) => previous.filter((record) => record.id !== id));
  }

  return (
    <div className="space-y-8">
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"
        >
          <span>
            {notice}{" "}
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
      <RecordsList records={records} onRemove={handleRemove} />
    </div>
  );
}