import { useState } from "react";

const CHART_PALETTE = {
  blue: "#2563EB",
  green: "#22C55E",
  orange: "#F97316",
  purple: "#8B5CF6",
  peach: "#FDBA74",
  grey: "#94A3B8",
} as const;

const moneyInr = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

export type AreaSeries = {
  name: string;
  color: string;
  values: number[];
};

export function AreaTrendChart({
  labels,
  series,
  height = 210,
  formatValue = moneyInr,
}: {
  labels: string[];
  series: AreaSeries[];
  height?: number;
  formatValue?: (v: number) => string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const count = Math.max(1, labels.length);
  const width = 560;
  const padL = 14;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = series.flatMap((s) => s.values);
  const maxVal = Math.max(1, ...allVals);

  const getX = (i: number) =>
    count === 1 ? padL + plotW / 2 : padL + (i / (count - 1)) * plotW;
  const getY = (v: number) => padT + plotH - (Math.max(0, v) / maxVal) * plotH;

  function buildSmoothPath(vals: number[]) {
    if (vals.length === 0) return "";
    const pts = vals.map((v, i) => ({ x: getX(i), y: getY(v) }));
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  }

  const labelStep = Math.max(1, Math.ceil(labels.length / 7));

  return (
    <div className="chart-svg-wrap" onMouseLeave={() => setHoverIdx(null)}>
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img" aria-label="Trend area chart">
        <defs>
          {series.map((s, idx) => (
            <linearGradient key={s.name} id={`area-grad-${idx}-${s.color.replace("#", "")}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.30" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.02" />
            </linearGradient>
          ))}
        </defs>

        {[0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padT + plotH * (1 - frac);
          return (
            <line
              key={frac}
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke="var(--border-color)"
              strokeDasharray="3 4"
              strokeWidth="1"
            />
          );
        })}

        <line
          x1={padL}
          y1={padT + plotH}
          x2={width - padR}
          y2={padT + plotH}
          stroke="var(--border-color)"
          strokeWidth="1"
        />

        {series.map((s, idx) => {
          const linePath = buildSmoothPath(s.values);
          if (!linePath) return null;
          const firstX = getX(0);
          const lastX = getX(s.values.length - 1);
          const baseY = padT + plotH;
          const areaPath = `${linePath} L ${lastX.toFixed(1)} ${baseY} L ${firstX.toFixed(1)} ${baseY} Z`;
          return (
            <g key={s.name}>
              <path d={areaPath} fill={`url(#area-grad-${idx}-${s.color.replace("#", "")})`} />
              <path
                d={linePath}
                fill="none"
                stroke={s.color}
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {hoverIdx !== null && labels[hoverIdx] !== undefined && (
          <g>
            <line
              x1={getX(hoverIdx)}
              y1={padT}
              x2={getX(hoverIdx)}
              y2={padT + plotH}
              stroke={CHART_PALETTE.grey}
              strokeDasharray="2 3"
              strokeWidth="1"
            />
            {series.map((s) => (
              <circle
                key={s.name}
                cx={getX(hoverIdx)}
                cy={getY(s.values[hoverIdx] || 0)}
                r="4.5"
                fill={s.color}
                stroke="var(--bg-surface)"
                strokeWidth="2"
              />
            ))}
          </g>
        )}

        {labels.map((lbl, i) => {
          const x = getX(i);
          const showLabel = i === labels.length - 1 || i % labelStep === 0;
          const colW = plotW / count;
          return (
            <g key={`${lbl}-${i}`}>
              {showLabel && (
                <text
                  x={x}
                  y={height - 7}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill="var(--text-secondary)"
                >
                  {lbl}
                </text>
              )}
              <rect
                x={Math.max(0, x - colW / 2)}
                y={padT}
                width={Math.max(10, colW)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
                onClick={() => setHoverIdx(i)}
              />
            </g>
          );
        })}
      </svg>

      {hoverIdx !== null && labels[hoverIdx] !== undefined && (
        <div className="chart-tooltip">
          <strong>{labels[hoverIdx]}</strong>
          {series.map((s) => (
            <span key={s.name} style={{ color: s.color }}>
              {s.name}: {formatValue(s.values[hoverIdx] || 0)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function DonutChart({
  segments,
  centerLabel = "Total",
  centerValue,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  centerLabel?: string;
  centerValue: string;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const size = 156;
  const stroke = 20;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <div className="donut-chart-layout">
      <div className="donut-svg-wrap">
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label="Payment split donut chart">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--border-color)"
            strokeWidth={stroke}
          />
          {total > 0 &&
            segments.map((seg) => {
              const frac = Math.max(0, seg.value) / total;
              if (frac <= 0) return null;
              const dash = frac * circumference;
              const gap = circumference - dash;
              const offset = -cumulativeOffset;
              cumulativeOffset += dash;
              return (
                <circle
                  key={seg.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={stroke}
                  strokeDasharray={`${dash} ${gap}`}
                  strokeDashoffset={offset}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
              );
            })}
        </svg>
        <div className="donut-center-text">
          <small>{centerLabel}</small>
          <strong>{centerValue}</strong>
        </div>
      </div>

      <div className="donut-legend">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <div className="donut-legend-row" key={seg.label}>
              <span className="donut-legend-name">
                <i style={{ background: seg.color }} />
                {seg.label}
              </span>
              <strong>{moneyInr(seg.value)} ({pct}%)</strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function RoundedBarChart({
  data,
  color = CHART_PALETTE.blue,
  height = 190,
  unitLabel = "bills",
}: {
  data: Array<{ label: string; value: number }>;
  color?: string;
  height?: number;
  unitLabel?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 520;
  const padL = 10;
  const padR = 10;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(1, ...data.map((d) => d.value));
  const slotW = plotW / Math.max(1, data.length);
  const barW = Math.min(26, Math.max(8, slotW * 0.56));
  const labelStep = Math.max(1, Math.ceil(data.length / 7));

  return (
    <div className="chart-svg-wrap" onMouseLeave={() => setHoverIdx(null)}>
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img" aria-label="Rounded bar chart">
        {[0.33, 0.66, 1].map((frac) => {
          const y = padT + plotH * (1 - frac);
          return (
            <line
              key={frac}
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke="var(--border-color)"
              strokeDasharray="3 4"
              strokeWidth="1"
            />
          );
        })}
        <line
          x1={padL}
          y1={padT + plotH}
          x2={width - padR}
          y2={padT + plotH}
          stroke="var(--border-color)"
          strokeWidth="1"
        />

        {data.map((d, i) => {
          const xCenter = padL + slotW * i + slotW / 2;
          const barH = d.value > 0 ? Math.max(6, (d.value / maxVal) * plotH) : 3;
          const y = padT + plotH - barH;
          const showLabel = i === data.length - 1 || i % labelStep === 0;
          return (
            <g
              key={`${d.label}-${i}`}
              onMouseEnter={() => setHoverIdx(i)}
              onClick={() => setHoverIdx(i)}
            >
              <rect
                x={xCenter - barW / 2}
                y={y}
                width={barW}
                height={barH}
                rx={Math.min(5, barW / 2)}
                fill={d.value > 0 ? color : "var(--border-color)"}
                opacity={hoverIdx === i ? 1 : 0.88}
              />
              {showLabel && (
                <text
                  x={xCenter}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--text-secondary)"
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hoverIdx !== null && data[hoverIdx] && (
        <div className="chart-tooltip">
          <strong>{data[hoverIdx].label}</strong>
          <span style={{ color }}>
            {data[hoverIdx].value.toLocaleString("en-IN")} {unitLabel}
          </span>
        </div>
      )}
    </div>
  );
}

export function ProgressRing({
  percent,
  size = 84,
}: {
  percent: number;
  size?: number;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;

  return (
    <div className="progress-ring-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${Math.round(percent)}% achieved`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(255, 255, 255, 0.24)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#ffffff"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="progress-ring-text">{Math.round(percent)}%</span>
    </div>
  );
}

export function ProfitMarginGauge({
  grossProfit,
  totalSales,
}: {
  grossProfit: number;
  totalSales: number;
}) {
  const marginPct = totalSales > 0 ? Math.max(0, Math.min(100, (grossProfit / totalSales) * 100)) : 0;
  const r = 74;
  const c = Math.PI * r;
  const dash = (marginPct / 100) * c;

  return (
    <div className="gauge-wrap">
      <svg viewBox="0 0 180 105" width="180" height="105" role="img" aria-label={`Profit margin ${marginPct.toFixed(1)}%`}>
        <path
          d="M 16 90 A 74 74 0 0 1 164 90"
          fill="none"
          stroke="var(--border-color)"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <path
          d="M 16 90 A 74 74 0 0 1 164 90"
          fill="none"
          stroke={CHART_PALETTE.purple}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
        />
        <text x="90" y="76" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--text-primary)">
          {marginPct.toFixed(1)}%
        </text>
        <text x="90" y="96" textAnchor="middle" fontSize="11" fill="var(--text-secondary)">
          Gross Margin
        </text>
      </svg>
    </div>
  );
}
