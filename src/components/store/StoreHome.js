"use client";

import { useSiteData } from "@/context/SiteContext";
import StoreHeader from "./StoreHeader";
import StoreFooter from "./StoreFooter";
import { Hero, Usps, Categories, ProductTabs, PromoTiles, SaleBand, MadeToMeasure, Reviews, Journal } from "./Sections";
import "./store.css";

export default function StoreHome({ menu, slides, usps, categories, newIn, bestSellers, tiles, reviews, stats, posts, craftImage }) {
  const cd = useSiteData()?._saleCountdown;
  const off = cd?.off ? String(cd.off).replace(/^-/, "") : null;
  const saleActive = !!(cd && off); // the countdown hides itself once endDate passes
  const sale = saleActive ? { name: cd.headline || cd.saleName || "Sale", off, code: cd.code || null, endDate: cd.endDate, href: cd.ctaLink || "/shop" } : null;

  const messages = [
    sale && { text: `${sale.name}: ${sale.off} off everything${sale.code ? ` with code ${sale.code}` : ""}`, href: sale.href },
    ...usps.map((u) => ({ text: u.text })),
  ].filter(Boolean);

  // The first hero slide announces the sale while one is running.
  const heroSlides = sale
    ? [{ ...slides[0], kicker: sale.name, title: `${sale.off} off\n*everything*`, label: sale.name, text: sale.code ? `Use code ${sale.code} at checkout. Handmade leather jackets, coats and shearling.` : "No code needed. Handmade leather jackets, coats and shearling, applied at checkout." }, ...slides.slice(1)]
    : slides.slice(1);

  return (
    <div className="st">
      <StoreHeader menu={menu} messages={messages} overHero />
      <Hero slides={heroSlides} />
      <Usps items={usps} />
      <Categories items={categories} />
      <ProductTabs title="New arrivals" kicker="Just landed" tabs={newIn} />
      <PromoTiles tiles={tiles} />
      <ProductTabs title="Best sellers" kicker="Most loved by customers" tabs={bestSellers} />
      <SaleBand sale={sale} />
      <MadeToMeasure image={craftImage} />
      <Reviews reviews={reviews} stats={stats} />
      <Journal posts={posts} />
      <StoreFooter />
    </div>
  );
}
