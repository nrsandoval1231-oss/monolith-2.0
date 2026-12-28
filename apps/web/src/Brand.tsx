/** Provisional vector reconstructed from the approved option 04 reference. */
export function Brand({ dark }: { dark: boolean }) {
  return (
    <span className="notebook-brand">
      <img
        src={
          dark ? "/brand/standing-book-dark.svg" : "/brand/standing-book.svg"
        }
        alt=""
        width="25"
        height="34"
      />
      <span>MONOLITH</span>
    </span>
  );
}
