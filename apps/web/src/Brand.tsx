/** Original owner-supplied SVG artwork, retained byte-for-byte in public/brand. */
export function Brand({ hero = false }: { hero?: boolean }) {
  return hero ? (
    <span className="brand brand-hero">
      <img
        className="brand-mark"
        src="/brand/monolith-mark.svg"
        alt="Monolith metallic M"
        width="144"
        height="132"
        decoding="async"
      />
      <span className="brand-hero-name">MONOLITH 2.0</span>
    </span>
  ) : (
    <span className="brand">
      <img
        className="brand-lockup"
        src="/brand/monolith-2.0-logo-horizontal.svg"
        alt="Monolith 2.0 — YOUR WORLD. CONNECTED."
        width="854"
        height="180"
        decoding="async"
      />
    </span>
  );
}
