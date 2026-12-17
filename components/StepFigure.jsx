// Line drawings for the four planning steps on the landing page. Each is a
// small technical sketch in the installer's vocabulary, drawn with strokes so
// it can trace itself in when it scrolls into view.
const FIGURES = {
  room: (
    <>
      <path className="sf-line" d="M24 28h132v58h-52v66H24Z" pathLength="1" />
      <rect className="sf-fill" x="58" y="58" width="16" height="16" rx="2" />
      <path className="sf-dim" d="M24 14h132M14 28v124" pathLength="1" />
      <path className="sf-tick" d="M24 9v10M156 9v10M9 28h10M9 152h10" />
      <path className="sf-door" d="M104 112a26 26 0 0 1 26-26" pathLength="1" />
    </>
  ),
  tile: (
    <>
      <rect className="sf-line" x="26" y="30" width="62" height="62" rx="3" pathLength="1" />
      <rect className="sf-line" x="94" y="30" width="62" height="62" rx="3" pathLength="1" />
      <rect className="sf-line" x="26" y="98" width="62" height="62" rx="3" pathLength="1" />
      <rect className="sf-fill" x="94" y="98" width="38" height="62" rx="3" />
      <path className="sf-dim" d="M88 18v8M94 18v8M132 166v-6M138 166v-6" />
      <path className="sf-cut" d="M135 92v74" pathLength="1" />
    </>
  ),
  layout: (
    <>
      <path className="sf-line" d="M20 36h140M20 72h140M20 108h140M20 144h140" pathLength="1" />
      <path className="sf-line sf-joints" d="M56 36v36M106 36v36M156 36v36M31 72v36M81 72v36M131 72v36M56 108v36M106 108v36M156 108v36" pathLength="1" />
      <rect className="sf-fill" x="20" y="72" width="11" height="36" />
      <path className="sf-dim" d="M90 18l10 10-10 10" />
    </>
  ),
  order: (
    <>
      <path className="sf-line" d="M34 70l56-26 56 26v72l-56 26-56-26Z" pathLength="1" />
      <path className="sf-line" d="M34 70l56 26 56-26M90 96v72" pathLength="1" />
      <path className="sf-fill-path" d="M62 57l56 26v14l-56-26Z" />
      <path className="sf-dim" d="M152 34h18M161 25v18" />
    </>
  ),
};

export default function StepFigure({ name }) {
  return <svg className={`step-figure step-figure-${name}`} viewBox="0 0 180 180" aria-hidden="true" focusable="false">{FIGURES[name]}</svg>;
}
