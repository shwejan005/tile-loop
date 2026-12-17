"use client";

import { useEffect, useState } from "react";
import RoomPlanEditor from "./RoomPlanEditor.jsx";
import { DEFAULT_FORM, formatNumber } from "../lib/planner.js";
import { deleteLocalPlan, listLocalPlans, loadLocalPlan, newLocalPlanId, saveLocalPlan } from "../lib/local-store.js";

// The offline planner: a list of plans kept on this device, and the editor
// for one of them. The open plan is in the URL hash so the page itself is one
// cacheable URL for the service worker.

const planIdFromHash = () => (typeof window === "undefined" ? null : new URLSearchParams(window.location.hash.slice(1)).get("plan"));

export default function FieldPlanner() {
  const [plans, setPlans] = useState(null);
  const [openPlan, setOpenPlan] = useState(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const sync = () => {
      const id = planIdFromHash();
      setOpenPlan(id ? loadLocalPlan(id) : null);
      setPlans(listLocalPlans());
      if (id && !loadLocalPlan(id)) setMessage("That plan isn't on this device. Plans saved here don't move between phones or browsers.");
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function createPlan() {
    const id = newLocalPlanId();
    const result = saveLocalPlan({ id, form: { ...DEFAULT_FORM, planId: `SITE-${String((plans?.length ?? 0) + 1).padStart(2, "0")}` }, installerNote: "" });
    if (result.error) return setMessage(result.error);
    window.location.hash = `plan=${id}`;
  }

  function removePlan(plan) {
    if (!window.confirm(`Delete ${plan.form.planId} from this device? This can't be undone.`)) return;
    deleteLocalPlan(plan.id);
    setPlans(listLocalPlans());
  }

  if (openPlan) return <RoomPlanEditor key={openPlan.id} projectId="" localPlan={openPlan} initialForm={openPlan.form} catalogItems={[]} />;

  return (
    <main id="main-content" className="field-planner">
      <div className="planner-breadcrumb"><a href="/">Back to home</a><span>Field planner, works offline</span></div>
      <section className="field-intro">
        <span className="field-kicker">Works on site without signal</span>
        <h1>Device plans</h1>
        <p>Plans here are stored only in this browser on this device. They save as you type and work without a connection once this page has loaded. To keep a copy, download the PDF installation plan. Signed-in projects stay the place for plans you want backed up and shared.</p>
        <p className="microcopy">To open this without a browser bar, use your browser's Install or Add to Home Screen option.</p>
        <button type="button" className="save-plan-button" onClick={createPlan}>New device plan</button>
        {message && <p className="field-error" role="status">{message}</p>}
      </section>
      <section aria-label="Plans on this device" className="device-plan-list">
        {plans === null && <p className="microcopy">Loading plans on this device…</p>}
        {plans?.length === 0 && <p className="microcopy">No plans on this device yet. Choose New device plan to start: you will measure the room, pick the tile, set the layout, then check the order.</p>}
        {plans?.map((plan) => (
          <article key={plan.id} className="device-plan-row">
            <a href={`#plan=${plan.id}`}>
              <strong>{plan.form.planId}</strong>
              <span>{plan.form.roomGeometry ? "Custom outline" : `${formatNumber(plan.form.roomWidth)} × ${formatNumber(plan.form.roomLength)} mm room`} · {formatNumber(plan.form.tileWidth)} × {formatNumber(plan.form.tileLength)} mm tile</span>
              <small>Last changed {new Date(plan.updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small>
            </a>
            <button type="button" className="text-button" onClick={() => removePlan(plan)}>Delete</button>
          </article>
        ))}
      </section>
    </main>
  );
}
