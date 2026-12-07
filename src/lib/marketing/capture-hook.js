import { after } from "next/server";

// Runs a marketing capture after the response has been sent, so it can never slow down, break or
// change the request that triggered it. The capture module is imported lazily inside the task:
// even a broken marketing module cannot stop a form or checkout route from loading.
//
//   scheduleCapture("contact form", (m) => m.captureLead({ ... }));
//
// `task` receives the src/lib/marketing/capture.js module. Failures are logged with
// console.error and swallowed.

export function scheduleCapture(label, task) {
  const run = async () => {
    try {
      const mod = await import("./capture");
      await task(mod);
    } catch (err) {
      console.error(`[marketing] ${label} capture failed:`, err?.message || err);
      return;
    }
    // One short tick right away, so a flow's first email (welcome, lead follow-up, order thank-you)
    // goes out within seconds instead of waiting for the next cron run or an open admin tab.
    // The tick holds its own lock and returns at once if another tick is running.
    try {
      const { runMarketingTick } = await import("./queue");
      await runMarketingTick({ deadlineMs: 6000 });
    } catch (err) {
      console.error(`[marketing] tick after ${label} capture failed:`, err?.message || err);
    }
  };
  try {
    // Inside a route handler: runs once the response is finished (waitUntil on serverless).
    after(run);
  } catch {
    // Outside a request (scripts, tests): run detached; errors are already caught in run().
    run();
  }
}
