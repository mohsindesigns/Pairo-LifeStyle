"use client";

// Product picker for the products block: search published products, tick them, keep the order.

import { useEffect, useState } from "react";
import { Check, PackageSearch } from "lucide-react";
import { Modal, SearchInput, Skeleton, Button, EmptyState, api } from "@/components/admin/marketing/ui";

const cache = new Map(); // id -> { id, name, photo, priceLabel }

/** Product summaries for the given ids (cached; published products only). */
export function useProductSummaries(ids) {
  const key = (ids || []).join(",");
  const [, setTick] = useState(0);
  useEffect(() => {
    const missing = (key ? key.split(",") : []).filter((id) => !cache.has(id));
    if (!missing.length) return undefined;
    let cancelled = false;
    api(`/api/admin/marketing/products-lookup?ids=${missing.join(",")}`)
      .then((d) => {
        for (const it of d.items || []) cache.set(it.id, it);
        for (const id of missing) if (!cache.has(id)) cache.set(id, { id, name: "Unavailable product", missing: true });
        if (!cancelled) setTick((t) => t + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key]);
  return (key ? key.split(",") : []).map((id) => cache.get(id) || { id, name: "Loading…", loading: true });
}

export default function ProductPicker({ open, onClose, selectedIds, onChange, max = 12 }) {
  const [q, setQ] = useState("");
  const [result, setResult] = useState({ q: null, items: [] });
  const [error, setError] = useState("");
  const loading = open && result.q !== q && !error;

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    api(`/api/admin/marketing/products-lookup?limit=48&q=${encodeURIComponent(q)}`)
      .then((d) => {
        if (cancelled) return;
        for (const it of d.items || []) cache.set(it.id, it);
        setResult({ q, items: d.items || [] });
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e.message || "Could not load products.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, q]);

  const selected = selectedIds || [];
  const toggle = (id) => {
    if (selected.includes(id)) onChange(selected.filter((x) => x !== id));
    else if (selected.length < max) onChange([...selected, id]);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Choose products"
      size="lg"
      footer={
        <>
          <span className="eb" style={{ marginRight: "auto" }}>
            <span className="eb-hint">
              {selected.length} selected{selected.length >= max ? ` (maximum ${max})` : ""}. Only published products are listed.
            </span>
          </span>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="eb" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <SearchInput value={q} onChange={setQ} placeholder="Search products by name or SKU" autoFocus />
        {error ? (
          <EmptyState compact icon={PackageSearch} title="Products could not be loaded" body={error} />
        ) : loading && !result.items.length ? (
          <div className="eb-pgrid">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} height={150} radius={10} />
            ))}
          </div>
        ) : result.items.length === 0 ? (
          <EmptyState compact icon={PackageSearch} title="No products found" body={q ? `Nothing matches “${q}”.` : "Publish products in the catalog first."} />
        ) : (
          <div className="eb-pgrid" aria-busy={loading || undefined}>
            {result.items.map((p) => {
              const on = selected.includes(p.id);
              return (
                <button key={p.id} type="button" className="eb-pcard" aria-pressed={on} onClick={() => toggle(p.id)} disabled={!on && selected.length >= max}>
                  {p.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.photo} alt="" loading="lazy" />
                  ) : (
                    <span className="eb-pcard-ph" />
                  )}
                  <span className="eb-pcard-check" aria-hidden="true">
                    <Check />
                  </span>
                  <span className="eb-pname">{p.name}</span>
                  <span className="eb-pprice">{p.priceLabel}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
