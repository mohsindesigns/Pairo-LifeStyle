# Pairo storefront revamp: design system

Branch `revamp/storefront`. The goal is a premium leather house: calm, editorial, confident. Leather jackets lead;
film, TV and game pieces are one curated line. The admin is not part of the revamp and keeps its `wp-*` styles.

## Principles

1. **Restraint.** One message per screen. One price, at most one crossed-out price, one small tag. No red.
2. **Photography first.** Large images, 4:5 for products, full-bleed for campaigns. Square corners.
3. **Editorial type.** Instrument Serif for display lines, Inter for everything else. Product names in normal case.
4. **Quiet motion.** Under 700 ms, ease `--ease-lux`. Content is never hidden waiting for a scroll animation.
5. **Phone-first.** 2-column grids, 44 px tap targets, nothing floating over content.

## Tokens (`src/app/globals.css` `@theme`)

| Token | Value | Use |
| --- | --- | --- |
| `ink` | `#16120f` | Text, primary buttons, dark sections |
| `ink-soft` | `#2b241f` | Body text |
| `paper` | `#faf7f2` | Page background |
| `bone` | `#f1ebe2` | Alternate sections, photo backgrounds |
| `sand` | `#e4dacb` | Underlines, quiet fills |
| `line` | `#e2d9cc` | Hairlines and borders |
| `stone` | `#73675c` | Secondary text |
| `saddle` | `#6b4430` | Leather accent, button hover |
| `brass` | `#8e6235` | The one accent: savings, small highlights, focus ring |

Tailwind classes follow: `bg-paper`, `text-ink`, `border-line`, `text-stone`, `bg-bone`, `text-brass`.
Fonts: `font-[family-name:var(--font-display)]` (Instrument Serif), `font-[family-name:var(--font-ui)]` (Inter).

## Classes

| Class | What |
| --- | --- |
| `pl-container` | Max 1440 px, 20 px sides on phones, 40 px from 768 px |
| `pl-section` | Vertical section spacing: 72 px phones, 120 px desktop |
| `pl-eyebrow` | 11 px uppercase label, tracked, stone |
| `pl-display-xl/l/m/s` | Serif display sizes (hero, page title, section title, card title) |
| `pl-body`, `pl-prose` | Body text; long-form text in a 68-character column |
| `pl-btn` + `pl-btn-primary/secondary/light/ghost-light`, `pl-btn-block` | Square buttons, 48 px, uppercase 12 px |
| `pl-link` | Uppercase underlined text link |
| `pl-input` | Square 48 px field with a hairline border |
| `pl-img-zoom` | Slow 3% zoom on `.group:hover` |

## Components

- `src/components/storefront/ui.js`: `SectionHeader`, `ButtonLink`, `Tag`, `RatingLine` (hidden under 3 reviews).
- `src/components/storefront/Price.js`: `Price` (`size="sm" | "lg"`) and `usePriceSummary`. Same numbers as checkout
  (`src/lib/displayPricing.js`); shows the price, one crossed-out price and the total saving.
- `src/components/home/ProductCard.js`: the product card everywhere (4:5 photo, hover photo, quick add, Tag, Price).

## Rules for every page

- Section title: `SectionHeader` (eyebrow + serif title + optional link). No pill-shaped labels.
- Sale: a `Tag` "Sale" on the photo and `Price`. No sale colours, no "ON SALE" pills, no percent badges in red.
- Reviews: show ratings only with 3 or more reviews.
- Icons: `lucide-react`, stroke 1.5, 18–20 px.
- No rounded cards, no drop shadows, no gradients except a dark scrim on photos for legibility.
- App rules from CLAUDE.md still apply (confirmDialog, toast, ThemedSelect in admin, no `window.alert`).
- Data, prices, cart, checkout and tracking logic stay as they are: the revamp changes presentation.
