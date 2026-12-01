import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, HttpError, type Project } from "../http";
import { useSession } from "../session";

export function ProjectsPage() {
  const { token } = useSession();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void api.projects(token, controller.signal).then((items) => {
      if (!controller.signal.aborted) setProjects(items);
    }, (failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof HttpError ? failure.message : "Não foi possível carregar os projetos.");
    });
    return () => controller.abort();
  }, [token]);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">Projetos</h1>
        <div className="flex flex-wrap items-center gap-4">
          <Link className="text-sm text-mint-300 hover:underline" to="/dashboard/github">Conectar GitHub</Link>
          <Link className="rounded-lg bg-mint-300 px-4 py-2 font-semibold text-forest-900" to="/projects/new">Novo Projeto</Link>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {!error && !projects && <p role="status">Carregando projetos…</p>}
      {projects?.length === 0 && <p className="text-concrete-300">Seus projetos cadastrados aparecerão aqui.</p>}
      {projects && projects.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <li key={project.id} className="min-w-0 rounded-xl border border-forest-800 bg-forest-900 p-4">
              <Link className="break-words text-lg font-semibold hover:underline" to={`/projects/${project.id}`}>{project.nome}</Link>
              <p className="break-all text-sm text-concrete-300">{project.repositorio} · {project.branch}</p>
              <p className="mt-2 text-sm">{project.tipo} · Porta {project.portaExterna}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
