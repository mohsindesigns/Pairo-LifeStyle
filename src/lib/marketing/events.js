// Marketing event bus. emitMarketingEvent never throws and records nothing itself (activities are
// written by the callers); it hands every event to the automation engine.
//
// Event types and payloads:
//   contact.created    { contact }
//   contact.subscribed { contact, method }
//   source.added       { contact, source: { type, refId, label, at } }
//   order.placed       { contact, order: { refId, total, at }, isFirstOrder }
//   cart.abandoned     { contact, cart: { id, total, items, recoveryUrl } }
//   tag.added          { contact, tag }        (one event per contact per new tag)
//   email.opened       { contact, message }
//   email.clicked      { contact, message, url }

export const MARKETING_EVENT_TYPES = [
  "contact.created",
  "contact.subscribed",
  "source.added",
  "order.placed",
  "cart.abandoned",
  "tag.added",
  "email.opened",
  "email.clicked",
];

/**
 * @param {string} type one of MARKETING_EVENT_TYPES
 * @param {object} payload
 * @returns {Promise<void>} resolves once the automation engine has handled the event (or failed)
 */
export async function emitMarketingEvent(type, payload = {}) {
  try {
    if (!MARKETING_EVENT_TYPES.includes(type)) {
      console.warn(`[marketing] ignoring unknown event type "${type}"`);
      return;
    }
    // Loaded lazily: the automation engine imports the contact and queue modules, which import
    // this file, so a static import would be circular.
    const { handleMarketingEvent } = await import("./automations");
    if (typeof handleMarketingEvent === "function") await handleMarketingEvent(type, payload || {});
  } catch (err) {
    console.error(`[marketing] event ${type} failed in the automation engine:`, err?.message || err);
  }
}
