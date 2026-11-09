/** Font-independent directional mark for source and page links. */
export function LinkArrow() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ width: 14, height: 14, verticalAlign: "middle", flexShrink: 0 }}
    >
      <path d="M3 13 13 3M3 3h10v10" />
    </svg>
  );
}
