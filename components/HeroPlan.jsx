import { calculatePlan, formatNumber } from "../lib/planner.js";
import { createDemoForm } from "../lib/demo-sample.js";

// The landing hero's centrepiece: the demo room, calculated by the real
// planner on the server and drawn as a floor. Each piece carries its row and
// column so CSS can set the tiles down in laying order.

function ringsToPath(geometry, mapX, mapY) {
  return (geometry || []).flatMap((polygon) => polygon.map((ring) => (
    `${ring.map(([x, y], index) => `${index ? "L" : "M"}${Math.round(mapX(x))},${Math.round(mapY(y))}`).join(" ")} Z`
  ))).join(" ");
}

function piecePath(piece, mapX, mapY) {
  if (piece.geometry?.length) return ringsToPath(piece.geometry, mapX, mapY);
  return `M${mapX(piece.x)},${mapY(piece.y)} h${piece.w} v${piece.h} h${-piece.w} Z`;
}

export function getSamplePlan() {
  const plan = calculatePlan(createDemoForm());
  return plan.error ? null : plan;
}

export default function HeroPlan({ plan = getSamplePlan() }) {
  if (!plan) return null;
  const bounds = plan.bounds || { minX: 0, minY: 0 };
  const width = bounds.widthMm ?? plan.roomWidth;
  const length = bounds.lengthMm ?? plan.roomLength;
  const pad = 520;
  const mapX = (x) => x - bounds.minX;
  const mapY = (y) => y - bounds.minY;
  const footprint = plan.footprint?.length ? ringsToPath(plan.footprint, mapX, mapY) : `M0,0 h${width} v${length} h${-width} Z`;

  return (
    <svg className="hero-plan-svg" viewBox={`${-pad} ${-pad} ${width + pad * 2} ${length + pad * 2}`} role="img" aria-label={`Sample L-shaped tile plan: ${plan.pieces.length} numbered pieces, ${plan.cutPieces.length} of them cut, calculated live from the demo room`}>
      <defs>
        <linearGradient id="hp-sheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".46" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".55" />
          <stop offset=".54" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id="hp-floor"><path d={footprint} fillRule="evenodd" /></clipPath>
      </defs>

      <g className="hp-chalk" aria-hidden="true">
        <path className="hp-dim" d={`M0,${-300} H${width}`} pathLength="1" />
        <path className="hp-dim" d={`M${-300},0 V${length}`} pathLength="1" />
        <path className="hp-tick" d={`M0,${-380} v160 M${width},${-380} v160 M${-380},0 h160 M${-380},${length} h160`} />
        <text className="hp-dim-label" x={width / 2} y={-360}>{formatNumber(width)} mm</text>
        <text className="hp-dim-label" x={-360} y={length / 2} transform={`rotate(-90 ${-360} ${length / 2})`}>{formatNumber(length)} mm</text>
      </g>

      <path d={footprint} className="hp-floor" fillRule="evenodd" />
      <g className="hp-pieces">
        {plan.pieces.map((piece) => {
          const order = (piece.row || 1) + (piece.column || 1) * 0.55;
          return (
            <g key={piece.id || piece.number} className={`hp-piece ${piece.full ? "is-full" : "is-cut"}`} style={{ "--o": order.toFixed(2) }}>
              <path d={piecePath(piece, mapX, mapY)} fillRule="evenodd" />
              {piece.full && <text x={mapX(piece.x + (piece.displayW ?? piece.w) / 2)} y={mapY(piece.y + (piece.displayH ?? piece.h) / 2)}>{piece.number}</text>}
            </g>
          );
        })}
      </g>
      <g clipPath="url(#hp-floor)" aria-hidden="true"><rect className="hp-sheen" x={-width} y={-length} width={width * 2} height={length * 2} fill="url(#hp-sheen)" /></g>
      <path d={footprint} className="hp-outline" fill="none" fillRule="evenodd" />
    </svg>
  );
}
