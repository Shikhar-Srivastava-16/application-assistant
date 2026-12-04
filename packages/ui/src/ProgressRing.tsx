import React from "react";

const SEGMENTS = [
  { key: "new", label: "Not started", color: "var(--ring-not-started)" },
  { key: "researching", label: "Researching", color: "var(--ring-in-progress)" },
  { key: "drafting", label: "Drafting", color: "var(--ring-in-progress)" },
  { key: "needs_review", label: "Needs review", color: "var(--ring-review)" },
  { key: "changes_requested", label: "Changes requested", color: "var(--ring-review)" },
  { key: "approved", label: "Approved", color: "var(--ring-approved)" },
  { key: "filling", label: "Filling", color: "var(--ring-in-progress)" },
  { key: "filled", label: "Filled", color: "var(--ring-filled)" },
  { key: "multi_step", label: "Multi-step", color: "var(--ring-in-progress)" },
  { key: "submitted", label: "Submitted", color: "var(--ring-filled)" },
] as const;

interface Props {
  total: number;
  ready: number;
  byStatus: Record<string, number>;
}

export function ProgressRing({ total, ready, byStatus }: Props) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="ring-card">
      <div className="ring-wrap">
        <svg viewBox="0 0 180 180" width="220" height="220" aria-label="Application progress">
          <circle cx="90" cy="90" r={radius} className="ring-track" strokeWidth="16" fill="none" />
          {SEGMENTS.map((segment) => {
            const count = byStatus[segment.key] ?? 0;
            if (!count || !total) return null;
            const length = (count / total) * circumference;
            const circle = (
              <circle
                key={segment.key}
                cx="90"
                cy="90"
                r={radius}
                stroke={segment.color}
                strokeWidth="16"
                fill="none"
                strokeDasharray={`${length - 2} ${circumference - length + 2}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 90 90)"
              />
            );
            offset += length;
            return circle;
          })}
        </svg>
        <div className="ring-center">
          <span className="ring-total">{total}</span>
          <span className="ring-label">applications</span>
          <span className="ring-sub">{ready} ready</span>
        </div>
      </div>
      <div className="ring-legend">
        {SEGMENTS.filter((segment) => (byStatus[segment.key] ?? 0) > 0).map((segment) => (
          <div className="legend-item" key={segment.key}>
            <span className="legend-dot" style={{ background: segment.color }} />
            {segment.label}
            <strong>{byStatus[segment.key]}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
