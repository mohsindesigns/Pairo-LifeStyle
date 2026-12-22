"use client";

import { useState, useEffect } from "react";
import { 
  ShoppingBag, 
  ChevronRight, 
  Package, 
  Truck, 
  CheckCircle2, 
  Clock, 
  ArrowLeft 
} from "lucide-react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";

export default function ProfileOrdersPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchOrders = async () => {
      try {
        const res = await fetch("/api/profile/orders");
        const data = await res.json();
        if (data.success) setOrders(data.orders);
      } catch (error) {
        console.error(error);
      } finally {
        setLoading(false);
      }
    };
    fetchOrders();
  }, []);

  const getStatusColor = (status) => {
    if (status === 'Delivered' || status === 'Completed') {
      return 'bg-ink text-paper';
    }
    if (status === 'Cancelled' || status === 'Refunded') {
      return 'bg-bone text-ink border border-line line-through';
    }
    return 'bg-bone text-ink border border-line';
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'Delivered': return <CheckCircle2 className="w-3.5 h-3.5 text-ink" />;
      case 'Shipped': return <Truck className="w-3.5 h-3.5 text-ink" />;
      case 'Cancelled': return <Clock className="w-3.5 h-3.5 text-ink" />;
      default: return <Package className="w-3.5 h-3.5 text-ink" />;
    }
  };

  return (
    <div className="min-h-screen bg-paper text-ink pb-20 md:pb-28 selection:bg-ink selection:text-paper">
      <div className="pl-container pt-10 md:pt-14 pb-12">
        <div className="w-full mx-auto space-y-12">
          
          <div className="flex flex-col sm:flex-row gap-4 sm:items-center justify-between border-b border-line pb-4">
            <div className="space-y-1">
              <h1 className="pl-display-l text-ink">My orders</h1>
              <p className="text-[10px] font-medium text-ink-soft uppercase tracking-[0.14em]">Track your acquisitions and history</p>
            </div>
            <Link 
              href="/profile" 
              className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink hover:opacity-75 transition-opacity flex items-center gap-1.5 border border-line px-4 py-2 bg-paper w-fit"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </Link>
          </div>

          <div className="space-y-8">
            {loading ? (
               Array(3).fill(0).map((_, i) => (
                 <div key={i} className="h-32 bg-bone border border-line animate-pulse" />
               ))
            ) : orders.length === 0 ? (
               <div className="text-center py-20 bg-bone border border-line space-y-6">
                  <ShoppingBag className="w-12 h-12 text-sand mx-auto" />
                  <div className="space-y-2">
                     <p className="text-xs font-medium uppercase tracking-[0.14em]">No orders yet</p>
                     <p className="text-[11px] text-ink-soft font-medium uppercase tracking-wider">You haven&apos;t made any acquisitions yet.</p>
                  </div>
                  <Link href="/shop" className="inline-block bg-ink text-paper px-8 py-3.5 text-[10px] font-medium uppercase tracking-[0.14em] hover:bg-ink-soft transition-all">
                     Start Shopping
                  </Link>
               </div>
            ) : (
               orders.map((order, i) => (
                 <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    key={order._id}
                    className="bg-paper border border-line p-6 hover:border-line transition-all space-y-6"
                 >
                    {/* Card Header: Order Metadata */}
                    <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-line">
                       <div className="flex items-center gap-4">
                          <div>
                             <p className="text-[11px] font-medium text-ink uppercase tracking-[0.14em]">Order Number</p>
                             <p className="text-xs font-medium text-ink tabular-nums mt-0.5">{order.orderNumber}</p>
                          </div>
                          <div className="h-6 w-[1px] bg-line" />
                          <div>
                             <p className="text-[11px] font-medium text-ink uppercase tracking-[0.14em]">Acquired On</p>
                             <p className="text-xs font-medium text-ink tabular-nums mt-0.5">{new Date(order.createdAt).toLocaleDateString()}</p>
                          </div>
                       </div>
                       <div className="flex items-center gap-2">
                           <span className={`px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] ${getStatusColor(order.status)}`}>
                              {order.status}
                           </span>
                       </div>
                    </div>

                    {/* Card Body: Items List */}
                    <div className="divide-y divide-line">
                       {order.items.map((item, idx) => (
                         <div key={idx} className="flex gap-4 py-3 first:pt-0 last:pb-0 items-center">
                            <div className="w-10 h-14 bg-bone border border-line overflow-hidden shrink-0">
                               <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                            </div>
                            <div className="flex-1 min-w-0">
                               <h4 className="text-xs font-medium uppercase tracking-wider text-ink truncate">{item.name}</h4>
                               <p className="text-[11px] font-medium text-ink uppercase mt-0.5">Qty {item.quantity}</p>
                            </div>
                            <div className="text-right shrink-0">
                               <p className="text-xs font-medium text-ink tabular-nums">${item.priceAtPurchase.toLocaleString()}</p>
                            </div>
                         </div>
                       ))}
                    </div>

                    {/* Card Footer: Total & Navigation */}
                    <div className="flex justify-between items-center pt-4 border-t border-line">
                       <div>
                          <p className="text-[11px] font-medium text-ink uppercase tracking-[0.14em]">Total Amount</p>
                          <p className="text-[15px] font-medium text-ink tabular-nums mt-0.5">${order.financials.total.toLocaleString()}</p>
                       </div>
                       <div className="flex items-center gap-3">
                          <Link 
                            href={`/profile/orders/${order._id}`}
                            className="bg-ink text-paper px-5 py-2.5 text-[11px] font-medium uppercase tracking-[0.14em] hover:bg-ink-soft transition-all"
                          >
                             View Details
                          </Link>
                       </div>
                    </div>
                 </motion.div>
               ))
            )}
          </div>
 
        </div>
      </div>
    </div>
  );
}
