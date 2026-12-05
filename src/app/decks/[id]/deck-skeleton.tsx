// What the deck page shows while the deck loads (refactor M8, Dec 3, 2026). The page streams: the site header, the
// styles and the editor's JavaScript go out at once, and this placeholder holds the space until the deck arrives
// from the database (about 100 ms in Virginia, more from far away), so the browser downloads code in the meantime.
export function DeckSkeleton() {
  return (
    <main role="status" aria-label="Loading the deck" className="motion-safe:animate-pulse">
      <div className="h-56 bg-foreground/5 sm:h-64" />
      <div className="mx-auto mt-6 grid gap-6 px-4 sm:px-6 xl:grid-cols-[260px_1fr]">
        <div className="hidden space-y-3 xl:block">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-5 rounded bg-foreground/10" />
          ))}
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="aspect-[63/88] rounded-xl bg-foreground/10" />
          ))}
        </div>
      </div>
    </main>
  );
}
