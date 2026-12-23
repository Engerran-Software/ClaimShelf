interface GameGridSkeletonProps {
  count?: number;
}

/** Quiet loading cards shown only before the first list arrives. */
export function GameGridSkeleton({ count = 4 }: GameGridSkeletonProps) {
  return (
    <div className="game-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="game-card skeleton-card" key={index}>
          <div className="skeleton skeleton-cover" />
          <div className="skeleton-body">
            <div className="skeleton skeleton-line" style={{ width: '72%' }} />
            <div className="skeleton skeleton-line" style={{ width: '94%' }} />
            <div className="skeleton skeleton-line" style={{ width: '58%' }} />
            <div className="skeleton-footer">
              <div className="skeleton skeleton-pill" />
              <div className="skeleton skeleton-pill" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
