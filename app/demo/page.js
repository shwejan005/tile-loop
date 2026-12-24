import AppHeader from "../../components/AppHeader.jsx";
import RoomPlanEditor from "../../components/RoomPlanEditor.jsx";
import { createDemoForm } from "../../lib/demo-sample.js";

export const metadata = { title: "Interactive demo" };

export default function DemoPage() {
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <AppHeader />
      <p className="demo-note" role="note"><strong>Sample data.</strong> An L-shaped room with a column, a floor opening and a half-offset pattern. The measurements and the 8 tiles per carton are illustrative, and nothing you change here is saved.</p>
      <RoomPlanEditor projectId="" initialForm={createDemoForm()} catalogItems={[]} demoMode />
    </div>
  );
}
