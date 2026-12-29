import { useId } from 'react';
import { formatDate } from '../lib/format';

/* --------------------------------- Legend --------------------------------- */

export function Legend({ items }) {
  return (
    <ul className="chart-legend">
      {items.map((item) => (
        <li key={item.label}>
          <span className="legend-swatch" style={{ background: item.color }} />
          <span>{item.label}</span>
          {item.value != null && <strong>{item.value}</strong>}
        </li>
      ))}
    </ul>
  );
}

/* --------------------------------- Donut ---------------------------------- */

export function DonutChart({
  data, size = 188, thickness = 22, centerLabel = 'Total',
}) {
  const positive = data.filter((item) => item.value > 0);
  const total = positive.reduce((sum, item) => sum + item.value, 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  let accumulated = 0;

  return (
    <div className="donut-wrap" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="donut"
        role="img"
        aria-label={data.map((item) => `${item.label}: ${item.value}`).join(', ')}
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="var(--surface-3)"
          strokeWidth={thickness}
        />
        {positive.map((item) => {
          const fraction = item.value / total;
          const rawLength = fraction * circumference;
          const length = positive.length === 1 ? circumference : Math.max(rawLength - 2.5, 0.5);
          const gap = circumference - length;
          const offset = -accumulated * circumference;
          accumulated += fraction;
          return (
            <circle
              key={item.label}
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={item.color}
              strokeWidth={thickness}
              strokeLinecap="round"
              strokeDasharray={`${length} ${gap}`}
              strokeDashoffset={offset}
              transform={`rotate(-90 ${center} ${center})`}
              className="donut-seg"
            >
              <title>{`${item.label}: ${item.value}`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="donut-center">
        <strong>{total}</strong>
        <span>{centerLabel}</span>
      </div>
    </div>
  );
}

/* ---------------------------------- Bars ---------------------------------- */

export function BarChart({
  data, height = 168, tone = 'teal', formatValue = (value) => value, emptyLabel = 'No data yet',
}) {
  if (!data.length) return <div className="chart-empty">{emptyLabel}</div>;
  const max = Math.max(1, ...data.map((item) => item.value));
  return (
    <div
      className="bar-chart"
      style={{ '--chart-height': `${height}px` }}
      role="img"
      aria-label={data.map((item) => `${item.label}: ${item.value}`).join(', ')}
    >
      {data.map((item, index) => (
        <div className="bar-col" key={`${item.label}-${index}`} title={`${item.label}: ${formatValue(item.value)}`}>
          <span className="bar-value">{formatValue(item.value)}</span>
          <div className="bar-track">
            <span
              className={`bar-fill tone-${tone}`}
              style={{
                height: `${item.value ? Math.max((item.value / max) * 100, 5) : 0}%`,
                animationDelay: `${index * 55}ms`,
              }}
            />
          </div>
          <span className="bar-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

/* --------------------------------- Trend ---------------------------------- */

function niceMaximum(value) {
  if (value <= 5) return 5;
  const power = 10 ** Math.floor(Math.log10(value));
  const normalized = value / power;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * power;
}

function smoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] || points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    path += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return path;
}

export function TrendChart({ data = [], height = 236, emptyLabel = 'No appointments in this period yet' }) {
  const gradientId = `trend-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (!data.length) return <div className="chart-empty">{emptyLabel}</div>;

  const width = 680;
  const pad = {
    left: 34, right: 14, top: 16, bottom: 30,
  };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const baseline = pad.top + innerHeight;
  const max = niceMaximum(Math.max(...data.map((item) => item.total), 0));
  const count = data.length;
  const xAt = (index) => (count === 1 ? pad.left + innerWidth / 2 : pad.left + (innerWidth * index) / (count - 1));
  const yAt = (value) => pad.top + innerHeight * (1 - value / max);

  const totalPoints = data.map((item, index) => ({ x: xAt(index), y: yAt(item.total), item }));
  const completedPoints = data.map((item, index) => ({ x: xAt(index), y: yAt(item.completed), item }));
  const totalPath = smoothPath(totalPoints);
  const completedPath = smoothPath(completedPoints);
  const areaPath = count === 1
    ? `M ${totalPoints[0].x - 60} ${baseline} L ${totalPoints[0].x - 60} ${totalPoints[0].y} L ${totalPoints[0].x + 60} ${totalPoints[0].y} L ${totalPoints[0].x + 60} ${baseline} Z`
    : `${totalPath} L ${totalPoints[count - 1].x} ${baseline} L ${totalPoints[0].x} ${baseline} Z`;

  const gridValues = [0, max / 2, max];
  const labelStep = Math.max(1, Math.ceil(count / 6));
  const showLabel = (index) => index === 0 || index === count - 1 || (index % labelStep === 0 && count - 1 - index >= Math.floor(labelStep / 2));

  return (
    <div className="trend-chart">
      <div className="trend-legend">
        <Legend items={[
          { label: 'All appointments', color: 'var(--chart-teal)' },
          { label: 'Completed', color: 'var(--chart-violet)' },
        ]} />
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="trend-svg"
        role="img"
        aria-label="Appointments per day"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-teal)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--chart-teal)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {gridValues.map((value) => (
          <g key={value}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={yAt(value)}
              y2={yAt(value)}
              className="trend-grid"
            />
            <text x={pad.left - 9} y={yAt(value) + 4} textAnchor="end" className="trend-axis-text">
              {Math.round(value)}
            </text>
          </g>
        ))}

        <path d={areaPath} fill={`url(#${gradientId})`} className="trend-area" />
        <path d={totalPath} className="trend-line trend-line-total" />
        <path d={completedPath} className="trend-line trend-line-completed" />

        {totalPoints.map(({ x, y, item }, index) => (
          <g key={item.date}>
            <circle cx={x} cy={y} r="9" className="trend-dot-hit">
              <title>{`${formatDate(item.date, { weekday: false })}: ${item.total} booked, ${item.completed} completed`}</title>
            </circle>
            <circle cx={x} cy={y} r="3.4" className="trend-dot trend-dot-total" />
            <circle cx={x} cy={completedPoints[index].y} r="2.6" className="trend-dot trend-dot-completed" />
            {showLabel(index) && (
              <text x={x} y={height - 8} textAnchor="middle" className="trend-axis-text trend-x-label">
                {formatDate(item.date, { weekday: false }).replace(/^\d+ /, '')} {formatDate(item.date, { weekday: false }).split(' ')[0]}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}
