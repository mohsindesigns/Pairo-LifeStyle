// "Product flies into the bag" add-to-cart animation (browser only, no library).
//
// flyToCart({ button, photoEl, imageUrl, cutoutUrl, clickPoint }) → Promise that resolves when the flight has
// landed (or straight away when it is skipped). The cart must already have been updated by the caller.
//   button     the add button (gets the "+1" pop and burst)
//   photoEl    the product <img> on screen; if it is off screen / missing the flight starts from the click point
//   imageUrl   the photo to fly (defaults to photoEl's current src)
//   cutoutUrl  optional transparent PNG/WebP of the bare product, framed like the main photo. Only pass it when
//              photoEl is showing the main photo; it then flies without a box so the product lifts off the photo.
//   clickPoint { x, y } of the click, used for the fallback start
// The header cart icon is the element marked data-cart-icon; it gets the "cart-catch" bounce (globals.css).

const DURATION = 900;
const EASING = "cubic-bezier(.5,0,.18,1)";
const LANDED_SIZE = 34; // px width of the photo when it reaches the cart icon
const FALLBACK_SIZE = 76;
const flying = new WeakSet();
const preloaded = new Set();

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** True while this button's flight is in the air: callers ignore a second click until it lands. */
export function isFlying(button) {
  return !!button && flying.has(button);
}

/** Warm the browser cache (call on hover / touch of the add button) so the cut-out is ready at click time. */
export function preloadFlyImage(url) {
  if (!url || typeof window === "undefined" || preloaded.has(url)) return;
  preloaded.add(url);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
}

function cartIconCenter() {
  const icons = [...document.querySelectorAll("[data-cart-icon]")];
  const icon = icons.find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  if (!icon) return null;
  const r = icon.getBoundingClientRect();
  // Header scrolled away: aim for the top-right corner, where it comes back.
  if (r.bottom <= 0) return { icon, x: window.innerWidth - 32, y: 24 };
  return { icon, x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function isOnScreen(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.height < 8) return false;
  if (r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && Number(cs.opacity) > 0.05;
}

function popButton(button) {
  if (!button?.isConnected || !button.animate) return;
  const r = button.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  button.animate(
    [{ transform: "scale(1)" }, { transform: "scale(0.95)", offset: 0.3 }, { transform: "scale(1.03)", offset: 0.65 }, { transform: "scale(1)" }],
    { duration: 360, easing: "ease-out" }
  );

  const plus = document.createElement("span");
  plus.textContent = "+1";
  plus.setAttribute("aria-hidden", "true");
  Object.assign(plus.style, {
    position: "fixed", left: `${cx}px`, top: `${r.top}px`, zIndex: 2147483646, pointerEvents: "none",
    font: "800 15px/1 system-ui, sans-serif", color: "var(--primary, #111)", transform: "translate(-50%, 0)",
    textShadow: "0 1px 2px rgba(255,255,255,.9)",
  });
  document.body.appendChild(plus);
  plus.animate(
    [
      { transform: "translate(-50%, 0) scale(.6)", opacity: 0 },
      { transform: "translate(-50%, -18px) scale(1.15)", opacity: 1, offset: 0.35 },
      { transform: "translate(-50%, -34px) scale(1)", opacity: 0 },
    ],
    { duration: 700, easing: "ease-out" }
  ).onfinish = () => plus.remove();

  // Burst: a soft ring and six sparks from the button centre.
  const parts = [];
  const ring = document.createElement("span");
  Object.assign(ring.style, {
    position: "fixed", left: `${cx}px`, top: `${cy}px`, width: "44px", height: "44px", marginLeft: "-22px", marginTop: "-22px",
    borderRadius: "999px", border: "2px solid var(--primary, #111)", zIndex: 2147483645, pointerEvents: "none",
  });
  parts.push([ring, [{ transform: "scale(.4)", opacity: 0.55 }, { transform: "scale(1.9)", opacity: 0 }]]);
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 * i) / 6 - Math.PI / 2;
    const s = document.createElement("span");
    Object.assign(s.style, {
      position: "fixed", left: `${cx}px`, top: `${cy}px`, width: "6px", height: "6px", marginLeft: "-3px", marginTop: "-3px",
      borderRadius: "999px", background: "var(--primary, #111)", zIndex: 2147483645, pointerEvents: "none",
    });
    parts.push([s, [
      { transform: "translate(0,0) scale(1)", opacity: 0.9 },
      { transform: `translate(${Math.cos(a) * 34}px, ${Math.sin(a) * 26}px) scale(.3)`, opacity: 0 },
    ]]);
  }
  for (const [el, frames] of parts) {
    document.body.appendChild(el);
    el.animate(frames, { duration: 520, easing: "cubic-bezier(.2,.7,.3,1)" }).onfinish = () => el.remove();
  }
}

