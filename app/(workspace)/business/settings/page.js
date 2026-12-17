import { getBusinessContext } from "../../../../lib/business/context.js";
import SettingsForm from "../../../../components/business/SettingsForm.jsx";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  const { settings, active, isOwner } = context;

  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div>
          <span className="eyebrow-chip">{active.name}</span>
          <h1>Quote settings.</h1>
          <p>These are your choices, not TileLoop defaults. Anything left empty stays empty, and quotes cannot be sent until quote validity and a WhatsApp number are set.</p>
        </div>
      </section>
      {!isOwner && <p className="business-note">Only an organisation owner can change these settings.</p>}
      <SettingsForm settings={settings} supportContact={active.support_contact || ""} readOnly={!isOwner} />
    </main>
  );
}
