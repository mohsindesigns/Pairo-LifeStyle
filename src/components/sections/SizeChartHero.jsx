"use client";

// Size chart opening: a short full-bleed photo with the page title. Props unchanged (admin section schema).
import { PageHero } from "./_shared";

export default function SizeChartHero({
  title = "Size guide",
  subtitle = "Find your fit with our size charts, made to help you choose the right size every time.",
  label = "Sizing",
  image = "https://images.unsplash.com/photo-1558769132-cb1aea458c5e?q=80&w=2000&auto=format&fit=crop",
  mobileImage = "",
  buttonText = "Shop now",
  buttonLink = "/shop",
  breadcrumb = "Size Chart",
  headingLevel = "h1",
}) {
  return (
    <PageHero
      slides={[{ title, subtitle, label, image, mobileImage, buttonText, link: buttonLink }]}
      headingLevel={headingLevel}
      height="short"
      breadcrumb={breadcrumb}
    />
  );
}
