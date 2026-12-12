export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton-table" aria-busy="true" aria-label="Loading table">
      {Array.from({ length: rows }).map((_, idx) => (
        <div className="skeleton-row" key={idx}>
          <div className="skeleton" style={{ height: "16px" }} />
          <div className="skeleton" style={{ height: "16px" }} />
          <div className="skeleton" style={{ height: "16px" }} />
          <div className="skeleton" style={{ height: "16px" }} />
        </div>
      ))}
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="skeleton-card" aria-busy="true" aria-label="Loading card">
      <div className="skeleton" style={{ width: "42%", height: "16px" }} />
      <div className="skeleton" style={{ width: "68%", height: "24px" }} />
      <div className="skeleton" style={{ width: "55%", height: "14px" }} />
    </div>
  );
}
