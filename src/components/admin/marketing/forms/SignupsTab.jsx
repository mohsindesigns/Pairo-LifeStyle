"use client";

// Sign-ups tab: the people this form captured, newest first.

import { useEffect, useState } from "react";
import Link from "next/link";
import { DataTable, EmptyState, Notice, api, formatDateTime } from "@/components/admin/marketing/ui";

export default function SignupsTab({ formId }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    api(`/api/admin/marketing/forms/${formId}/signups`, { query: { page } })
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [formId, page]);

  const columns = [
    { key: "date", label: "Date", render: (r) => formatDateTime(r.createdAt) },
    {
      key: "email",
      label: "Email",
      render: (r) => (
        <span className="mk-cell-stack">
          <Link href={`/admin/marketing/contacts?q=${encodeURIComponent(r.email)}`} className="mk-row-title">
            {r.email}
          </Link>
          {r.status === "pending" && <span className="mk-hint">Waiting for them to confirm (double opt-in)</span>}
        </span>
      ),
    },
    { key: "name", label: "Name", render: (r) => r.firstName || "–" },
    { key: "phone", label: "Phone", hideOnMobile: true, render: (r) => r.phone || "–" },
    { key: "extra", label: "Birthday / gender", hideOnMobile: true, render: (r) => [r.birthday, r.gender].filter(Boolean).join(" · ") || "–" },
    { key: "code", label: "Reward code", render: (r) => (r.rewardCode ? <code className="mk-code">{r.rewardCode}</code> : "–") },
  ];

  return (
    <div className="mk-stack">
      {error && <Notice tone="danger">{error}</Notice>}
      <DataTable
        caption="Sign-ups through this form"
        columns={columns}
        rows={data?.signups || []}
        rowKey="_id"
        loading={!data && !error}
        skeletonRows={4}
        page={data?.page}
        pageSize={data?.pageSize}
        total={data?.total}
        onPageChange={setPage}
        empty={<EmptyState compact title="No sign-ups yet." body="People who sign up through this form appear here, and in Contacts with this form as their source." />}
      />
    </div>
  );
}
