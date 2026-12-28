import { Info } from "lucide-react";

// Shown on the checkout page and the Thank You page: the order total never includes
// the customs clearance fee in the buyer's country, and the buyer pays it.
export const CUSTOMS_FEE_TITLE = "Customs clearance fee is paid by the buyer";
export const CUSTOMS_FEE_TEXT =
  "Your order total does not include customs clearance fees, import duties or taxes charged in your country. These are paid by you (the buyer) to the courier or customs office when your parcel arrives.";

export default function CustomsFeeNotice({ className = "" }) {
  return (
    <div
      role="note"
      className={`flex items-start gap-2.5 border border-amber-300 bg-amber-50 rounded-[4px] p-3.5 text-black ${className}`}
    >
      <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
      <div className="space-y-1">
        <p className="text-[12px] font-bold">{CUSTOMS_FEE_TITLE}</p>
        <p className="text-[12px] leading-relaxed text-black/80">{CUSTOMS_FEE_TEXT}</p>
      </div>
    </div>
  );
}
