"use client";

// Sections used to fade in from opacity 0 when they scrolled into view, which left blank areas while scrolling and
// hid content from shoppers on slow devices. The revamp keeps content visible on first paint: Reveal now only gives a
// small upward settle (transform only, never opacity), and none for people who prefer reduced motion.
import { motion, useReducedMotion } from "framer-motion";

export default function Reveal({ children, delay = 0, y = 12, direction = "up" }) {
  const reduce = useReducedMotion();
  const offset = reduce ? 0 : direction === "down" ? -y : direction === "up" ? y : 0;
  const offsetX = reduce ? 0 : direction === "left" ? y : direction === "right" ? -y : 0;
  return (
    <motion.div
      initial={{ y: offset, x: offsetX }}
      whileInView={{ y: 0, x: 0 }}
      viewport={{ once: true, amount: 0.05 }}
      transition={{ duration: reduce ? 0 : 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
