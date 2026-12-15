export default function Loading() {
  return (
    <div className="min-h-screen bg-page flex items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="h-14 w-14 rounded-2xl bg-[#111318] p-1.5 shadow-xl ring-1 ring-black/10 dark:ring-white/15 animate-pulse overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icons/icon-192.png?v=2"
            alt="Chess"
            className="h-full w-full rounded-xl object-cover"
          />
        </div>
        <p className="text-xs font-medium tracking-wide text-gray-500 dark:text-[#a3a3a3]">
          Loading…
        </p>
      </div>
    </div>
  );
}
