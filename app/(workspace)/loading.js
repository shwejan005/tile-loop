// Shown while a workspace page fetches its data: tiles set down one by one.
export default function Loading() {
  return (
    <div className="page-loading" role="status" aria-live="polite">
      <div className="page-loading-tiles" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <span key={index} style={{ "--i": index }} />)}</div>
      <span>Loading</span>
    </div>
  );
}
