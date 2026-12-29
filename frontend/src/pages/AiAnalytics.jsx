import {
  useCallback, useMemo, useRef, useState,
} from 'react';
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, BarChart3, Building2, CalendarDays, CalendarRange,
  CheckCircle2, History, IndianRupee, Info, ListChecks, Minus, Plus, RefreshCw, Send,
  ShieldAlert, ShieldCheck, Sparkles, Stethoscope, TrendingDown, TrendingUp, Users,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import { AiConversationHistory } from '../components/AiChat';
import { BarChart, Legend } from '../components/charts';
import {
  Badge, Button, Input, Select, cx,
} from '../components/ui';
import { formatINR } from '../lib/format';

let sequence = 0;
const uid = () => {
  sequence += 1;
  return `t${Date.now().toString(36)}-${sequence}`;
};

const FALLBACK_SUGGESTIONS = [
  'Appointments summary this month',
  'Compare appointments with the previous period',
  'Which doctor completed the most appointments?',
  'How many unique patients visited this month?',
  'How much revenue did we collect?',
  'Monthly revenue trend for the last 6 months',
  'Which specialization is in highest demand?',
  'Compare all organizations',
];

const RANGE_OPTIONS = [
  { value: '', label: 'Auto — use dates in the question' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'this_week', label: 'This week' },
  { value: 'last_week', label: 'Last week' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'last_7_days', label: 'Last 7 days' },
  { value: 'last_30_days', label: 'Last 30 days' },
  { value: 'last_6_months', label: 'Last 6 months' },
  { value: 'last_12_months', label: 'Last 12 months' },
  { value: 'this_year', label: 'This year' },
  { value: 'last_year', label: 'Last year' },
  { value: 'all_time', label: 'All time' },
  { value: 'custom', label: 'Custom dates…' },
];

const SERIES_COLORS = [
  'var(--chart-teal)', 'var(--chart-violet)', 'var(--chart-amber)',
  'var(--chart-blue)', 'var(--chart-rose)', 'var(--chart-slate)',
];

const METRIC_TONES = ['teal', 'violet', 'blue', 'green', 'amber', 'sky', 'rose'];

const METRIC_ICONS = {
  total: CalendarDays,
  completed: CheckCircle2,
  cancelled: AlertTriangle,
  completionRate: TrendingUp,
  cancellationRate: TrendingDown,
  netRevenue: IndianRupee,
  net: IndianRupee,
  collected: IndianRupee,
  refunded: ArrowDownRight,
  pending: AlertTriangle,
  upiNet: IndianRupee,
  totalAppointments: CalendarDays,
  uniqueVisited: Users,
  bookedPatients: Users,
  registeredNew: Users,
  returningPatients: Users,
  activeDoctors: Stethoscope,
};

/* ------------------------------- formatting -------------------------------- */

function formatMetricValue(metric) {
  const value = metric?.value;
  if (value == null) return '—';
  switch (metric.format) {
    case 'currency':
      return formatINR(value, { decimals: Math.abs(Number(value)) % 1 !== 0 });
    case 'percent':
      return `${value}%`;
    case 'text':
      return String(value);
    default:
      return typeof value === 'number' ? value.toLocaleString('en-IN') : String(value);
  }
}

function formatCell(value, format) {
  if (value == null || value === '') return '—';
  if (format === 'currency') return formatINR(value, { decimals: Math.abs(Number(value)) % 1 !== 0 });
  if (format === 'percent') return `${value}%`;
  if (format === 'number') return Number(value).toLocaleString('en-IN');
  return String(value);
}

function formatChartValue(value, format) {
  if (value == null) return '—';
  if (format === 'currency') return formatINR(value, { decimals: Math.abs(Number(value)) % 1 !== 0 });
  if (format === 'percent') return `${value}%`;
  return Number(value).toLocaleString('en-IN');
}

