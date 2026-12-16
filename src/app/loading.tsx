export default function RootLoading() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--background)] px-6">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo.png"
        alt="Relay logo"
        className="h-16 w-16 animate-pulse rounded-[20px] border border-[var(--border)] bg-white object-contain"
      />
      <p className="mt-4 text-base font-bold tracking-tight">
        Relay
      </p>
      <p className="mt-1 text-sm text-[var(--text-3)]">
        Loading your workspace...
      </p>
    </div>
  );
}
