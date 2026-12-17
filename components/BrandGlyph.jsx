// The TileLoop mark: four tiles on a grout grid, one of them cut on the
// diagonal. The cut piece carries the accent colour.
export default function BrandGlyph({ className = "brand-glyph" }) {
  return (
    <svg className={className} viewBox="0 0 22 22" aria-hidden="true" focusable="false">
      <rect className="g-tile" x="1" y="1" width="9" height="9" rx="1.6" />
      <rect className="g-tile" x="12" y="1" width="9" height="9" rx="1.6" opacity=".55" />
      <rect className="g-tile" x="1" y="12" width="9" height="9" rx="1.6" opacity=".3" />
      <path className="g-cut" d="M13.6 12h5.8a1.6 1.6 0 0 1 1.6 1.6v5.8a1.6 1.6 0 0 1-2.73 1.13l-5.8-5.8A1.6 1.6 0 0 1 13.6 12Z" />
    </svg>
  );
}
