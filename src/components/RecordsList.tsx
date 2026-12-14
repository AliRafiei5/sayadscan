"use client";

import { useState } from "react";
import { downloadBlob, exportFileName } from "@/lib/download";
import { countEdited, toCsv, toJson, toXlsx } from "@/lib/export";
import type { ChequeRecord } from "@/lib/records";

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const UNIT_LABEL: Record<string, string> = { rial: "ریال", toman: "تومان" };

const primaryButton =
  "rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

function formatAmount(raw: string): string {
  if (/^\d{1,15}$/.test(raw)) return Number(raw).toLocaleString("fa-IR");
  return raw === "" ? "—" : raw;
}

/** Shows how clean the cheque was when the reviewer confirmed it. */
function ValidationBadge({ record }: { record: ChequeRecord }) {
  const errors = record.validation?.errors ?? 0;
  const warnings = record.validation?.warnings ?? 0;

  if (record.acknowledgedErrors && errors > 0) {
    return (
      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">
        با {errors.toLocaleString("fa-IR")} خطا تأیید شد
      </span>
    );
  }
  if (warnings > 0) {
    return (
      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
        {warnings.toLocaleString("fa-IR")} هشدار
      </span>
    );
  }
  return (
    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">
      بدون مشکل
    </span>
  );
}

interface RecordsListProps {
  records: ChequeRecord[];
  onRemove: (id: string) => void;
  onClear: () => void;
}

export default function RecordsList({
  records,
  onRemove,
  onClear,
}: RecordsListProps) {
  const [confirmingClear, setConfirmingClear] = useState(false);
  const isEmpty = records.length === 0;

  function exportXlsx() {
    const blob = new Blob([toXlsx(records)], { type: XLSX_MIME });
    downloadBlob(blob, exportFileName("xlsx"));
  }

  function exportCsv() {
    const blob = new Blob([toCsv(records)], { type: "text/csv;charset=utf-8" });
    downloadBlob(blob, exportFileName("csv"));
  }

  function exportJson() {
    const text = toJson(records, new Date().toISOString());
    const blob = new Blob([text], { type: "application/json;charset=utf-8" });
    downloadBlob(blob, exportFileName("json"));
  }

  return (
    <section
      id="records"
      className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">
          چک‌های تأییدشده ({records.length.toLocaleString("fa-IR")})
        </h2>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          <button
            type="button"
            className={`${primaryButton} col-span-2 sm:col-span-1`}
            disabled={isEmpty}
            onClick={exportXlsx}
          >
            دانلود Excel
          </button>
          <button
            type="button"
            className={secondaryButton}
            disabled={isEmpty}
            onClick={exportCsv}
          >
            CSV
          </button>
          <button
            type="button"
            className={secondaryButton}
            disabled={isEmpty}
            onClick={exportJson}
          >
            JSON
          </button>
        </div>
      </div>

      <p className="mt-3 text-xs leading-6 text-slate-500">
        داده‌ها فقط در همین مرورگر ذخیره می‌شوند و تصویر چک هیچ‌جا نگهداری
        نمی‌شود؛ پس از هر نوبت کار خروجی بگیرید. فایل Excel دو برگه دارد: مقدارهای
        تأییدشده و جواب مدل در برابر مقدار نهایی.
      </p>

      {isEmpty ? (
        <p className="py-8 text-center text-sm text-slate-500">
          هنوز چکی تأیید نشده است.
        </p>
      ) : (
        <>
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="px-3 py-2 text-start font-medium">سری و سریال</th>
                  <th className="px-3 py-2 text-start font-medium">بانک</th>
                  <th className="px-3 py-2 text-start font-medium">سررسید</th>
                  <th className="px-3 py-2 text-start font-medium">مبلغ</th>
                  <th className="px-3 py-2 text-start font-medium">ویرایش‌ها</th>
                  <th className="px-3 py-2 text-start font-medium">اعتبارسنجی</th>
                  <th className="px-3 py-2 text-start font-medium">
                    <span className="sr-only">حذف</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((record) => (
                  <tr key={record.id}>
                    <td className="px-3 py-3">
                      <bdi>{record.values.series_serial || "—"}</bdi>
                    </td>
                    <td className="px-3 py-3">
                      {record.values.bank_name || "—"}
                    </td>
                    <td className="px-3 py-3">
                      <bdi>{record.values.due_date || "—"}</bdi>
                    </td>
                    <td className="px-3 py-3">
                      {formatAmount(record.values.amount_numeric)}{" "}
                      {UNIT_LABEL[record.values.amount_unit] ?? ""}
                    </td>
                    <td className="px-3 py-3">
                      {countEdited(record).toLocaleString("fa-IR")}
                    </td>
                    <td className="px-3 py-3">
                      <ValidationBadge record={record} />
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        className="rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        onClick={() => onRemove(record.id)}
                      >
                        حذف
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-4 space-y-3 md:hidden">
            {records.map((record) => (
              <li
                key={record.id}
                className="rounded-xl border border-slate-200 p-3 text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">
                    {record.values.bank_name || "—"}
                  </span>
                  <ValidationBadge record={record} />
                </div>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-slate-600">
                  <dt>سررسید</dt>
                  <dd>
                    <bdi>{record.values.due_date || "—"}</bdi>
                  </dd>
                  <dt>مبلغ</dt>
                  <dd>
                    {formatAmount(record.values.amount_numeric)}{" "}
                    {UNIT_LABEL[record.values.amount_unit] ?? ""}
                  </dd>
                  <dt>سری و سریال</dt>
                  <dd>
                    <bdi>{record.values.series_serial || "—"}</bdi>
                  </dd>
                  <dt>ویرایش‌ها</dt>
                  <dd>{countEdited(record).toLocaleString("fa-IR")}</dd>
                </dl>
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    className="rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                    onClick={() => onRemove(record.id)}
                  >
                    حذف
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            {confirmingClear ? (
              <>
                <span className="text-red-800">
                  همهٔ چک‌های ذخیره‌شده پاک شوند؟
                </span>
                <button
                  type="button"
                  className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700"
                  onClick={() => {
                    onClear();
                    setConfirmingClear(false);
                  }}
                >
                  بله، پاک کن
                </button>
                <button
                  type="button"
                  className="rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  onClick={() => setConfirmingClear(false)}
                >
                  انصراف
                </button>
              </>
            ) : (
              <button
                type="button"
                className="rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                onClick={() => setConfirmingClear(true)}
              >
                پاک کردن همه
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}