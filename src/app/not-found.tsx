import Link from "next/link";
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <p className="text-sm font-semibold uppercase tracking-wider text-[var(--text-3)]">404</p>
      <h1 className="mt-2 text-2xl font-bold">This page does not exist</h1>
      <p className="mt-2 text-sm text-[var(--text-2)]">The meeting may have been deleted, or the link is wrong.</p>
      <Link href="/" className="mt-6 inline-flex min-h-[48px] items-center rounded-xl bg-[var(--foreground)] px-6 py-3 text-sm font-semibold text-white">Back to Dashboard</Link>
    </main>
  );
}