function catchBounce(icon) {
  if (!icon) return;
  icon.classList.remove("cart-catch");
  void icon.offsetWidth; // restart the animation if it is still running
  icon.classList.add("cart-catch");
  setTimeout(() => icon.classList.remove("cart-catch"), 750);
}

export function flyToCart({ button, photoEl, imageUrl, cutoutUrl, clickPoint } = {}) {
  if (typeof window === "undefined" || reducedMotion()) return Promise.resolve();
  if (button && flying.has(button)) return Promise.resolve();

  popButton(button);

  const target = cartIconCenter();
  const src = imageUrl || photoEl?.currentSrc || photoEl?.src;
  if (!target || !src || !document.body.animate) {
    catchBounce(target?.icon);
    return Promise.resolve();
  }

  // Start box: the photo itself, or a 76px thumbnail at the click point when the photo is not on screen.
  let left, top, width, height, objectFit = "cover", objectPosition = "50% 50%";
  const fromPhoto = isOnScreen(photoEl);
  if (fromPhoto) {
    const r = photoEl.getBoundingClientRect();
    ({ left, top, width, height } = r);
    const cs = getComputedStyle(photoEl);
    objectFit = cs.objectFit || "cover";
    objectPosition = cs.objectPosition || "50% 50%";
  } else {
    const br = button?.getBoundingClientRect();
    const x = clickPoint?.x ?? (br ? br.left + br.width / 2 : window.innerWidth / 2);
    const y = clickPoint?.y ?? (br ? br.top + br.height / 2 : window.innerHeight / 2);
    width = height = FALLBACK_SIZE;
    left = x - FALLBACK_SIZE / 2;
    top = y - FALLBACK_SIZE / 2;
  }
  const useCutout = fromPhoto && !!cutoutUrl;

  const flyer = document.createElement("div");
  flyer.setAttribute("aria-hidden", "true");
  Object.assign(flyer.style, {
    position: "fixed", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`,
    zIndex: 2147483647, pointerEvents: "none", willChange: "transform, opacity", transformOrigin: "50% 50%",
    filter: useCutout ? "drop-shadow(0 18px 22px rgba(0,0,0,.28))" : "drop-shadow(0 14px 20px rgba(0,0,0,.25))",
    borderRadius: useCutout ? "0" : fromPhoto ? "18px" : "14px",
    overflow: useCutout ? "visible" : "hidden",
  });
  const img = document.createElement("img");
  img.src = useCutout ? cutoutUrl : src;
  img.alt = "";
  img.decoding = "sync";
  Object.assign(img.style, { width: "100%", height: "100%", objectFit, objectPosition, display: "block", borderRadius: "inherit" });
  flyer.appendChild(img);
  document.body.appendChild(flyer);

  const dx = target.x - (left + width / 2);
  const dy = target.y - (top + height / 2);
  const arc = Math.min(180, Math.max(70, Math.hypot(dx, dy) * 0.25));
  const endScale = Math.min(1, LANDED_SIZE / width);
  // ~0.2 halfway for a full-size photo; a small fallback thumbnail just keeps shrinking towards its landing size.
  const midScale = Math.max(0.2, endScale * 1.15);

  if (button) flying.add(button);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      flyer.remove();
      if (button) flying.delete(button);
      catchBounce(target.icon);
      resolve();
    };
    const anim = flyer.animate(
      [
        { transform: "translate(0px, 0px) scale(1) rotate(0deg)", opacity: 1 },
        { transform: "translate(0px, -14px) scale(1.04) rotate(0deg)", opacity: 1, offset: 0.14 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - arc}px) scale(${midScale}) rotate(5deg)`, opacity: 1, offset: 0.56 },
        { transform: `translate(${dx}px, ${dy}px) scale(${endScale}) rotate(10deg)`, opacity: 0.85 },
      ],
      { duration: DURATION, easing: EASING, fill: "forwards" }
    );
    anim.onfinish = finish;
    anim.oncancel = finish;
    setTimeout(finish, DURATION + 400); // never leave a flyer behind (tab hidden, animation dropped)
  });
}
