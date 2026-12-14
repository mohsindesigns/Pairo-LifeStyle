import { EventEmitter } from 'events';
import { recordSystemEvent } from '@/lib/systemLog';

// Singleton Event Emitter
class PairoEventEmitter extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(20);
    this.ready = false;
    
    // Automatically initialize listeners on server-side only
    if (typeof window === 'undefined') {
       this.initPromise = this._init();
    }
  }

  async _init() {
    try {
      const { initOrderListeners } = await import('./listeners/orderListeners');
      initOrderListeners();
      this.ready = true;
      console.log("=> Event System Ready");
    } catch (err) {
      console.error("Failed to init listeners:", err);
    }
  }

  // Enhanced emit with logging
  async dispatch(event, data) {
    try {
      // Wait for listeners to be ready if they are still initializing
      if (!this.ready && this.initPromise) {
          await this.initPromise;
      }

      console.log(`[Event Dispatched]: ${event}`, data.orderId || data.id || '');
      
      // Log the event for the system history: which order and what changed, never the order itself (customer details).
      await recordSystemEvent({
        event,
        referenceId: data.order?.orderNumber || data.orderId || data.id || "",
        message: `Event ${event} triggered`,
        metadata: {
          origin: data.origin,
          status: data.order?.status,
          oldStatus: data.oldStatus,
          newStatus: data.newStatus,
          fields: Array.isArray(data.fields) ? data.fields : undefined,
        },
      });

      this.emit(event, data);
    } catch (err) {
      console.error(`Error dispatching event ${event}:`, err);
    }
  }
}

// Ensure singleton in development to prevent memory leaks during HMR
let pairoEvents;

if (process.env.NODE_ENV === 'production') {
  pairoEvents = new PairoEventEmitter();
} else {
  if (!global.pairoEvents) {
    global.pairoEvents = new PairoEventEmitter();
  }
  pairoEvents = global.pairoEvents;
}

export default pairoEvents;
