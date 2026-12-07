"use client";

import { useEffect, useRef, useState } from "react";

/*
 * The Dashboard's "Net sales" chart, inline SVG: net sales per bucket as a blue line over a light
 * area, the previous period dashed grey, orders as pale bars on a right-hand axis. The highest
 * point is marked (with its tooltip on desktop) until the pointer picks another one.
 *
 *   points: [{ label, tip, prevTip, net, orders, prevNet }]
 *   compact: the phone geometry (shorter, fewer axis labels, no resting tooltip)
 */

const GEO = {
  full: { height: 404, top: 12, bottom: 26, left: 44, right: 28, yTicks: 4 },
  compact: { height: 170, top: 10, bottom: 22, left: 36, right: 22, yTicks: 2 },
};

function niceStep(raw) {
  if (!(raw > 0)) return 25;
  const e = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= raw - 1e-9) return m * e;
  return 10 * e;
}

const f1 = (n) => n.toFixed(1);

export default function SalesChart({ points, money, symbol = "$", compact = false, ariaLabel }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(compact ? 356 : 700);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.floor(entry.contentRect.width);
      if (w > 0) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const g = compact ? GEO.compact : GEO.full;
  const H = g.height;
  const y0 = g.top;
  const y1 = H - g.bottom;
  const n = points.length;

  const maxNet = Math.max(0, ...points.map((p) => p.net), ...points.map((p) => p.prevNet));
  const yStep = niceStep(maxNet / g.yTicks);
  const yTop = yStep * g.yTicks;
  const yAt = (v) => y1 - (v / yTop) * (y1 - y0);
  const useK = yTop >= 1000;
  const yLabel = (v) => (v === 0 ? `${symbol}0` : useK ? `${symbol}${+(v / 1000).toFixed(2)}k` : `${symbol}${v}`);
  // Room for the longest money label (a currency code is wider than "$").
  const longest = Math.max(...Array.from({ length: g.yTicks + 1 }, (_, k) => yLabel(yStep * k).length));
  const x0 = Math.max(g.left, Math.ceil(longest * 6.4) + 12);
  const x1 = width - g.right;
  const step = n > 1 ? (x1 - x0) / (n - 1) : 0;
  const xAt = (i) => (n > 1 ? x0 + i * step : (x0 + x1) / 2);

  const maxOrders = Math.max(0, ...points.map((p) => p.orders));
  const oTop = Math.max(1, Math.ceil(maxOrders * 1.5));
  const oAt = (v) => y1 - (v / oTop) * (y1 - y0);
  const oLabels = compact ? [oTop] : oTop <= 6 ? Array.from({ length: oTop }, (_, i) => i + 1) : [1, 2, 3, 4].map((k) => Math.round((oTop * k) / 4));
  const barW = Math.max(2, step * 0.434);

  const line = points.map((p, i) => `${i ? "L" : "M"}${f1(xAt(i))} ${f1(yAt(p.net))}`).join(" ");
  const prevLine = points.map((p, i) => `${i ? "L" : "M"}${f1(xAt(i))} ${f1(yAt(p.prevNet))}`).join(" ");
  const area = n ? `${line} L${f1(xAt(n - 1))} ${f1(y1)} L${f1(x0)} ${f1(y1)} Z` : "";

  // X labels at least 62px apart; the last bucket is labelled too when there is room for it.
  const every = Math.max(1, Math.ceil(62 / (step || 62)));
  const xLabels = [];
  for (let i = 0; i < n; i += every) xLabels.push(i);
  if (n > 1 && xLabels[xLabels.length - 1] !== n - 1 && (n - 1 - xLabels[xLabels.length - 1]) * step >= 40) xLabels.push(n - 1);

  let peak = -1;
  points.forEach((p, i) => { if (p.net > 0 && (peak < 0 || p.net > points[peak].net)) peak = i; });
  const active = hover ?? (peak >= 0 ? peak : null);
  const showTip = hover != null || (!compact && active != null);

  const pick = (e) => {
    if (!n) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * width;
    setHover(Math.max(0, Math.min(n - 1, Math.round((x - x0) / (step || 1)))));
  };

  let tip = null;
  if (active != null && showTip) {
    const p = points[active];
    const px = xAt(active);
    const py = yAt(p.net);
    const l1 = `${p.tip} (vs ${p.prevTip})`;
    const l2 = `${money(p.net)} · ${p.orders} ${p.orders === 1 ? "order" : "orders"}`;
    const w = Math.max(150, Math.ceil(Math.max(l1.length * 6.1, l2.length * 7.2)) + 20);
    const tx = px + 10 + w > width ? px - 10 - w : px + 10;
    const ty = Math.min(Math.max(py - 6, 0), y1 - 46);
    tip = (
      <g pointerEvents="none">
        <rect x={f1(tx)} y={f1(ty)} width={w} height="46" rx="3" fill="#1d2327" />
        <text x={f1(tx + 10)} y={f1(ty + 16)} fontSize="11" fill="#c3c4c7">{l1}</text>
        <text x={f1(tx + 10)} y={f1(ty + 34)} fontSize="12" fill="#fff" fontWeight="600">{l2}</text>
      </g>
    );
  }

  return (
    <div ref={wrapRef} className="w-full min-w-0">
      <svg
        width={width}
        height={H}
        viewBox={`0 0 ${width} ${H}`}
        role="img"
        aria-label={ariaLabel}
        className="block touch-pan-y"
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setHover(null)}
      >
        {Array.from({ length: g.yTicks + 1 }, (_, k) => {
          const v = yStep * k;
          const y = yAt(v);
          return (
            <g key={`y${k}`}>
              <line x1={x0} x2={x1} y1={f1(y)} y2={f1(y)} stroke="#f0f0f1" strokeWidth="1" />
              <text x={x0 - 8} y={f1(y + 4)} textAnchor="end" fontSize="11" fill="#646970">{yLabel(v)}</text>
            </g>
          );
        })}
        {points.map((p, i) => (p.orders > 0 ? (
          <rect key={`b${i}`} x={f1(xAt(i) - barW / 2)} y={f1(oAt(p.orders))} width={f1(barW)} height={f1(y1 - oAt(p.orders))} fill="#c5d9ed" rx="1" />
        ) : null))}
        {oLabels.map((v) => (
          <text key={`o${v}`} x={x1 + 8} y={f1(oAt(v) + 4)} fontSize="11" fill="#646970">{v}</text>
        ))}
        {n > 0 && <path d={area} fill="#2271b1" fillOpacity="0.07" />}
        {n > 0 && <path d={prevLine} fill="none" stroke="#8c8f94" strokeWidth="1.5" strokeDasharray="4 4" />}
        {n > 0 && <path d={line} fill="none" stroke="#2271b1" strokeWidth="2" strokeLinejoin="round" />}
        {active != null && <circle cx={f1(xAt(active))} cy={f1(yAt(points[active].net))} r="4" fill="#fff" stroke="#2271b1" strokeWidth="2" />}
        {tip}
        {xLabels.map((i) => (
          <text key={`x${i}`} x={f1(xAt(i))} y={H - 6} textAnchor="middle" fontSize="11" fill="#646970">{points[i].label}</text>
        ))}
      </svg>
    </div>
  );
}
