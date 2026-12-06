const steps = [
  { title: "بارگذاری چک", desc: "عکس یا اسکن چک صیادی را انتخاب کنید." },
  {
    title: "استخراج هوشمند",
    desc: "هوش مصنوعی فیلدهای چک را از روی تصویر می‌خواند.",
  },
  {
    title: "بازبینی و اعتبارسنجی",
    desc: "نتیجه با قوانین (کد ملی، شبا، تاریخ، مبلغ) کنترل می‌شود.",
  },
  {
    title: "خروجی Excel / CSV",
    desc: "داده‌های تأییدشده ذخیره و دانلود می‌شوند.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-center justify-center gap-10 px-4 py-12">
      <header className="text-center">
        <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-800">
          در حال توسعه
        </span>
        <h1 className="mt-4 text-3xl font-bold sm:text-5xl">SayadScan</h1>
        <p className="mt-3 text-base text-slate-600 sm:text-lg">
          اسکن هوشمند چک صیادی و تبدیل آن به داده‌های ساخت‌یافته
        </p>
      </header>

      <section className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step, index) => (
          <div
            key={step.title}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white">
              {(index + 1).toLocaleString("fa-IR")}
            </div>
            <h2 className="mt-3 font-semibold">{step.title}</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">{step.desc}</p>
          </div>
        ))}
      </section>

      <footer className="text-xs text-slate-500">
        نسخهٔ آزمایشی ۰٫۱ · پروژهٔ درسی
      </footer>
    </main>
  );
}