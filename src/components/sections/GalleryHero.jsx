"use client";

// Gallery opening: a full-bleed photo with the page title. Props unchanged (admin section schema).
import { PageHero } from "./_shared";

export default function GalleryHero({
  title = "Our collection gallery",
  subtitle = "The artistry behind every piece: a showcase of Pairo leather jackets and handmade accessories.",
  label = "Gallery",
  image = "https://images.unsplash.com/photo-1551028719-00167b16eac5?q=80&w=2000&auto=format&fit=crop",
  mobileImage = "",
  buttonText = "Shop all",
  buttonLink = "/shop",
  breadcrumb = "Gallery",
  headingLevel = "h1",
}) {
  return (
    <PageHero
      slides={[{ title, subtitle, label, image, mobileImage, buttonText, link: buttonLink }]}
      headingLevel={headingLevel}
      height="medium"
      breadcrumb={breadcrumb}
    />
  );
}
