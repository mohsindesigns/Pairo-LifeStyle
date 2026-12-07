"use client";

import { Button, Card, DataTable } from "@/components/admin/marketing/ui";
import { TRIGGERS } from "./flow-model";
import { RecoveryWarning } from "./shared";

// "Add from a recipe": a postbox holding a plain table of the ready-made flows (wp-admin style).
export default function RecipeGallery({ recipes, onUse, busyKey, disabled }) {
  const columns = [
    {
      key: "name",
      label: "Recipe",
      render: (r) => (
        <span className="mk-cell-stack">
          <span className="mk-strong">{r.name}</span>
          <span className="mk-hint">{r.description || r.tagline}</span>
          {r.warning === "builtin_recovery" && <RecoveryWarning compact />}
          {r.warning === "all_eligible" && (
            <span className="mkf-recipe-note">
              Also emails contacts who have not opted in, about their own request (leads rarely tick a marketing opt-in). You can change
              that in the flow settings.
            </span>
          )}
        </span>
      ),
    },
    {
      key: "steps",
      label: "Steps",
      hideOnMobile: true,
      render: (r) => (
        <span className="mkf-recipe-steps">
          {[TRIGGERS[r.trigger]?.label, ...r.outline].filter(Boolean).join(" → ")}
        </span>
      ),
    },
    { key: "emails", label: "Emails", render: (r) => `${r.emails} over ${r.duration}` },
    {
      key: "use",
      label: <span className="mk-sr-only">Action</span>,
      align: "right",
      render: (r) => (
        <Button
          size="sm"
          loading={busyKey === r.key}
          disabled={disabled || (busyKey && busyKey !== r.key)}
          onClick={() => onUse(r.key)}
          aria-label={`Use the ${r.name} recipe`}
        >
          Use recipe
        </Button>
      ),
    },
  ];
  return (
    <Card title="Add from a recipe" padded={false}>
      <p className="mkf-recipes-intro">Each recipe is created as a draft with its emails written. Nothing sends until you activate it.</p>
      <DataTable caption="Recipes" columns={columns} rows={recipes} rowKey="key" />
    </Card>
  );
}
