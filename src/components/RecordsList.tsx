import { CHEQUE_FIELD_LIST } from "@/lib/cheque-fields";
import type { ChequeRecord } from "@/lib/records";

const UNIT_LABEL: Record<string, string> = { rial: "ریال", toman: "تومان" };

function formatAmount(raw: string): string {
  if (/^\d{1,15}$/.test(raw)) return Number(raw).toLocaleString("fa-IR");
  return raw === "" ? "—" : raw;
}

/** How many fields the reviewer changed compared with the model's answer. */
function countEdited(record: ChequeRecord): number {
  return CHEQUE_FIELD_LIST.filter(
    (field) => record.values[field.key] !== record.original[field.key],
  ).length;
}

interface RecordsListProps {
  records: ChequeRecord[];
  onRemove: (id: string) => void;
}

export default function RecordsList({ records, onRemove }: RecordsListProps) {
  return (
    <section
      id="records"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <h2 className="font-semibold">
        چک‌های تأییدشده ({records.length.toLocaleString("fa-IR")})
      </h2>
      <p className="mt-2 text-xs leading-6 text-slate-500">
        این فهرست فعلاً فقط تا بستن یا رفرش صفحه نگه داشته می‌شود. ذخیره‌سازی و
        خروجی Excel/CSV در قدم ۷ اضافه می‌شود.
      </p>

      {records.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">
          هنوز چکی تأیید نشده است.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="text-xs text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2 text-start font-medium">سری و سریال</th>
                <th className="py-2 text-start font-medium">بانک</th>
                <th className="py-2 text-start font-medium">سررسید</th>
                <th className="py-2 text-start font-medium">مبلغ</th>
                <th className="py-2 text-start font-medium">ویرایش‌ها</th>
                <th className="py-2 text-start font-medium">
                  <span className="sr-only">حذف</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((record) => (
                <tr key={record.id}>
                  <td dir="auto" className="py-3 pe-3">
                    {record.values.series_serial || "—"}
                  </td>
                  <td className="py-3 pe-3">{record.values.bank_name || "—"}</td>
                  <td dir="auto" className="py-3 pe-3">
                    {record.values.due_date || "—"}
                  </td>
                  <td className="py-3 pe-3">
                    {formatAmount(record.values.amount_numeric)}{" "}
                    {UNIT_LABEL[record.values.amount_unit] ?? ""}
                  </td>
                  <td className="py-3 pe-3">
                    {countEdited(record).toLocaleString("fa-IR")}
                  </td>
                  <td className="py-3">
                    <button
                      type="button"
                      className="text-xs text-red-700 underline"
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
      )}
    </section>
  );
}