// The footer's payment logos and "SSL secure checkout" badge. Which logos: src/lib/paymentMarks.js. Drawn inline on white
// 48×30 cards, so they are sharp, load nothing and read on any background.

import { LockKeyhole } from "lucide-react";

const TEXT = { fontFamily: "Arial, Helvetica, sans-serif", textAnchor: "middle" };
const APPLE = "M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701";
const VISA = "M9.112 8.262L5.97 15.758H3.92L2.374 9.775c-.094-.368-.175-.503-.461-.658C1.447 8.864.677 8.627 0 8.479l.046-.217h3.3a.904.904 0 01.894.764l.817 4.338 2.018-5.102zm8.033 5.049c.008-1.979-2.736-2.088-2.717-2.972.006-.269.262-.555.822-.628a3.66 3.66 0 011.913.336l.34-1.59a5.207 5.207 0 00-1.814-.333c-1.917 0-3.266 1.02-3.278 2.479-.012 1.079.963 1.68 1.698 2.04.756.367 1.01.603 1.006.931-.005.504-.602.725-1.16.734-.975.015-1.54-.263-1.992-.473l-.351 1.642c.453.208 1.289.39 2.156.398 2.037 0 3.37-1.006 3.377-2.564m5.061 2.447H24l-1.565-7.496h-1.656a.883.883 0 00-.826.55l-2.909 6.946h2.036l.405-1.12h2.488zm-2.163-2.656l1.02-2.815.588 2.815zm-8.16-4.84l-1.603 7.496H8.34l1.605-7.496z";
const STRIPE = "M59.64 14.28h-8.06c.19 1.93 1.6 2.55 3.2 2.55 1.64 0 2.96-.37 4.05-.95v3.32a8.33 8.33 0 0 1-4.56 1.1c-4.01 0-6.83-2.5-6.83-7.48 0-4.19 2.39-7.52 6.3-7.52 3.92 0 5.96 3.28 5.96 7.5 0 .4-.04 1.26-.06 1.48zm-5.92-5.62c-1.03 0-2.17.73-2.17 2.58h4.25c0-1.85-1.07-2.58-2.08-2.58zM40.95 20.3c-1.44 0-2.32-.6-2.9-1.04l-.02 4.63-4.12.87V5.57h3.76l.08 1.02a4.7 4.7 0 0 1 3.23-1.29c2.9 0 5.62 2.6 5.62 7.4 0 5.23-2.7 7.6-5.65 7.6zM40 8.95c-.95 0-1.54.34-1.97.81l.02 6.12c.4.44.98.78 1.95.78 1.52 0 2.54-1.65 2.54-3.87 0-2.15-1.04-3.84-2.54-3.84zM28.24 5.57h4.13v14.44h-4.13V5.57zm0-4.7L32.37 0v3.36l-4.13.88V.88zm-4.32 9.35v9.79H19.8V5.57h3.7l.12 1.22c1-1.77 3.07-1.41 3.62-1.22v3.79c-.52-.17-2.29-.43-3.32.86zm-8.55 4.72c0 2.43 2.6 1.68 3.12 1.46v3.36c-.55.3-1.54.54-2.89.54a4.15 4.15 0 0 1-4.27-4.24l.01-13.17 4.02-.86v3.54h3.14V9.1h-3.13v5.85zm-4.91.7c0 2.97-2.31 4.66-5.73 4.66a11.2 11.2 0 0 1-4.46-.93v-3.93c1.38.75 3.1 1.31 4.46 1.31.92 0 1.53-.24 1.53-1C6.26 13.77 0 14.51 0 9.95 0 7.04 2.28 5.3 5.62 5.3c1.36 0 2.72.2 4.09.75v3.88a9.23 9.23 0 0 0-4.1-1.06c-.86 0-1.44.25-1.44.9 0 1.85 6.29.97 6.29 5.88z";

const ART = {
  visa: <path d={VISA} fill="#1434CB" transform="translate(6 -3) scale(1.5)" />,
  mastercard: (
    <>
      <circle cx="19" cy="15" r="9" fill="#EB001B" />
      <circle cx="29" cy="15" r="9" fill="#F79E1B" />
      <path d="M24 7.517a9 9 0 0 1 0 14.966 9 9 0 0 1 0-14.966z" fill="#FF5F00" />
    </>
  ),
  amex: (
    <>
      <rect width="48" height="30" rx="4" fill="#016FD0" />
      <text {...TEXT} x="24" y="19.5" fontSize="12.5" fontWeight="900" fill="#fff" textLength="38" lengthAdjust="spacingAndGlyphs">AMEX</text>
    </>
  ),
  discover: (
    <>
      <path d="M48 17v9a4 4 0 0 1-4 4H16c13-2 24-7 32-13z" fill="#F47216" />
      <text {...TEXT} x="24" y="16.5" fontSize="8.4" fontWeight="700" fill="#231F20" textLength="41" lengthAdjust="spacingAndGlyphs">DISCOVER</text>
    </>
  ),
  apple_pay: (
    <>
      <path d={APPLE} fill="#000" transform="translate(6 7.4) scale(.58)" />
      <text {...TEXT} x="31.5" y="20" fontSize="13" fontWeight="500" fill="#000">Pay</text>
    </>
  ),
  google_pay: (
    <>
      <g transform="translate(5 8.2) scale(.56)">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
      </g>
      <text {...TEXT} x="31.5" y="19.6" fontSize="13" fontWeight="500" fill="#5F6368">Pay</text>
    </>
  ),
  link: (
    <>
      <rect width="48" height="30" rx="4" fill="#00D66F" />
      <path d="M8.5 9h4.2c.7 2.9 2.7 5 5 6-2.3 1-4.3 3.1-5 6H8.500c.7-2.4 2.100-4.500 4-6-1.900-1.500-3.300-3.600-4-6z" fill="#011E0F" />
      <text {...TEXT} x="30.5" y="19.800" fontSize="13.500" fontWeight="700" fill="#011E0F">link</text>
    </>
  ),
  stripe: <path d={STRIPE} fill="#635BFF" transform="translate(5.500 7.600) scale(.62)" />,
};

export function PaymentMark({ mark, className = "h-[30px] w-12" }) {
  return (
    <svg viewBox="0 0 48 30" role="img" aria-label={mark.label} className={className}>
      <title>{mark.label}</title>
      <rect width="48" height="30" rx="4" fill="#fff" />
      {ART[mark.key]}
    </svg>
  );
}

/** The footer's row: the padlock badge and the payment logos. */
export default function PaymentMarks({ marks = [], secure = true, className = "" }) {
  if (!marks.length && !secure) return null;
  return (
    <div className={`flex flex-col items-center gap-5 md:flex-row md:justify-between ${className}`}>
      {secure && (
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-emerald-400/50 text-emerald-400">
            <LockKeyhole className="h-4 w-4" aria-hidden="true" />
          </span>
          <p className="text-[12px] leading-snug text-white/60">
            <span className="block font-bold text-white">SSL secure checkout</span>
            Your payment details are encrypted
          </p>
        </div>
      )}
      {marks.length > 0 && (
        <ul className="flex flex-wrap items-center justify-center gap-2" aria-label="Payment methods we accept">
          {marks.map((m) => <li key={m.key} className="leading-none"><PaymentMark mark={m} /></li>)}
        </ul>
      )}
    </div>
  );
}
