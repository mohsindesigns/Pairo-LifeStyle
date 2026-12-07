"use client";

// Chart pieces for the marketing screens (inline SVG, see ./LineChartSvg). Kept out of ui/index.js
// so pages that only need the kit do not load them. Conventions: one axis, recessive hairline grid, tooltip on hover,
// a legend only when there are 2+ series, text in text colours (never the series colour).

import Link from "next/link";
import LineChartSvg from "./LineChartSvg";
import { formatCompact, formatNumber, formatPercent } from "./index";

const INK = "#1d2327";
const MUTED = "#646970";
const GRID = "#ececed";
export const SERIES_BLUE = "#2271b1";

function parseDay(d) {
  // "YYYY-MM-DD" → local Date at noon (avoids DST/UTC edge flips when formatting)
  const [y, m, day] = String(d).split("-").map(Number);
  return new Date(y, (m || 1) - 1, day || 1, 12);
}

export function formatDayShort(d) {
  return parseDay(d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatDayLong(d) {
  return parseDay(d).toLocaleDateString(undefined, { weekday: "short", year: "numeric", month: "short", day: "numeric" });
}

function TrendTooltip({ point, valueLabel, renderExtra, periodLabel }) {
  return (
    <div className="mk-chart-tip">
      <div className="mk-chart-tip-title">{periodLabel ? periodLabel(point) : formatDayLong(point.date)}</div>
      <div className="mk-chart-tip-row">
        <span className="mk-chart-key" style={{ background: SERIES_BLUE }} aria-hidden="true" />
        <strong>{formatNumber(point.value)}</strong> {valueLabel}
      </div>
      {renderExtra && <div className="mk-chart-tip-extra">{renderExtra(point)}</div>}
    </div>
  );
}

/**
 * Single-series area trend. data: [{ date: "YYYY-MM-DD", value, ...extra }]. fill: grow to the
 * card's spare height (inside a Card with bodyClassName="mk-card-body--fill") instead of `height`.
 * valueLabel: noun for the tooltip ("new contacts"). renderExtra(point): extra tooltip line.
 */
export function AreaTrend({ data, height = 240, fill = false, valueLabel = "", renderExtra, periodLabel, ariaLabel }) {
  return (
    <div className={fill ? "mk-chart mk-chart--fill" : "mk-chart"} style={fill ? undefined : { height }} role="img" aria-label={ariaLabel}>
      <LineChartSvg
        data={data || []}
        xKey="date"
        xLabel={formatDayShort}
        yLabel={(v) => formatCompact(v)}
        series={[{ key: "value", color: SERIES_BLUE, area: true }]}
        height={fill ? 200 : height}
        renderTip={(point) => <TrendTooltip point={point} valueLabel={valueLabel} renderExtra={renderExtra} periodLabel={periodLabel} />}
      />
    </div>
  );
}

/**
 * Horizontal bar list: rows [{ key, label, value, part?, href?, title? }]. When rows carry `part`
 * (a subset of value, e.g. subscribed), the bar is split in two and a legend is shown.
 */
export function BarList({ rows, partLabel, restLabel, valueLabel = "contacts", emptyLabel = "No data yet." }) {
  const list = Array.isArray(rows) ? rows : [];
  const max = Math.max(1, ...list.map((r) => Number(r.value) || 0));
  const twoSeries = list.some((r) => r.part !== undefined && r.part !== null);
  if (list.length === 0) return <p className="mk-muted">{emptyLabel}</p>;
  return (
    <div className="mk-barlist">
      {twoSeries && (
        <div className="mk-legend" aria-hidden="true">
          <span className="mk-legend-item">
            <span className="mk-chart-key" style={{ background: SERIES_BLUE }} />
            {partLabel}
          </span>
          <span className="mk-legend-item">
            <span className="mk-chart-key" style={{ background: "#a9c9e8" }} />
            {restLabel}
          </span>
        </div>
      )}
      <ul className="mk-barlist-rows">
        {list.map((r) => {
          const value = Number(r.value) || 0;
          const part = Math.min(value, Number(r.part) || 0);
          const width = (value / max) * 100;
          const partPct = value > 0 ? (part / value) * 100 : 0;
          const share = value > 0 && twoSeries ? `${formatPercent(part / value, 0)} ${partLabel?.toLowerCase?.() || ""}`.trim() : null;
          const tip = `${r.label}: ${formatNumber(value)} ${valueLabel}${twoSeries ? `, ${formatNumber(part)} ${partLabel?.toLowerCase?.() || ""} (${formatPercent(value ? part / value : 0, 0)})` : ""}`;
          const labelEl = r.href ? (
            <Link href={r.href} className="mk-link mk-barlist-label">
              {r.label}
            </Link>
          ) : (
            <span className="mk-barlist-label">{r.label}</span>
          );
          return (
            <li key={r.key} className={value === 0 ? "mk-barlist-row mk-barlist-row--zero" : "mk-barlist-row"} title={r.title || tip}>
              <div className="mk-barlist-head">
                {labelEl}
                <span className="mk-barlist-value mk-num">
                  {formatNumber(value)}
                  {share && <span className="mk-barlist-share"> · {share}</span>}
                </span>
              </div>
              <div className="mk-barlist-track" aria-hidden="true">
                {value > 0 && (
                  <div className="mk-barlist-bar" style={{ width: `${Math.max(width, 1.5)}%` }}>
                    {twoSeries ? (
                      <>
                        {part > 0 && <span className="mk-barlist-seg" style={{ width: `${partPct}%`, background: SERIES_BLUE }} />}
                        {part < value && <span className="mk-barlist-seg" style={{ flex: 1, background: "#a9c9e8" }} />}
                      </>
                    ) : (
                      <span className="mk-barlist-seg" style={{ flex: 1, background: SERIES_BLUE }} />
                    )}
                  </div>
                )}
              </div>
              <span className="mk-sr-only">{tip}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * One whole split into parts: parts [{ key, label, value, color, href? }]. Thin bar + legend with
 * counts and shares. Zero parts draw nothing in the bar but stay in the legend.
 */
export function SegmentedBar({ parts, total: totalProp, valueLabel = "contacts" }) {
  const list = Array.isArray(parts) ? parts : [];
  const total = totalProp ?? list.reduce((s, p) => s + (Number(p.value) || 0), 0);
  const summary = list.map((p) => `${p.label} ${formatNumber(p.value)} (${formatPercent(total ? p.value / total : 0, 0)})`).join(", ");
  return (
    <div className="mk-segbar">
      <div className="mk-segbar-track" role="img" aria-label={`${formatNumber(total)} ${valueLabel}: ${summary}`}>
        {total > 0 &&
          list
            .filter((p) => Number(p.value) > 0)
            .map((p) => (
              <span
                key={p.key}
                className="mk-segbar-part"
                style={{ flexGrow: Number(p.value), background: p.color }}
                title={`${p.label}: ${formatNumber(p.value)} (${formatPercent(p.value / total, 1)})`}
              />
            ))}
      </div>
      <ul className="mk-segbar-legend">
        {list.map((p) => {
          const label = (
            <>
              <span className="mk-chart-key" style={{ background: p.color }} aria-hidden="true" />
              <span className="mk-segbar-name">{p.label}</span>
            </>
          );
          return (
            <li key={p.key} className="mk-segbar-item">
              {p.href ? (
                <Link href={p.href} className="mk-segbar-label mk-link">
                  {label}
                </Link>
              ) : (
                <span className="mk-segbar-label">{label}</span>
              )}
              <span className="mk-segbar-count mk-num">{formatNumber(p.value)}</span>
              <span className="mk-segbar-pct mk-num">{formatPercent(total ? p.value / total : 0, 0)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const CHART_INK = INK;
