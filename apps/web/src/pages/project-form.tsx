import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api, HttpError, type Project, type ProjectInput, type ProjectType } from "../http";
import { GithubRepositorySelector } from "./github-repository-selector";

const inputClass = "w-full rounded-lg border border-forest-800 bg-forest-900 px-3 py-2";

export function ProjectForm({ token, project }: { token: string; project?: Project }) {
  const navigate = useNavigate();
  const [types, setTypes] = useState<ProjectType[] | null>(null);
  const [typesError, setTypesError] = useState("");
  const [selection, setSelection] = useState({ repositorio: project?.repositorio ?? "", branch: project?.branch ?? "" });
  const [tipo, setTipo] = useState(project?.tipo ?? "NODE");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const selectedType = types?.find((item) => item.tipo === tipo);

  useEffect(() => {
    const controller = new AbortController();
    void api.projectTypes(controller.signal).then((items) => {
      if (!controller.signal.aborted) setTypes(items);
    }, (failure: unknown) => {
      if (!controller.signal.aborted) setTypesError(failure instanceof HttpError ? failure.message : "Não foi possível carregar os tipos.");
    });
    return () => controller.abort();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !selection.branch || !selection.repositorio || !selectedType) return;
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => String(fields.get(name) ?? "");
    const input: ProjectInput = {
      ...selection,
      tipo,
      nome: field("nome"),
      portaInterna: Number(field("portaInterna")),
      pastaRaiz: field("pastaRaiz") || null,
      pastaDeSaida: tipo === "STATIC" ? field("pastaDeSaida") || null : null,
      comandoDeInicio: tipo !== "STATIC" ? field("comandoDeInicio") || null : null,
    };
    setSaving(true);
    setError("");
    try {
      const saved = project ? await api.updateProject(token, project.id, input) : await api.createProject(token, input);
      navigate(`/projects/${saved.id}`, { replace: true });
    } catch (failure) {
      setError(failure instanceof HttpError ? failure.message : "Não foi possível salvar o projeto.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="max-w-2xl space-y-5">
      <Link className="text-sm text-mint-300 hover:underline" to={project ? `/projects/${project.id}` : "/dashboard"}>Voltar</Link>
      <h1 className="text-3xl font-semibold">{project ? "Editar projeto" : "Novo Projeto"}</h1>
      <form className="space-y-4" onSubmit={(event) => void save(event)}>
        <label className="block space-y-2">
          <span>Nome</span>
          <input className={inputClass} name="nome" required maxLength={100} defaultValue={project?.nome} />
        </label>
        <GithubRepositorySelector token={token} selection={selection} onChange={setSelection} />
        <Link className="inline-block text-sm text-mint-300 hover:underline" to="/dashboard/github">Conectar ou trocar a instalação GitHub</Link>
        <label className="block space-y-2">
          <span>Tipo</span>
          <select className={inputClass} value={tipo} onChange={(event) => setTipo(event.target.value)} disabled={!types}>
            {!types && <option value={tipo}>{tipo}</option>}
            {types?.map(({ tipo: type, testado }) => (
              <option key={type} value={type}>{type === "STATIC" ? "Estático" : type}{testado ? "" : " (Experimental)"}</option>
            ))}
          </select>
        </label>
        {typesError && <p role="alert">{typesError}</p>}
        {selectedType && !selectedType.testado && (
          <p className="text-sm"><span className="rounded border border-forest-800 px-2 py-1 font-semibold">Experimental</span>{" "}
            Suportado pelo builder, mas ainda não validado em testes</p>
        )}
        {tipo === "AUTO" && <p className="text-sm text-concrete-300">Detecta a linguagem do repositório. Para sites estáticos (Vite/React), escolha Estático.</p>}
        <label className="block space-y-2">
          <span>Porta interna</span>
          <input className={inputClass} name="portaInterna" type="number" min={1} max={65535} step={1} required defaultValue={project?.portaInterna} />
        </label>
        {tipo !== "JAVA" && <p className="text-sm text-concrete-300">Seu app deve ler a variável PORT para definir a porta em que escuta.</p>}
        <label className="block space-y-2">
          <span>Pasta raiz (opcional)</span>
          <input className={inputClass} name="pastaRaiz" maxLength={240} defaultValue={project?.pastaRaiz ?? ""} />
        </label>
        {tipo === "STATIC" ? (
          <label className="block space-y-2">
            <span>Pasta de saída (opcional)</span>
            <input className={inputClass} name="pastaDeSaida" maxLength={240} placeholder="dist" defaultValue={project?.pastaDeSaida ?? ""} />
          </label>
        ) : (
          <label className="block space-y-2">
            <span>Comando de início (opcional)</span>
            <input className={inputClass} name="comandoDeInicio" maxLength={256} defaultValue={project?.comandoDeInicio ?? ""} />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={saving || !selection.branch || !selectedType} className="rounded-lg bg-mint-300 px-4 py-2 font-semibold text-forest-900 disabled:opacity-50">
          {saving ? "Salvando…" : "Salvar projeto"}
        </button>
      </form>
    </section>
  );
}
