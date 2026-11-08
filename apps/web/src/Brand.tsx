/** The approved metallic mark has not been supplied. Never substitute a fabricated mark. */
export function Brand({ hero = false }: { hero?: boolean }) {
  return (
    <span className={hero ? "brand brand-hero" : "brand"}>
      <span className="brand-name">
        MONOLITH <span>2.0</span>
      </span>
      <span className="brand-tagline">YOUR WORLD. CONNECTED.</span>
    </span>
  );
}
