"use client";

// A small inline-SVG line/area chart for the marketing screens (no chart library: the deploy does
// not install new packages). One y-axis from 0, a hairline grid, x labels spaced so they never
// collide, and a crosshair with a tooltip on hover/tap.
//
//   data:    [{ ...point }]               xKey: field holding the x value
//   series:  [{ key, color, area? }]       xLabel(x): short axis label
//   renderTip(point): tooltip contents (HTML, placed next to the crosshair)

import { useEffect, useRef, useState } from "react";

const MUTED = "#646970";
const GRID = "#ececed";
const f1 = (n) => n.toFixed(1);

function niceStep(raw) {
  if (!(raw > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= raw - 1e-9) return Math.max(1, m * e);
  return Math.max(1, 10 * e);
}

export default function LineChartSvg({ data, xKey, series, xLabel, yLabel = (v) => String(v), renderTip, height = 240, minLabelGap = 56 }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(600);
  const [box, setBox] = useState(height);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.floor(entry.contentRect.width);
      const h = Math.floor(entry.contentRect.height);
      if (w > 0) setWidth(w);
      if (h > 40) setBox(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = box;
  const top = 8;
  const bottom = 24;
  const y1 = H - bottom;
  const n = data.length;
  const ticks = 4;
  const max = Math.max(0, ...data.flatMap((p) => series.map((s) => Number(p[s.key]) || 0)));
  const step = niceStep(max / ticks);
  const yTop = step * ticks;
  const yAt = (v) => y1 - ((Number(v) || 0) / yTop) * (y1 - top);
  const longest = Math.max(...Array.from({ length: ticks + 1 }, (_, k) => yLabel(step * k).length));
  const x0 = Math.ceil(longest * 6.4) + 12;
  const x1 = width - 10;
  const dx = n > 1 ? (x1 - x0) / (n - 1) : 0;
  const xAt = (i) => (n > 1 ? x0 + i * dx : (x0 + x1) / 2);

  const every = Math.max(1, Math.ceil(minLabelGap / (dx || minLabelGap)));
  const xLabels = [];
  for (let i = 0; i < n; i += every) xLabels.push(i);
  if (n > 1 && xLabels[xLabels.length - 1] !== n - 1 && (n - 1 - xLabels[xLabels.length - 1]) * dx >= minLabelGap * 0.7) xLabels.push(n - 1);

  const pick = (e) => {
    if (!n) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * width;
    setHover(Math.max(0, Math.min(n - 1, Math.round((x - x0) / (dx || 1)))));
  };

  const tipLeft = hover != null ? xAt(hover) : 0;
  const tipOnLeft = tipLeft > width / 2;

  return (
    <div ref={wrapRef} style={{ position: "relative", width: "100%", height: "100%", minHeight: height }}>
      <svg
        width={width}
        height={H}
        viewBox={`0 0 ${width} ${H}`}
        style={{ display: "block", touchAction: "pan-y" }}
        aria-hidden="true"
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setHover(null)}
      >
        {Array.from({ length: ticks + 1 }, (_, k) => {
          const v = step * k;
          const y = yAt(v);
          return (
            <g key={`y${k}`}>
              <line x1={x0} x2={x1} y1={f1(y)} y2={f1(y)} stroke={GRID} strokeWidth="1" />
              <text x={x0 - 8} y={f1(y + 4)} textAnchor="end" fontSize="11" fill={MUTED}>{yLabel(v)}</text>
            </g>
          );
        })}
        {n > 0 && series.map((s) => {
          const line = data.map((p, i) => `${i ? "L" : "M"}${f1(xAt(i))} ${f1(yAt(p[s.key]))}`).join(" ");
          return (
            <g key={s.key}>
              {s.area && <path d={`${line} L${f1(xAt(n - 1))} ${f1(y1)} L${f1(xAt(0))} ${f1(y1)} Z`} fill={s.color} fillOpacity="0.08" />}
              <path d={line} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {n <= 3 && data.map((p, i) => <circle key={i} cx={f1(xAt(i))} cy={f1(yAt(p[s.key]))} r="4" fill="#fff" stroke={s.color} strokeWidth="2" />)}
            </g>
          );
        })}
        {hover != null && (
          <g pointerEvents="none">
            <line x1={f1(xAt(hover))} x2={f1(xAt(hover))} y1={top} y2={y1} stroke="#a7aaad" strokeWidth="1" />
            {series.map((s) => <circle key={s.key} cx={f1(xAt(hover))} cy={f1(yAt(data[hover][s.key]))} r="4" fill={s.color} stroke="#fff" strokeWidth="2" />)}
          </g>
        )}
        {xLabels.map((i) => (
          <text key={`x${i}`} x={f1(xAt(i))} y={H - 6} textAnchor={i === 0 && n > 1 ? "start" : i === n - 1 && n > 1 ? "end" : "middle"} fontSize="11" fill={MUTED}>
            {xLabel(data[i][xKey])}
          </text>
        ))}
      </svg>
      {hover != null && renderTip && (
        <div
          style={{
            position: "absolute",
            top: 4,
            left: tipOnLeft ? undefined : Math.min(width - 10, tipLeft + 12),
            right: tipOnLeft ? Math.max(0, width - tipLeft + 12) : undefined,
            pointerEvents: "none",
            zIndex: 2,
          }}
        >
          {renderTip(data[hover])}
        </div>
      )}
    </div>
  );
}
