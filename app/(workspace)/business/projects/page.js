import { notFound } from "next/navigation";
import Link from "next/link";
import { getBusinessContext } from "../../../../lib/business/context.js";
import { getBusinessProjects } from "../../../../lib/data/business-projects.js";

export const metadata = { title: "Projects" };

const when = (value) => new Date(value).toLocaleDateString("en-AE", { timeZone: "Asia/Dubai", dateStyle: "medium" });

export default async function ProjectsPage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  if (!context.canSell) notFound();
  const projects = await getBusinessProjects();
  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div><span className="eyebrow-chip">{context.active.name}</span><h1>Projects.</h1>
          <p>A project keeps its rooms, tiles and layout choices. Open one to compare layouts and send a quote or a revised quote. Sent quotes never change when a project is edited.</p></div>
        <div className="workspace-count"><strong>{projects.length}</strong><span>Projects</span></div>
      </section>
      <p><Link className="primary-action inline-action" href="/business/projects/new">New project</Link></p>
      {projects.length ? (
        <div className="takeoff-table-wrap"><table className="takeoff-table">
          <thead><tr><th>Project</th><th>Customer</th><th>Rooms</th><th>Quotes</th><th>Updated</th></tr></thead>
          <tbody>{projects.map((project) => (
            <tr key={project.id}>
              <td><Link href={`/business/projects/${project.id}`}>{project.name}</Link>{project.location && <><br /><small>{project.location}</small></>}</td>
              <td>{project.customer?.name || "Not sent yet"}</td>
              <td>{project.rooms.length}</td>
              <td>{project.quotes.map((quote) => <Link key={quote.id} href={`/business/quotes/${quote.id}`}>{quote.quote_number} </Link>)}</td>
              <td>{when(project.updated_at)}</td>
            </tr>))}</tbody>
        </table></div>
      ) : <p className="business-note">No projects yet. Start one to keep its rooms and layouts.</p>}
    </main>
  );
}
