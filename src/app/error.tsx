"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <h1 className="text-2xl font-bold">Something went wrong</h1>
      <p className="mt-2 text-sm text-[var(--text-2)]">Relay hit an error loading this page. Your meetings and recordings are safe.</p>
      <button onClick={reset} className="mt-6 inline-flex min-h-[48px] items-center rounded-xl bg-[var(--foreground)] px-6 py-3 text-sm font-semibold text-white">Try again</button>
    </main>
  );
}
