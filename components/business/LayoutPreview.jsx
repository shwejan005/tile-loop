/**
 * Scalable drawing of one room's layout from the saved piece list. Draws exactly the pieces the quantities came
 * from, so the picture and the numbers cannot disagree. Full tiles are plain, cuts are tinted, cuts under 100 mm
 * are marked. Pass `numbers` to label pieces (kept off for small thumbnails).
 */
export default function LayoutPreview({ room, numbers = false, label }) {
  const w = room.widthMm;
  const h = room.lengthMm;
  const pad = Math.max(w, h) * 0.02;
  const fontSize = Math.max(w, h) / 45;
  return (
    <svg viewBox={`${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`} role="img" aria-label={label || `Layout of ${room.name}: ${room.fullTiles} full tiles and ${room.cutPieces} cut pieces`} className="layout-preview" preserveAspectRatio="xMidYMid meet">
      <rect x="0" y="0" width={w} height={h} fill="#e9eef0" />
      {room.pieces.map((piece, index) => {
        const fill = piece.narrow ? "#e0a030" : piece.full ? "#ffffff" : "#bfe3e7";
        const common = { fill, stroke: "#7d8b8f", strokeWidth: Math.max(w, h) / 600 };
        const shape = piece.outline
          ? <path key={piece.id} {...common} d={piece.outline.map((ring) => `M${ring.map(([x, y]) => `${x} ${y}`).join("L")}Z`).join("")} />
          : <rect key={piece.id} {...common} x={piece.x} y={piece.y} width={piece.w} height={piece.h} />;
        return numbers ? <g key={piece.id}>{shape}<text x={piece.x + piece.w / 2} y={piece.y + piece.h / 2} fontSize={fontSize} textAnchor="middle" dominantBaseline="middle" fill="#172226">{index + 1}</text></g> : shape;
      })}
      <rect x="0" y="0" width={w} height={h} fill="none" stroke="#007c89" strokeWidth={Math.max(w, h) / 300} />
    </svg>
  );
}
