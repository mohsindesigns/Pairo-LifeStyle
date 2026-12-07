"use client";

// Opens & clicks over time: one y-axis (both are counts of people), crosshair tooltip, legend,
// and a table view for screen readers / exact numbers. Colors validated with the dataviz checker
// (#2271b1 / #d4691f: CVD ΔE 21.8, both ≥ 3:1 on white).
import { useMemo, useState } from "react";
import { Table2, LineChart as LineIcon } from "lucide-react";
import { EmptyState, formatNumber } from "@/components/admin/marketing/ui";
import LineChartSvg from "@/components/admin/marketing/ui/LineChartSvg";

export const OPENS_COLOR = "#2271b1";
export const CLICKS_COLOR = "#d4691f";

function parseDay(d) {
  const [y, m, day] = String(d).split("-").map(Number);
  return new Date(y, (m || 1) - 1, day || 1, 12);
}

function labelFor(point, mode, long) {
  if (mode === "daily") {
    return parseDay(point.t).toLocaleDateString(undefined, long ? { weekday: "short", month: "short", day: "numeric", year: "numeric" } : { month: "short", day: "numeric" });
  }
  const d = new Date(point.t);
  if (long) return d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  // midnight ticks carry the date, the others just the hour
  return d.getHours() === 0 ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : d.toLocaleTimeString(undefined, { hour: "numeric" });
}

function Tip({ point: p, mode }) {
  return (
    <div className="mkc-chart-tip">
      <div className="mkc-chart-tip-title">{labelFor(p, mode, true)}{mode === "hourly" ? " (1 hour)" : ""}</div>
      <div className="mkc-chart-tip-row"><div><span className="mkc-legend-swatch" style={{ background: OPENS_COLOR }} />Opened</div><b>{formatNumber(p.opens)}</b></div>
      <div className="mkc-chart-tip-row"><div><span className="mkc-legend-swatch" style={{ background: CLICKS_COLOR }} />Clicked</div><b>{formatNumber(p.clicks)}</b></div>
    </div>
  );
}

export default function TimelineChart({ timeline }) {
  const [mode, setMode] = useState(timeline?.granularity || "hourly");
  const [asTable, setAsTable] = useState(false);
  const data = useMemo(() => (mode === "daily" ? timeline?.daily : timeline?.hourly) || [], [mode, timeline]);
  const any = data.some((p) => p.opens || p.clicks);
  const totals = data.reduce((a, p) => ({ opens: a.opens + p.opens, clicks: a.clicks + p.clicks }), { opens: 0, clicks: 0 });

  return (
    <div>
      <div className="mkc-chart-head">
        <div className="mkc-legend" aria-hidden={asTable || undefined}>
          <span className="mkc-legend-item"><span className="mkc-legend-swatch" style={{ background: OPENS_COLOR }} />First opens</span>
          <span className="mkc-legend-item"><span className="mkc-legend-swatch" style={{ background: CLICKS_COLOR }} />First clicks</span>
        </div>
        <div className="mk-row">
          <div className="mkc-seg" role="group" aria-label="Time scale">
            <button type="button" className="mkc-seg-btn" aria-pressed={mode === "hourly"} onClick={() => setMode("hourly")}>First 72 hours</button>
            <button type="button" className="mkc-seg-btn" aria-pressed={mode === "daily"} onClick={() => setMode("daily")}>Daily</button>
          </div>
          <div className="mkc-seg" role="group" aria-label="View">
            <button type="button" className="mkc-seg-btn" aria-pressed={!asTable} onClick={() => setAsTable(false)} aria-label="Chart view"><LineIcon aria-hidden="true" /></button>
            <button type="button" className="mkc-seg-btn" aria-pressed={asTable} onClick={() => setAsTable(true)} aria-label="Table view"><Table2 aria-hidden="true" /></button>
          </div>
        </div>
      </div>
      {!any ? (
        <EmptyState compact title="No opens or clicks yet" body="They appear here as people read the email. Most opens happen in the first 24 hours." />
      ) : asTable ? (
        <div style={{ maxHeight: 280, overflow: "auto" }}>
          <table className="mkc-plain-table">
            <caption className="mk-sr-only">First opens and first clicks per {mode === "daily" ? "day" : "hour"}</caption>
            <thead><tr><th scope="col">{mode === "daily" ? "Day" : "Hour"}</th><th scope="col" className="mkc-r">Opened</th><th scope="col" className="mkc-r">Clicked</th></tr></thead>
            <tbody>
              {data.filter((p) => p.opens || p.clicks).map((p) => (
                <tr key={p.t}><td>{labelFor(p, mode, true)}</td><td className="mkc-r">{formatNumber(p.opens)}</td><td className="mkc-r">{formatNumber(p.clicks)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ height: 260 }} role="img" aria-label={`Line chart: ${formatNumber(totals.opens)} first opens and ${formatNumber(totals.clicks)} first clicks, ${mode === "daily" ? "per day" : "per hour over the first 72 hours"}. Switch to the table view for exact numbers.`}>
          <LineChartSvg
            data={data}
            xKey="t"
            xLabel={(t) => labelFor({ t }, mode, false)}
            series={[{ key: "opens", color: OPENS_COLOR }, { key: "clicks", color: CLICKS_COLOR }]}
            height={260}
            renderTip={(point) => <Tip point={point} mode={mode} />}
          />
        </div>
      )}
    </div>
  );
}
