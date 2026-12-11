import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, HttpError, type EnvVar, type Project } from "../http";
import { useSession } from "../session";
import { DeploymentPanel } from "./deployment-panel";
import { ProjectForm } from "./project-form";

const actionClass = "rounded-lg border border-forest-800 px-3 py-2 text-sm font-semibold hover:border-mint-300 disabled:opacity-50";
const inputClass = "w-full rounded-lg border border-forest-800 bg-forest-900 px-3 py-2";

function EnvVarsPanel({ token, projectId }: { token: string; projectId: string }) {
  const [items, setItems] = useState<EnvVar[] | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void api.envVars(token, projectId, controller.signal).then((variables) => {
      if (!controller.signal.aborted) setItems(variables);
    }, (failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof HttpError ? failure.message : "Não foi possível carregar as variáveis.");
    });
    return () => controller.abort();
  }, [projectId, token]);

  async function upsert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const value = String(new FormData(form).get("value") ?? "");
    setBusy(true);
    setError("");
    try {
      const item = await api.upsertEnvVar(token, projectId, { key, value });
      setItems((current) => [...(current ?? []).filter(({ id }) => id !== item.id), item].sort((a, b) => a.key.localeCompare(b.key)));
      form.reset();
      setKey("");
    } catch (failure) {
      setError(failure instanceof HttpError ? failure.message : "Não foi possível salvar a variável.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: EnvVar) {
    if (busy || !window.confirm(`Remover a variável ${item.key}?`)) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteEnvVar(token, projectId, item.id);
      setItems((current) => current?.filter(({ id }) => id !== item.id) ?? []);
    } catch (failure) {
      setError(failure instanceof HttpError ? failure.message : "Não foi possível remover a variável.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="max-w-3xl space-y-4 border-t border-forest-800 pt-6">
      <h2 className="text-xl font-semibold">Variáveis de ambiente</h2>
      {error && <p role="alert">{error}</p>}
      {!items && !error && <p role="status">Carregando variáveis…</p>}
      {items?.length === 0 && <p className="text-concrete-300">Nenhuma variável cadastrada.</p>}
      {items && items.length > 0 && (
        <ul className="divide-y divide-forest-800">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="break-all"><strong>{item.key}</strong> <span className="ml-2">{item.value}</span></span>
              <div className="flex gap-2">
                <button type="button" disabled={busy} className={actionClass} onClick={() => {
                  setKey(item.key);
                  document.getElementById("env-var-value")?.focus();
                }}>Substituir</button>
                <button type="button" disabled={busy} className={actionClass} onClick={() => void remove(item)}>Remover</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {items && (
        <form className="space-y-3" onSubmit={(event) => void upsert(event)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span>Chave</span>
              <input className={inputClass} name="key" value={key} onChange={(event) => setKey(event.target.value)} pattern="[A-Za-z_][A-Za-z0-9_]*" maxLength={128} required />
            </label>
            <label className="block space-y-1">
              <span>Novo valor</span>
              <input id="env-var-value" className={inputClass} name="value" type="password" autoComplete="new-password" maxLength={2048} />
            </label>
          </div>
          <p className="text-sm text-concrete-300">Use uma única linha de até 2.048 bytes. PORT e SERVER_PORT são definidas pelo Terabits no deploy.</p>
          <button type="submit" disabled={busy} className={actionClass}>Salvar variável</button>
        </form>
      )}
    </section>
  );
}

function ProjectDetails({ token, projectId, edit }: { token: string; projectId: string; edit: boolean }) {
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void api.project(token, projectId, controller.signal).then((item) => {
      if (!controller.signal.aborted) setProject(item);
    }, (failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof HttpError ? failure.message : "Não foi possível carregar o projeto.");
    });
    return () => controller.abort();
  }, [projectId, token]);

  async function remove() {
    if (!project || deleting || !window.confirm(`Excluir “${project.nome}”, seus deploys e suas variáveis?`)) return;
    setDeleting(true);
    setError("");
    try {
      await api.deleteProject(token, projectId);
      navigate("/dashboard", { replace: true });
    } catch (failure) {
      setError(failure instanceof HttpError ? failure.message : "Não foi possível excluir o projeto.");
      setDeleting(false);
    }
  }

  if (!project) return error ? <p role="alert">{error}</p> : <p role="status">Carregando projeto…</p>;
  if (edit) return <ProjectForm token={token} project={project} />;
  return (
    <section className="space-y-6">
      <Link className="text-sm text-mint-300 hover:underline" to="/dashboard">Voltar aos projetos</Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="break-all text-3xl font-semibold">{project.nome}</h1>
        <div className="flex gap-2">
          <Link className={actionClass} to={`/projects/${project.id}/edit`}>Editar projeto</Link>
          <button className={actionClass} type="button" disabled={deleting} onClick={() => void remove()}>Excluir projeto</button>
        </div>
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        <div><dt className="text-sm text-concrete-300">Repositório</dt><dd className="break-all">{project.repositorio}</dd></div>
        <div><dt className="text-sm text-concrete-300">Branch</dt><dd className="break-all">{project.branch}</dd></div>
        <div><dt className="text-sm text-concrete-300">Tipo</dt><dd>{project.tipo}</dd></div>
        <div><dt className="text-sm text-concrete-300">Porta interna</dt><dd>{project.portaInterna}</dd></div>
        <div><dt className="text-sm text-concrete-300">Porta externa</dt><dd>{project.portaExterna}</dd></div>
      </dl>
      {error && <p role="alert">{error}</p>}
      <DeploymentPanel token={token} project={project} />
      <EnvVarsPanel token={token} projectId={projectId} />
    </section>
  );
}

export function ProjectDetailsPage({ edit = false }: { edit?: boolean }) {
  const { token } = useSession();
  const { projectId } = useParams();
  return token && projectId
    ? <ProjectDetails key={`${projectId}:${edit}`} token={token} projectId={projectId} edit={edit} />
    : null;
}

export function NewProjectPage() {
  const { token } = useSession();
  return token ? <ProjectForm token={token} /> : null;
}
