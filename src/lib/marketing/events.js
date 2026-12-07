// Marketing event bus. Pairo has no email automations yet, so events are accepted and dropped;
// when automations are added, hand them to the automation engine here (same signature as the
// Imperium store's version). Never throws.
//
// Event types: contact.created · contact.subscribed · source.added · order.placed ·
// cart.abandoned · tag.added · email.opened · email.clicked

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

export async function emitMarketingEvent(type, payload = {}) {}
