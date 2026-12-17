import HeroPlan from "./HeroPlan.jsx";

// The dark panel beside sign-in and account forms: the sample plan, set
// down tile by tile, with one line on what the workspace keeps.
export default function AuthAside({ line = "Room plans, cut lists and calculation history, kept together for each job." }) {
  return (
    <aside className="auth-aside" aria-hidden="true">
      <div className="auth-aside-floor"><div className="auth-aside-tilt"><HeroPlan /></div></div>
      <p>{line}</p>
    </aside>
  );
}
