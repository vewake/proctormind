/** Room-shaped skeleton while the session state loads (same frame as the room: bar, tabs, stage, rail / dock). */
export default function Loading() {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas" aria-busy aria-label="Loading interview">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-3 sm:px-4">
        <div className="skeleton size-6 rounded-lg" />
        <div className="skeleton hidden h-3.5 w-32 rounded-md md:block" />
        <div className="mx-auto hidden items-center gap-2 lg:flex">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="skeleton size-7 rounded-full" />
          ))}
        </div>
        <div className="skeleton ml-auto h-8 w-20 rounded-full lg:ml-0" />
        <div className="skeleton size-8 rounded-full" />
        <div className="skeleton h-8 w-16 rounded-full" />
      </div>
      <div className="flex h-12 shrink-0 items-center justify-center border-b border-line bg-surface lg:hidden">
        <div className="skeleton h-8 w-52 rounded-full" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-[31%] max-w-[480px] min-w-[300px] flex-col gap-4 border-r border-line p-6 pt-8 lg:flex">
          <div className="skeleton h-3 w-40 rounded-md" />
          <div className="skeleton mb-3 h-6 w-3/4 rounded-md" />
          {[92, 84, 96, 70, 88, 60].map((w, i) => (
            <div key={i} className="skeleton h-3.5 rounded-md" style={{ width: `${w}%` }} />
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-12 items-center gap-2 border-b border-line px-2.5">
            <div className="skeleton h-8 w-32 rounded-lg sm:w-40" />
            <div className="skeleton ml-auto h-8 w-16 rounded-full" />
            <div className="skeleton h-8 w-20 rounded-full" />
          </div>
          <div className="flex flex-1 flex-col gap-2.5 bg-[var(--editor-bg)] px-6 py-5">
            {[40, 62, 55, 30, 70, 48].map((w, i) => (
              <div key={i} className="skeleton h-3.5 rounded-md" style={{ width: `${w}%` }} />
            ))}
          </div>
        </div>
        <div className="hidden w-[340px] flex-col items-center border-l border-line bg-surface lg:flex xl:w-[360px]">
          <div className="flex flex-1 flex-col items-center justify-center gap-6">
            <div className="skeleton size-[208px] rounded-full" />
            <div className="skeleton h-4 w-24 rounded-full" />
          </div>
          <div className="flex w-full items-start justify-center gap-4 border-t border-line pt-4 pb-9">
            <div className="skeleton mx-3 size-10 rounded-full" />
            <div className="skeleton size-14 rounded-full" />
            <div className="skeleton mx-3 size-10 rounded-full" />
          </div>
        </div>
      </div>
      <div className="flex h-14 shrink-0 items-center gap-3 border-t border-line px-3 lg:hidden">
        <div className="skeleton size-10 rounded-full" />
        <div className="flex flex-1 flex-col gap-1.5">
          <div className="skeleton h-3 w-24 rounded-md" />
          <div className="skeleton h-2.5 w-40 rounded-md" />
        </div>
        <div className="skeleton size-10 rounded-full" />
      </div>
    </div>
  );
}