function compactAxis(value, format) {
  const number = Number(value) || 0;
  const prefix = format === 'currency' ? '₹' : '';
  const suffix = format === 'percent' ? '%' : '';
  if (Math.abs(number) >= 10000000) return `${prefix}${(number / 10000000).toFixed(1)}Cr${suffix}`;
  if (Math.abs(number) >= 100000) return `${prefix}${(number / 100000).toFixed(1)}L${suffix}`;
  if (Math.abs(number) >= 1000) return `${prefix}${(number / 1000).toFixed(number % 1000 === 0 ? 0 : 1)}k${suffix}`;
  return `${prefix}${Math.round(number)}${suffix}`;
}

function niceCeil(value) {
  if (!Number.isFinite(value) || value <= 5) return 5;
  const power = 10 ** Math.floor(Math.log10(value));
  const normalized = value / power;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * power;
}

function shortLabel(value, max = 14) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function rangeLabel(range) {
  return `${range.label} · ${range.from} → ${range.to} · ${range.timezone}`;
}

/* --------------------------------- metrics --------------------------------- */

function MetricCard({ metric, index }) {
  const tone = METRIC_TONES[index % METRIC_TONES.length];
  const Icon = METRIC_ICONS[metric.key] || Sparkles;
  const hasDelta = metric.deltaPct != null && Number.isFinite(Number(metric.deltaPct));
  const deltaUp = hasDelta && Number(metric.deltaPct) > 0;
  const deltaDown = hasDelta && Number(metric.deltaPct) < 0;
  return (
    <div className={cx('ai-metric-card', `stat-${tone}`)} data-metric={metric.key}>
      <div className="ai-metric-top">
        <span className="ai-metric-icon" aria-hidden="true"><Icon size={17} /></span>
        <span className="ai-metric-label">{metric.label}</span>
      </div>
      <strong className="ai-metric-value">{formatMetricValue(metric)}</strong>
      <div className="ai-metric-foot">
        {hasDelta && (
          <span className={cx('ai-delta', deltaUp && 'is-up', deltaDown && 'is-down')}>
            {deltaUp ? <ArrowUpRight size={13} aria-hidden="true" /> : deltaDown ? <ArrowDownRight size={13} aria-hidden="true" /> : <Minus size={13} aria-hidden="true" />}
            {deltaUp ? '+' : ''}{metric.deltaPct}%
          </span>
        )}
        {hasDelta && <span className="ai-delta-caption">{metric.deltaLabel || 'vs previous period'}</span>}
        {!hasDelta && metric.deltaLabel && <span className="ai-delta-caption">{metric.deltaLabel}</span>}
        {metric.hint && <span className="ai-metric-hint">{metric.hint}</span>}
      </div>
    </div>
  );
}

/* ---------------------------------- chart ---------------------------------- */

