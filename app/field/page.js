import AppHeader from "../../components/AppHeader.jsx";
import FieldPlanner from "../../components/FieldPlanner.jsx";

export const metadata = {
  title: "Field planner (works offline)",
  description: "Plan tile layouts on site without a connection. Plans stay on this device.",
};

export default function FieldPage() {
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <AppHeader />
      <FieldPlanner />
    </div>
  );
}
