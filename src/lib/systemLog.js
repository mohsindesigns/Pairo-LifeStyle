import mongoose from "mongoose";
import SystemLog from "@/models/SystemLog";

/**
 * Saves a background event to the system log. Best effort: never throws, and does nothing without a database connection
 * (a log entry must never hold up or break the work it describes).
 */
export async function recordSystemEvent({ event, referenceId = "", severity = "info", message = "", metadata } = {}) {
  if (!event || mongoose.connection.readyState !== 1) return;
  try {
    await SystemLog.create({ event, referenceId: referenceId ? String(referenceId) : "", severity, message, metadata });
  } catch (err) {
    console.error(`[SystemLog] Could not save ${event}:`, err.message);
  }
}
