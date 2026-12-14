import ChequeWorkspace from "@/components/ChequeWorkspace";

export default function Home() {
  return (
    <main className="mx-auto min-h-dvh max-w-5xl px-4 py-8 sm:py-12">
      <header className="text-center">
        <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-800">
          پروژهٔ درسی
        </span>
        <h1 className="mt-4 text-3xl font-bold sm:text-5xl">صیاد اسکن</h1>
        <p className="mx-auto mt-3 max-w-2xl text-base text-slate-600 sm:text-lg">
          اسکن هوشمند چک صیادی و تبدیل آن به داده‌های ساخت‌یافته
        </p>
      </header>

      <div className="mt-8 sm:mt-10">
        <ChequeWorkspace />
      </div>

      <footer className="mt-10 text-center text-xs text-slate-500">
        نسخهٔ ۱٫۰ ·{" "}
        <a
          href="https://github.com/AliRafiei5/sayadscan"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-emerald-700"
        >
          کد منبع در GitHub
        </a>
      </footer>
    </main>
  );
}
