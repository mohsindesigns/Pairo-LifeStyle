"use client";

// "Schedule" dialog: a date-time picker in the admin's own timezone, quick picks, and validation
// (at least a minute ahead, at most a year).
import { useMemo, useState } from "react";
import { CalendarClock, FlaskConical, Globe2 } from "lucide-react";
import { Button, Field, Modal, formatNumber, formatRelative } from "@/components/admin/marketing/ui";
import { formatWhen, timeZoneInfo, toLocalInput } from "./utils";
import DateTimePicker from "@/components/ui/DateTimePicker";

function at(daysAhead, hour, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function quickPicks() {
  const now = new Date();
  const inHour = new Date(Math.ceil((now.getTime() + 3600000) / 300000) * 300000);
  const monday = new Date(now);
  monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7));
  monday.setHours(9, 0, 0, 0);
  return [
    { label: "In 1 hour", date: inHour },
    { label: "Tomorrow, 9:00", date: at(1, 9) },
    { label: "Tomorrow, 14:00", date: at(1, 14) },
    { label: "Next Monday, 9:00", date: monday },
  ];
}

function validate(value) {
  if (!value) return "Pick a date and time.";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Pick a valid date and time.";
  const lead = d.getTime() - Date.now();
  if (lead < 60000) return "Pick a time at least 1 minute from now (or use Send now).";
  if (lead > 365 * 86400000) return "Campaigns can be scheduled up to one year ahead.";
  return null;
}

function initialValue(initial) {
  const start = initial && new Date(initial).getTime() > Date.now() + 60000 ? new Date(initial) : at(1, 9);
  return toLocalInput(start);
}

function minValue() {
  return toLocalInput(new Date(Date.now() + 120000));
}

// Mount it only while open (the wizard does): its state starts fresh each time.
export default function ScheduleDialog({ open, onClose, onConfirm, busy, recipients, sandbox, initial }) {
  const [value, setValue] = useState(() => initialValue(initial));
  const [touched, setTouched] = useState(false);
  const [min] = useState(minValue);
  const tz = useMemo(() => timeZoneInfo(), []);
  const picks = useMemo(() => quickPicks(), []);
  const error = validate(value);
  const date = value ? new Date(value) : null;
  const valid = !error && date;

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title="Schedule campaign"
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant="primary"
            icon={CalendarClock}
            loading={busy}
            disabled={!valid}
            onClick={() => { setTouched(true); if (valid) onConfirm(date.toISOString()); }}
          >
            Schedule
          </Button>
        </>
      }
    >
      <div className="mk-stack" style={{ gap: 14 }}>
        <Field label="Send on" required error={touched || value ? error : undefined} hint={valid ? `${formatWhen(date)} · ${formatRelative(date)}` : undefined}>
          <DateTimePicker
            className="mk-input"
            value={value}
            min={min}
            onChange={(e) => { setValue(e.target.value); setTouched(true); }}
            data-autofocus
          />
        </Field>
        <div className="mkc-chips" role="group" aria-label="Quick picks">
          {picks.map((p) => (
            <button key={p.label} type="button" className="mkc-chip" aria-pressed={value === toLocalInput(p.date)} onClick={() => { setValue(toLocalInput(p.date)); setTouched(true); }}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="mkc-count-line mkc-small mkc-muted">
          <Globe2 aria-hidden="true" style={{ width: 14, height: 14 }} />
          Times are in your timezone: {tz.tz}{tz.offset ? ` (${tz.offset})` : ""}
        </div>
        <div className="mkc-small">
          It goes to the <b>{formatNumber(recipients || 0)}</b> {recipients === 1 ? "person" : "people"} who match the audience at that moment.
          You can cancel the schedule any time before then.
        </div>
        {sandbox && (
          <div className="mkc-count-line mkc-small mkc-muted">
            <FlaskConical aria-hidden="true" style={{ width: 14, height: 14 }} />
            Sandbox mode: the send will be simulated.
          </div>
        )}
      </div>
    </Modal>
  );
}