function MultiSeriesSvg({ chart, colors }) {
  const labels = Array.isArray(chart.labels) ? chart.labels : [];
  const series = (Array.isArray(chart.series) ? chart.series : []).filter(Boolean);
  if (!labels.length || !series.length) {
    return <div className="chart-empty">No data for this period</div>;
  }
  const isBar = chart.type === 'bar';
  const maxRaw = Math.max(
    1,
    ...series.flatMap((item) => (item.data || []).map((value) => Number(value) || 0)),
  );
  const max = niceCeil(maxRaw);
  const groups = labels.length;
  const width = Math.max(540, (isBar ? 110 : 96) + groups * (isBar ? 72 : 66));
  const height = 256;
  const pad = {
    left: 58, right: isBar ? 18 : 34, top: 18, bottom: 54,
  };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const baseline = pad.top + innerH;
  const tickValues = [0, 0.25, 0.5, 0.75, 1].map((fraction) => max * fraction);
  const yAt = (value) => baseline - (Math.max(0, Number(value) || 0) / max) * innerH;
  const groupBand = innerW / groups;
  const groupCenter = (index) => pad.left + groupBand * (index + 0.5);
  const xAt = (index) => (groups === 1 ? pad.left + innerW / 2 : pad.left + (innerW * index) / (groups - 1));
  const labelStep = Math.max(1, Math.ceil(groups / (isBar ? 9 : 7)));
  const showLabel = (index) => groups <= 9
    || index === 0 || index === groups - 1 || index % labelStep === 0;
  const barWidth = isBar
    ? Math.max(5, Math.min(26, (groupBand * 0.72) / series.length))
    : 0;

  const summary = series.map((item) => `${item.name}: ${(item.data || []).map((value) => formatChartValue(value, chart.format)).join(', ')}`).join('; ');

  return (
    <div className="ai-chart-svg-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="ai-chart-svg"
        style={{ minWidth: width }}
        role="img"
        aria-label={`${chart.title || 'Chart'} — ${summary}`}
      >
        {tickValues.map((value) => (
          <g key={value}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={yAt(value)}
              y2={yAt(value)}
              className="trend-grid"
            />
            <text x={pad.left - 9} y={yAt(value) + 4} textAnchor="end" className="trend-axis-text">
              {compactAxis(value, chart.format)}
            </text>
          </g>
        ))}

        {isBar && labels.map((label, index) => {
          const center = groupCenter(index);
          const totalBarsWidth = barWidth * series.length;
          return (
            <g key={`${label}-${index}`}>
              {series.map((item, seriesIndex) => {
                const value = Number(item.data?.[index]) || 0;
                const x = center - totalBarsWidth / 2 + seriesIndex * barWidth;
                const y = yAt(value);
                const barHeight = Math.max(0, baseline - y);
                return (
                  <g key={item.name || seriesIndex}>
                    <rect
                      x={x + 1}
                      y={y}
                      width={Math.max(2, barWidth - 2)}
                      height={barHeight}
                      rx={Math.min(5, barWidth / 2)}
                      fill={colors[seriesIndex % colors.length]}
                      className="ai-chart-bar"
                    >
                      <title>{`${label} · ${item.name}: ${formatChartValue(value, chart.format)}`}</title>
                    </rect>
                  </g>
                );
              })}
            </g>
          );
        })}

        {!isBar && series.map((item, seriesIndex) => {
          const color = colors[seriesIndex % colors.length];
          const points = labels.map((_, index) => ({
            x: xAt(index),
            y: yAt(item.data?.[index] ?? 0),
            value: item.data?.[index] ?? 0,
            label: labels[index],
          }));
          return (
            <g key={item.name || seriesIndex}>
              {points.length > 1 && (
                <polyline
                  points={points.map((point) => `${point.x},${point.y}`).join(' ')}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {points.map((point, index) => (
                <circle key={`${point.label}-${index}`} cx={point.x} cy={point.y} r="4" fill={color} stroke="var(--surface)" strokeWidth="1.6">
                  <title>{`${point.label} · ${item.name}: ${formatChartValue(point.value, chart.format)}`}</title>
                </circle>
              ))}
            </g>
          );
        })}

        {labels.map((label, index) => {
          if (!showLabel(index)) return null;
          const x = isBar ? groupCenter(index) : xAt(index);
          return (
            <text key={`${label}-${index}`} x={x} y={height - 28} textAnchor="middle" className="trend-axis-text ai-chart-x">
              {shortLabel(label)}
              <title>{String(label)}</title>
            </text>
          );
        })}
      </svg>
    </div>
  );
}

function AnalyticsChart({ chart }) {
  if (!chart || !Array.isArray(chart.labels) || !chart.labels.length) return null;
  const series = (Array.isArray(chart.series) ? chart.series : []).filter(Boolean);
  if (!series.length) return null;
  const singleBar = chart.type === 'bar' && series.length === 1;
  const colors = SERIES_COLORS;

  return (
    <div className="ai-chart-block">
      <div className="ai-chart-head">
        <div>
          <h4>{chart.title || 'Chart'}</h4>
          {chart.format === 'currency' && <small>Amounts in Indian Rupees (₹)</small>}
        </div>
        {series.length > 1 && (
          <Legend items={series.map((item, index) => ({ label: item.name || `Series ${index + 1}`, color: colors[index % colors.length] }))} />
        )}
      </div>
      {singleBar ? (
        <div className="ai-chart-scroll">
          <div
            className="ai-chart-bars"
            style={{ minWidth: chart.labels.length > 6 ? chart.labels.length * 66 : undefined }}
          >
            <BarChart
              data={chart.labels.map((label, index) => ({
                label: String(label),
                value: Number(series[0].data?.[index]) || 0,
              }))}
              height={196}
              tone={chart.format === 'currency' ? 'green' : 'teal'}
              formatValue={(value) => formatChartValue(value, chart.format)}
              emptyLabel="No data for this period"
            />
          </div>
        </div>
      ) : (
        <MultiSeriesSvg chart={chart} colors={colors} />
      )}
    </div>
  );
}

/* ---------------------------------- table ---------------------------------- */

function AnalyticsTable({ table }) {
  if (!table || !Array.isArray(table.columns) || !table.columns.length) return null;
  const rows = Array.isArray(table.rows) ? table.rows : [];
  const numeric = (format) => ['number', 'currency', 'percent'].includes(format);
  return (
    <div className="ai-table-block">
      {table.caption && <p className="ai-table-caption">{table.caption}</p>}
      <div className="ai-table-wrap">
        <table className="ai-table">
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column.key} scope="col" className={numeric(column.format) ? 'is-num' : undefined}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={table.columns.length} className="ai-table-empty">No rows for this period.</td>
              </tr>
            )}
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {table.columns.map((column) => (
                  <td key={column.key} className={numeric(column.format) ? 'is-num' : undefined}>
                    {formatCell(row[column.key], column.format)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.truncated > 0 && (
        <p className="ai-table-more">Showing the first {rows.length} rows · {table.truncated} more not shown.</p>
      )}
    </div>
  );
}

/* ---------------------------------- answer --------------------------------- */

function AnalyticsAnswer({
  turn, isLatest, busy, onSuggestion, showSuggestions,
}) {
  const data = turn.data || {};
  const metrics = Array.isArray(data.metrics) ? data.metrics : [];
  const definitions = Array.isArray(data.definitions) ? data.definitions : [];
  const notes = Array.isArray(data.notes) ? data.notes : [];
  const suggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
  const comparison = data.comparisonRange || data.rangeComparison || null;
  const hasAnything = metrics.length || data.chart || data.table || definitions.length || notes.length || data.range;

  return (
    <article className={cx('card card-pad ai-answer', isLatest && 'is-latest', data.restricted && 'is-restricted')}>
      <header className="ai-answer-head">
        <span className="ai-msg-avatar" aria-hidden="true"><Sparkles size={15} /></span>
        <div className="ai-answer-heading">
          <strong>SmartClinic AI answer</strong>
          <div className="ai-answer-badges">
            {data.llmUsed ? (
              <Badge tone="violet">AI-polished · numbers verified</Badge>
            ) : (
              <Badge tone="slate">Rules engine · verified data</Badge>
            )}
            {data.restricted && (
              <Badge tone="amber" icon={ShieldAlert}>Restricted view</Badge>
            )}
            {data.defaultedRange && <Badge tone="sky" icon={CalendarRange}>Default period</Badge>}
          </div>
        </div>
      </header>

      <p className="ai-answer-text">{turn.text}</p>

      {(data.range || comparison) && (
        <div className="ai-answer-ranges">
          {data.range && (
            <span className="ai-range-chip">
              <CalendarRange size={14} aria-hidden="true" />
              <span><strong>Period:</strong> {rangeLabel(data.range)}</span>
            </span>
          )}
          {comparison && (
            <span className="ai-range-chip ai-range-chip-compare">
              <History size={14} aria-hidden="true" />
              <span><strong>Compared with:</strong> {rangeLabel(comparison)}</span>
            </span>
          )}
        </div>
      )}

      {metrics.length > 0 && (
        <div className="ai-metric-grid">
          {metrics.map((metric, index) => (
            <MetricCard key={metric.key || `${metric.label}-${index}`} metric={metric} index={index} />
          ))}
        </div>
      )}

      {(data.chart || data.table) && (
        <div className={cx('ai-result-grid', (!data.chart || !data.table) && 'is-single')}>
          {data.chart && (
            <section className="ai-result-card" aria-label="Chart">
              <AnalyticsChart chart={data.chart} />
            </section>
          )}
          {data.table && (
            <section className="ai-result-card" aria-label="Data table">
              <AnalyticsTable table={data.table} />
            </section>
          )}
        </div>
      )}

      {(definitions.length > 0 || notes.length > 0) && (
        <div className="ai-explain-grid">
          {definitions.length > 0 && (
            <section className="ai-explain-block">
              <h5><ListChecks size={14} aria-hidden="true" /> How these numbers are defined</h5>
              <dl className="ai-def-list">
                {definitions.map((definition) => (
                  <div key={definition.key}>
                    <dt>{definition.key}</dt>
                    <dd>{definition.text}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {notes.length > 0 && (
            <section className="ai-explain-block">
              <h5><Info size={14} aria-hidden="true" /> Notes</h5>
              <ul className="ai-notes-list">
                {notes.map((note) => <li key={note}>{note}</li>)}
              </ul>
            </section>
          )}
        </div>
      )}

      {!hasAnything && (
        <p className="ai-answer-hint">
          No organization data was changed or shown beyond the answer above. Try one of the suggested questions.
        </p>
      )}

      {isLatest && suggestions.length > 0 && (
        <div className="ai-suggestions ai-suggestions-followup" role="group" aria-label="Follow-up questions">
          {suggestions.slice(0, 4).map((text) => (
            <button
              key={text}
              type="button"
              className="ai-suggestion"
              disabled={busy}
              onClick={() => onSuggestion(text)}
            >
              {text}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

/* ---------------------------------- page ----------------------------------- */

export default function AiAnalytics() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'admin';

  const [question, setQuestion] = useState('');
  const [preset, setPreset] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [turns, setTurns] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const busyRef = useRef(false);
  const conversationRef = useRef(null);
  const endRef = useRef(null);

  const configRes = useResource('/ai/config');
  const historyRes = useResource('/ai/conversations?scope=analytics&limit=30');
  const historyItems = historyRes.data?.items || [];
  const configuredSuggestions = configRes.data?.suggestions?.analytics;
  const suggestions = Array.isArray(configuredSuggestions) && configuredSuggestions.length
    ? configuredSuggestions
    : FALLBACK_SUGGESTIONS;
  const maxChars = configRes.data?.maxMessageChars || 1500;

  const setActiveConversation = useCallback((id) => {
    conversationRef.current = id;
    setConversationId(id);
  }, []);

  const buildRange = useCallback(() => {
    if (preset === 'custom') {
      if (!from || !to) return { error: 'Choose both a start date and an end date for the custom range, or pick another date range.' };
      if (from > to) return { error: 'The start date must be on or before the end date.' };
      return { range: { preset: 'custom', from, to } };
    }
    // Only the Custom option uses the start/end date inputs. Any other range is
    // driven by the select alone, so leftover custom dates never leak into it.
    return preset ? { range: { preset } } : {};
  }, [preset, from, to]);

  const ask = useCallback(async (rawQuestion) => {
    const text = String(rawQuestion ?? '').trim();
    if (!text || busyRef.current) return;
    const built = buildRange();
    if (built.error) {
      setError(built.error);
      return;
    }
    const userTurn = { id: uid(), role: 'user', text };
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setTurns((prev) => [...prev, userTurn]);
    setQuestion('');
    try {
      const body = {
        question: text,
        ...(conversationRef.current && { conversationId: conversationRef.current }),
        ...(built.range && { range: built.range }),
      };
      const { data } = await api('/ai/analytics', { method: 'POST', body });
      setTurns((prev) => [...prev, {
        id: uid(), role: 'assistant', text: data.reply || '', data,
      }]);
      if (data.conversationId) setActiveConversation(data.conversationId);
      historyRes.reload();
    } catch (err) {
      setTurns((prev) => prev.filter((turn) => turn.id !== userTurn.id));
      setQuestion(text);
      setError(err?.message || 'Could not run that analysis right now. Please try again.');
      if (err?.status === 404 && conversationRef.current) setActiveConversation(null);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [buildRange, historyRes, setActiveConversation]);

  const askSuggestion = useCallback((text) => {
    if (busyRef.current) return;
    ask(text);
  }, [ask]);

  const handleSubmit = (event) => {
    event.preventDefault();
    ask(question);
  };

  const handleComposerKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
      event.preventDefault();
      ask(question);
    }
  };

  const startNew = useCallback(() => {
    if (busyRef.current) return;
    setActiveConversation(null);
    setTurns([]);
    setError(null);
    setQuestion('');
  }, [setActiveConversation]);

  const openHistory = useCallback(async (item) => {
    if (!item?.id || busyRef.current) return;
    setError(null);
    setLoadingHistory(true);
    try {
      const { data } = await api(`/ai/conversations/${item.id}`);
      setActiveConversation(data.id);
      setTurns((data.messages || []).map((message) => ({
        id: uid(),
        role: message.role,
        text: message.text || '',
        data: message.role === 'assistant' ? (message.data || {}) : undefined,
      })));
      setQuestion('');
    } catch (err) {
      setError(err?.status === 404
        ? 'That conversation could not be found.'
        : (err?.message || 'Could not load that conversation.'));
      if (err?.status === 404) {
        setActiveConversation(null);
        historyRes.reload();
      }
    } finally {
      setLoadingHistory(false);
    }
  }, [historyRes, setActiveConversation]);

  const deleteHistory = useCallback(async (item) => {
    if (!item?.id) return;
    setDeletingId(item.id);
    try {
      await api(`/ai/conversations/${item.id}`, { method: 'DELETE' });
      if (conversationRef.current === item.id) startNew();
      historyRes.reload();
      toast.success('Conversation deleted', 'The analysis was removed from your history.');
    } catch (err) {
      toast.error('Could not delete conversation', err.message);
    } finally {
      setDeletingId(null);
    }
  }, [historyRes, startNew, toast]);

  const lastAssistantIndex = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i -= 1) {
      if (turns[i].role === 'assistant') return i;
    }
    return -1;
  }, [turns]);

  const customIncomplete = preset === 'custom' && (!from || !to);
  const canAsk = Boolean(question.trim()) && !busy && !customIncomplete;

  return (
    <div className="ai-page ai-analytics-page stack-lg">
      <section className="hero ai-hero ai-hero-analytics">
        <div className="hero-copy">
          <span className="hero-eyebrow">
            <Sparkles size={14} aria-hidden="true" />
            SmartClinic AI Analytics · {isAdmin ? 'All approved organizations' : 'Your organization only'}
          </span>
          <h1>Ask AI About Your Hospital</h1>
          <p>
            Ask about appointments, doctors, patients or revenue in plain English or Hindi. Every number comes from
            live SmartClinic data through a fixed, organization-scoped query — never from an AI guess — together with
            the date range and metric definitions used.
          </p>
          <div className="hero-actions">
            <Button variant="light" icon={Plus} onClick={startNew}>New question</Button>
            <Button variant="ghost-light" icon={RefreshCw} onClick={historyRes.reload}>Refresh history</Button>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="hero-ring hero-ring-1" />
          <span className="hero-ring hero-ring-2" />
          <span className="hero-pulse"><BarChart3 size={36} /></span>
          <div className="hero-float">
            <span className="hero-float-icon"><ShieldCheck size={17} /></span>
            <div>
              <small>Data access</small>
              <strong>{isAdmin ? 'Approved orgs · scoped queries' : 'Your organization only'}</strong>
            </div>
          </div>
        </div>
      </section>

      <div className="ai-layout ai-analytics-layout">
        <aside className="card card-pad ai-history" aria-label="Analytics history">
          <div className="ai-history-head">
            <div className="card-head-title">
              <span className="card-head-icon"><History size={17} aria-hidden="true" /></span>
              <div>
                <h3>Past analyses</h3>
                <p className="card-sub">Only visible to you</p>
              </div>
            </div>
            <Button variant="secondary" size="sm" icon={Plus} onClick={startNew}>New</Button>
          </div>
          {historyRes.error && !historyRes.data && (
            <p className="ai-history-error" role="alert">
              {historyRes.error}{' '}
              <button type="button" className="text-btn" onClick={historyRes.reload}>Try again</button>
            </p>
          )}
          <AiConversationHistory
            items={historyItems}
            loading={historyRes.loading}
            activeId={conversationId}
            onSelect={openHistory}
            onDelete={deleteHistory}
            deletingId={deletingId}
            emptyTitle="No analyses yet"
            emptyText="Questions you ask will be saved here with their answers so you can revisit them."
          />
        </aside>

        <div className="ai-analytics-main stack-lg">
          <section className="card card-pad ai-ask-card" aria-label="Ask a question about your organization">
            <div className="ai-ask-head">
              <span className="card-head-icon"><Sparkles size={17} aria-hidden="true" /></span>
              <div>
                <h3>Ask a question</h3>
                <p className="card-sub">
                  {isAdmin
                    ? 'Platform administrator view — answers cover all approved organizations unless you name one or pick a single organization in the question.'
                    : 'Answers are limited to your own organization. Cross-organization comparisons are restricted to platform administrators.'}
                </p>
              </div>
            </div>

            <form className="ai-ask-form" onSubmit={handleSubmit}>
              <label className="sr-only" htmlFor="ai-analytics-question">Question</label>
              <textarea
                id="ai-analytics-question"
                className="input textarea ai-ask-input"
                rows={2}
                value={question}
                maxLength={maxChars}
                placeholder="e.g. How much revenue did we collect last month? Which doctor completed the most appointments this month?"
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={handleComposerKeyDown}
                disabled={busy}
                aria-label="Ask an analytics question"
              />

              <div className="ai-ask-controls">
                <div className="ai-range-controls">
                  <label className="ai-range-field">
                    <span>Date range</span>
                    <Select
                      value={preset}
                      onChange={(event) => setPreset(event.target.value)}
                      disabled={busy}
                      aria-label="Date range"
                    >
                      {RANGE_OPTIONS.map((option) => (
                        <option key={option.value || 'auto'} value={option.value}>{option.label}</option>
                      ))}
                    </Select>
                  </label>
                  {preset === 'custom' && (
                    <>
                      <label className="ai-range-field">
                        <span>From</span>
                        <Input
                          type="date"
                          value={from}
                          max={to || undefined}
                          onChange={(event) => setFrom(event.target.value)}
                          disabled={busy}
                          aria-label="Start date"
                        />
                      </label>
                      <label className="ai-range-field">
                        <span>To</span>
                        <Input
                          type="date"
                          value={to}
                          min={from || undefined}
                          onChange={(event) => setTo(event.target.value)}
                          disabled={busy}
                          aria-label="End date"
                        />
                      </label>
                    </>
                  )}
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  icon={Send}
                  loading={busy}
                  disabled={!canAsk}
                  className="ai-ask-submit"
                >
                  Ask AI
                </Button>
              </div>
            </form>

            <p className="ai-ask-hint">
              <ShieldCheck size={13} aria-hidden="true" />
              {configRes.data?.externalProcessing?.enabled
                ? 'External AI polishing is enabled on this deployment. It is used only while you have consented to external AI processing for the current privacy notice; otherwise answers stay on the built-in rules engine.'
                : 'Answers come from the built-in rules engine on this server; no external AI provider receives your questions or clinic data.'}
            </p>

            {customIncomplete && (
              <p className="ai-ask-hint ai-ask-hint-warn">
                <Info size={13} aria-hidden="true" /> Pick both a start and an end date to use a custom range.
              </p>
            )}
            {preset === 'custom' && from && to && from > to && (
              <p className="ai-ask-hint ai-ask-hint-warn" role="alert">
                <AlertTriangle size={13} aria-hidden="true" /> The start date must be on or before the end date.
              </p>
            )}
            {error && (
              <div className="ai-alert ai-alert-error" role="alert">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>{error}</span>
                <button type="button" className="ai-alert-close" aria-label="Dismiss error" onClick={() => setError(null)}>
                  ×
                </button>
              </div>
            )}

            <div className="ai-ask-suggest">
              <span className="ai-ask-suggest-label">Try asking</span>
              <div className="ai-suggestions">
                {suggestions.slice(0, 10).map((text) => (
                  <button
                    key={text}
                    type="button"
                    className="ai-suggestion"
                    disabled={busy}
                    onClick={() => askSuggestion(text)}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
            <p className="ai-ask-hint">
              <Info size={13} aria-hidden="true" />
              <span>
                Leave the date range on <strong>Auto</strong> to use any dates in your question (for example “last month”
                or “in December 2026”); otherwise the default period for that metric is used and shown with the answer.
              </span>
            </p>
          </section>

          {loadingHistory && (
            <div className="card card-pad ai-thinking" role="status">
              <span className="ai-typing" aria-hidden="true"><i /><i /><i /></span>
              Loading saved analysis…
            </div>
          )}

          {!loadingHistory && turns.length === 0 && (
            <section className="card card-pad ai-analytics-guide">
              <div className="card-head-title">
                <span className="card-head-icon"><BarChart3 size={17} aria-hidden="true" /></span>
                <div>
                  <h3>How this works</h3>
                  <p className="card-sub">Natural-language questions, deterministic answers from real data.</p>
                </div>
              </div>
              <ol className="ai-guide-steps">
                <li>
                  <span className="ai-guide-num">1</span>
                  <div>
                    <strong>Ask in your own words</strong>
                    <p>English, Hindi or Hinglish — for example “इस महीने कुल कितने अपॉइंटमेंट थे?” or “UPI collections and pending payments”.</p>
                  </div>
                </li>
                <li>
                  <span className="ai-guide-num">2</span>
                  <div>
                    <strong>A fixed, scoped query runs</strong>
                    <p>The assistant picks an allowlisted operation, applies your date range and resolves your organization permissions before any aggregation runs.</p>
                  </div>
                </li>
                <li>
                  <span className="ai-guide-num">3</span>
                  <div>
                    <strong>You get cards, a chart, a table and definitions</strong>
                    <p>Each answer includes the period used and how metrics such as completion rate, net revenue and pending payments are calculated.</p>
                  </div>
                </li>
              </ol>
              <div className="ai-guide-topics">
                <div><span><CalendarDays size={16} aria-hidden="true" /></span><strong>Appointments</strong><small>Volume, completion and cancellation rates, peaks, trends, comparisons</small></div>
                <div><span><Stethoscope size={16} aria-hidden="true" /></span><strong>Doctors</strong><small>Top performers, workload, cancellations, active count, specialization demand</small></div>
                <div><span><Users size={16} aria-hidden="true" /></span><strong>Patients</strong><small>Unique visited, booked, new and returning patients, demand days</small></div>
                <div><span><IndianRupee size={16} aria-hidden="true" /></span><strong>Revenue</strong><small>Net received, refunds, pending balances, UPI, per doctor and department</small></div>
                {isAdmin && (
                  <div><span><Building2 size={16} aria-hidden="true" /></span><strong>Organizations</strong><small>Branch comparison by appointments and revenue, top specialization</small></div>
                )}
              </div>
              <p className="ai-guide-foot">
                <ShieldCheck size={14} aria-hidden="true" />
                {isAdmin
                  ? 'Only approved organizations are included. Pending and rejected organizations are never queried.'
                  : 'Your account can only query data belonging to your own organization.'}
              </p>
            </section>
          )}

          {!loadingHistory && turns.map((turn, index) => (
            turn.role === 'user' ? (
              <div className="ai-question-row" key={turn.id}>
                <span className="ai-question-tag">You asked</span>
                <p>{turn.text}</p>
              </div>
            ) : (
              <AnalyticsAnswer
                key={turn.id}
                turn={turn}
                isLatest={index === lastAssistantIndex}
                busy={busy}
                onSuggestion={askSuggestion}
              />
            )
          ))}

          {busy && (
            <div className="card card-pad ai-thinking" role="status">
              <span className="ai-typing" aria-hidden="true"><i /><i /><i /></span>
              Running the organization-scoped query…
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>
    </div>
  );
}
