/** Setup-shaped skeleton (inside a header-shaped bar, like the app frame). */
export default function Loading() {
  return (
    <div className="min-h-dvh bg-canvas" aria-busy aria-label="Loading">
      <div className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <div className="skeleton h-7 w-36 rounded-lg" />
          <div className="skeleton hidden h-4 w-64 rounded-md md:block" />
          <div className="skeleton ml-auto h-8 w-28 rounded-full" />
        </div>
      </div>
      <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 sm:pt-10">
        <div className="skeleton h-3 w-24 rounded-md" />
        <div className="skeleton mt-3 h-9 w-[28rem] max-w-full rounded-lg" />
        <div className="skeleton mt-4 h-8 w-64 max-w-full rounded-full" />
        <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
          <div className="flex flex-col gap-8">
            <div className="skeleton h-11 w-full rounded-full sm:w-80" />
            {[0, 1, 2].map((i) => (
              <div key={i}>
                <div className="skeleton mb-3 h-3.5 w-24 rounded-md" />
                <div className="flex flex-wrap gap-2">
                  {[0, 1, 2, 3].map((j) => (
                    <div key={j} className="skeleton h-9 w-28 rounded-full" />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="hidden lg:block">
            <div className="skeleton h-64 rounded-2xl" />
            <div className="skeleton mt-5 h-[200px] rounded-2xl" />
            <div className="skeleton mt-5 h-12 rounded-full" />
          </div>
        </div>
      </div>
    </div>
  );
}
