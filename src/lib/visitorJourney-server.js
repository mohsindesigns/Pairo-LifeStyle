// A visitor's journey for the admin drawer (src/components/admin/VisitorJourneyDrawer.js): their
// latest sessions, each with its page views and the events on each page, plus the abandoned cart
// linked to them (Orders › Abandoned Carts) when the staff member may see carts. Server only.
import { isBounced } from "@/lib/analyticsDimensions";
import AnalyticsSession from "@/models/AnalyticsSession";
import AnalyticsPageView from "@/models/AnalyticsPageView";
import AnalyticsEvent from "@/models/AnalyticsEvent";
import AbandonedCart from "@/models/AbandonedCart";
import "@/models/Order"; // registers the model populate() needs

export const VISITOR_ID_RE = /^[a-zA-Z0-9-]{8,64}$/;

// What the drawer shows of a cart: who, what, where they stopped (no IP or user agent).
const CART_FIELDS = "status orderId items cartSubtotal cartTotal contact shippingAddress visitorId analyticsSessionId journey journeyLinkedBy checkoutErrors lastError errorCount reminderRecovery createdAt updatedAt";

export async function loadCart(query) {
  return AbandonedCart.findOne({ ...query, isDeleted: { $ne: true } })
    .sort({ updatedAt: -1 })
    .select(CART_FIELDS)
    .populate("orderId", "orderNumber")
    .lean();
}

export async function loadVisitorJourney(visitorId) {
  const sessions = await AnalyticsSession.find({ visitorId }).sort({ startedAt: -1 }).limit(20).lean();
  const sessionIds = sessions.map((s) => s.sessionId);

  const [pageViews, events] = await Promise.all([
    AnalyticsPageView.find({ sessionId: { $in: sessionIds } })
      .sort({ enteredAt: 1 })
      .limit(500)
      .select("sessionId path title pageType enteredAt engagedMs maxScrollPct referrer device source")
      .lean(),
    AnalyticsEvent.find({ sessionId: { $in: sessionIds } })
      .sort({ createdAt: 1 })
      .limit(1000)
      .select("sessionId pageViewId name path pageType label href section durationMs fieldName filled variant value currency items search_term shipping_tier payment_type createdAt")
      .lean(),
  ]);

  const sessionsOut = sessions.map((s) => {
    const views = pageViews.filter((p) => p.sessionId === s.sessionId);
    const evs = events.filter((e) => e.sessionId === s.sessionId);
    const byView = new Map(views.map((p) => [String(p._id), []]));
    const unassigned = [];
    for (const e of evs) {
      const key = e.pageViewId ? String(e.pageViewId) : null;
      if (key && byView.has(key)) byView.get(key).push(e);
      else unassigned.push(e);
    }
    return {
      session: { ...s, bounced: isBounced(s) },
      pageViews: views.map((p) => ({ ...p, activity: byView.get(String(p._id)) })),
      unassigned,
    };
  });

  const identified = sessions.find((s) => s.userId);
  return {
    visitorId,
    user: identified ? { id: identified.userId, name: identified.userName, email: identified.userEmail } : null,
    sessions: sessionsOut,
  };
}
