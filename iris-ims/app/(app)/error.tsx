"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="panel mx-auto max-w-md p-5 text-center">
      <p className="mb-1 font-semibold">This page could not be loaded</p>
      <p className="mb-3 text-muted">The database may be unreachable, or the record may not exist.</p>
      <button className="btn" onClick={reset}>Try again</button>
    </div>
  );
}
