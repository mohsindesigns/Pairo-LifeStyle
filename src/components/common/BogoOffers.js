"use client";

// Buy X Get Y notices on the cart page and in the cart drawer, from the cart's latest price check (CartContext's
// bogoOffers, built by src/lib/bogoOffers.js): the next step ("Add 1 more jacket to get the cheapest one free") and,
// once a gift product is earned, the "Add your free gift" prompt with its size picker. Prices stay the server's: the
// gift is added at its real price and the promotion engine takes it off, so the cart and checkout show the same total.
import { useState } from "react";
import { Gift, Tag } from "lucide-react";
import { useCart } from "@/context/CartContext";
import { useMoney } from "@/lib/useStoreCurrency";
import { giftChoiceStatus, giftVariant } from "@/lib/bogoGift";

export default function BogoOffers({ compact = false, className = "" }) {
  const { bogoOffers = [] } = useCart();
  const shown = bogoOffers.filter((o) => o.nudge || (o.giftsMissing > 0 && o.gifts?.length));
  if (!shown.length) return null;
  return (
    <div className={`space-y-2 ${className}`}>
      {shown.map((offer) => (
        <OfferBox key={offer.promotionId} offer={offer} compact={compact} />
      ))}
    </div>
  );
}

function OfferBox({ offer, compact }) {
  const earned = offer.giftsMissing > 0 && offer.gifts?.length > 0;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-[var(--radius,12px)] border border-primary/20 bg-primary/[0.05] text-foreground ${compact ? "px-3 py-2.5" : "px-4 py-3"}`}
    >
      <p className={`flex items-center gap-1.5 font-bold uppercase tracking-[0.1em] text-primary ${compact ? "text-[10px]" : "text-[11px]"}`}>
        {earned ? <Gift className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : <Tag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
        <span>{earned ? `${offer.title}: your free gift is ready` : offer.title}</span>
      </p>
      {!earned && offer.nudge && (
        <p className={`text-foreground/80 leading-snug ${compact ? "text-[11px] mt-1" : "text-[13px] mt-1"}`}>{offer.nudge}.</p>
      )}
      {earned && offer.gifts.map((gift) => (
        <GiftPicker key={`${gift._id}-${offer.giftsMissing}`} offer={offer} gift={gift} compact={compact} />
      ))}
    </div>
  );
}

function GiftPicker({ offer, gift, compact }) {
  const { addGift } = useCart();
  const money = useMoney();
  const [options, setOptions] = useState({});
  const [added, setAdded] = useState(false);
  const attrs = gift.productType === "variable" ? (gift.attributes || []).filter((a) => (a.values || []).length > 0) : [];
  const status = giftChoiceStatus(gift, options);
  const variant = giftVariant(gift, options);
  const price = variant?.price ?? gift.price;
  const image = variant?.image || gift.image;

  const onAdd = () => {
    if (!status.ok || added) return;
    setAdded(true);
    addGift(offer, gift, options);
  };

  return (
    <div className={`flex gap-3 ${compact ? "mt-2" : "mt-3"}`}>
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" className={`${compact ? "w-12 h-14" : "w-14 h-[72px]"} object-cover rounded-md border border-black/5 shrink-0 bg-white`} />
      )}
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className={`font-bold text-black truncate ${compact ? "text-[11px]" : "text-[13px]"}`}>{gift.name}</p>
          <p className={`${compact ? "text-[11px]" : "text-[12px]"} font-bold`}>
            <span className="line-through text-black/40 font-mono mr-1.5"><span className="sr-only">Regular price </span>{money.price(price)}</span>
            <span className="text-primary uppercase tracking-wider">{offer.off === "free" ? "Free" : offer.off}</span>
          </p>
        </div>
        {attrs.map((attr) => (
          <div key={attr.name}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-black/60 mb-1">Choose {attr.name}</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`${gift.name}: ${attr.name}`}>
              {attr.values.map((v) => {
                const selected = options[attr.name] === v.label;
                return (
                  <button
                    key={v.label}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setOptions((o) => ({ ...o, [attr.name]: v.label }))}
                    className={`min-w-9 h-8 px-2.5 rounded-md border text-[11px] font-bold uppercase transition-colors cursor-pointer ${selected ? "bg-black text-white border-black" : "bg-white text-black border-black/15 hover:border-black/50"}`}
                  >
                    {v.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {status.soldOut && <p className="text-[11px] font-semibold text-red-600">That option is sold out. Please choose another.</p>}
        <button
          type="button"
          onClick={onAdd}
          disabled={!status.ok || added}
          className="h-9 px-4 rounded-md bg-black text-white text-[10px] font-bold uppercase tracking-[0.15em] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed hover:bg-black/85 transition-colors"
        >
          {added ? "Adding…" : status.missing.length ? `Choose ${status.missing.join(" and ").toLowerCase()} to add` : "Add your free gift"}
        </button>
      </div>
    </div>
  );
}
