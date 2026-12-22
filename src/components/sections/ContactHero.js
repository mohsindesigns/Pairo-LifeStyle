"use client";

// Contact page opening: a shorter full-bleed image with the page title. In-page links ("#contact-form") scroll
// smoothly. Props unchanged (admin section schema); the old marquee is dropped on this page.
import { PageHero } from "./_shared";

export default function ContactHero({
  slides,
  label = "Get in touch",
  title = "Contact Pairo",
  subtitle = "Our team is here to help with any question about our collections, your order, or a custom piece.",
  buttonText = "Write to us",
  link = "#contact-form",
  image = "/images/contact-hero.jpg",
  mobileImage = "",
  headingLevel = "h1",
}) {
  const list = slides && slides.length > 0 ? slides : [{ title, subtitle, label, image, mobileImage, buttonText, link }];

  const handleScrollClick = (e, slideLink) => {
    const targetLink = slideLink || link;
    if (targetLink && targetLink.startsWith("#")) {
      e.preventDefault();
      document.getElementById(targetLink.substring(1))?.scrollIntoView({ behavior: "smooth" });
    }
  };

  return <PageHero slides={list} headingLevel={headingLevel} height="short" onLinkClick={handleScrollClick} />;
}
