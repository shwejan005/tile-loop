import { getBusinessContext } from "../../../../lib/business/context.js";
import { getActivity } from "../../../../lib/data/activity.js";

export const metadata = { title: "Activity" };

const USAGE_LABEL = { quote_sent: "Quotes sent", catalog_published: "Catalog imports published" };
const when = (value) => new Date(value).toLocaleString("en-AE", { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" });

export default async function ActivityPage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  const activity = await getActivity();
  if (!activity) return <main id="main-content" className="workspace-main"><section className="business-panel"><h2>Owners only.</h2><p className="business-note">Only an organisation owner can see activity and exports.</p></section></main>;
  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero"><div><span className="eyebrow-chip">{context.active.name}</span><h1>Activity and your data.</h1>
        <p>A record of what happened in your organisation, your last 30 days of use, and your data export.</p></div></section>
      <section className="business-panel">
        <h2>Last 30 days</h2>
        {Object.keys(activity.usage).length ? <ul className="business-checklist">{Object.entries(activity.usage).map(([event, count]) => <li key={event}><span>{USAGE_LABEL[event] || event}</span><strong>{count}</strong></li>)}</ul> : <p className="business-note">Nothing yet.</p>}
      </section>
      <section className="business-panel">
        <h2>Export your data</h2>
        <p className="business-note">Download your quotes and customers. Customer details are personal data: keep the file private. Each export is recorded in the activity log.</p>
        <p className="quote-actions"><a className="text-button" href="/business-export/quotes.csv">Quotes (CSV)</a><a className="text-button" href="/business-export/customers.csv">Customers (CSV)</a><a className="text-button" href="/business-export/all.json">Everything (JSON)</a></p>
      </section>
      <section className="business-panel">
        <h2>Activity log</h2>
        <div className="takeoff-table-wrap"><table className="takeoff-table"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
          <tbody>{activity.audit.map((entry) => <tr key={entry.id}><td>{when(entry.created_at)}</td><td>{entry.actor_kind}</td><td>{entry.action}{entry.subject_type ? <><br /><small>{entry.subject_type}</small></> : null}</td></tr>)}</tbody></table></div>
      </section>
    </main>
  );
}
