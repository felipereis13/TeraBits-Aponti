import { useEffect, useState } from "react";
import { DeploymentViews } from "./deployment-views";
import { api, HttpError, type Deployment, type DeploymentStatus, type Project } from "../http";

const statusText: Record<Deployment["status"], string> = {
  QUEUED: "Na fila",
  BUILDING: "Construindo imagem",
  DEPLOYING: "Publicando na VPS",
  ONLINE: "Online",
  FAILED: "Falhou",
};

export function DeploymentPanel({ token, project }: { token: string; project: Project }) {
  const { id, portaExterna, tipo } = project;
  const [selected, setSelected] = useState("");
  const [state, setState] = useState<DeploymentStatus | null>(null);
  const [experimental, setExperimental] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [pollError, setPollError] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void api.projectTypes(controller.signal).then(
      (types) => { if (!controller.signal.aborted) setExperimental(types.some((item) => item.tipo === tipo && !item.testado)); },
      () => undefined,
    );
    return () => controller.abort();
  }, [tipo]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await api.deploymentStatus(token, id, controller.signal);
        if (controller.signal.aborted) return;
        setState(result);
        setPollError("");
      } catch (error) {
        if (controller.signal.aborted) return;
        setPollError(error instanceof HttpError ? error.message : "Não foi possível consultar o deploy.");
      }
      timer = setTimeout(() => void poll(), 3000);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, token, refresh]);

  const latest = state?.atual;
  const active = latest?.status === "QUEUED" || latest?.status === "BUILDING" || latest?.status === "DEPLOYING";
  const url = `http://localhost:${portaExterna}`;

  async function deploy(target?: string) {
    if (active || submitting) return;
    setSubmitting(true);
    setActionError("");
    try {
      const attempt = target ? await api.rollback(token, id, target) : await api.deployProject(token, id);
      setSelected(attempt.id);
      setState((current) => ({ atual: attempt, online: current?.online ?? null }));
      setRefresh((value) => value + 1);
    } catch (error) {
      setActionError(error instanceof HttpError ? error.message : "Não foi possível iniciar o deploy.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="max-w-3xl space-y-3 border-t border-forest-800 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Deploy</h2>
        <button
          type="button"
          className="rounded-lg bg-mint-300 px-4 py-2 font-semibold text-forest-900 disabled:opacity-50"
          disabled={active || submitting}
          onClick={() => void deploy()}
        >
          {submitting ? "Iniciando…" : "Fazer Deploy"}
        </button>
      </div>
      <p role="status" className="text-concrete-300">
        {latest ? statusText[latest.status] : state ? "Nenhum deploy realizado." : "Carregando status…"}
      </p>
      {actionError && <p role="alert">{actionError}</p>}
      {pollError && <p role="alert">{pollError}</p>}
      {latest?.status === "FAILED" && (
        <div role="alert" className="space-y-1">
          <p>{latest.motivoDaFalha ?? "O deploy falhou."}</p>
          {experimental && <p className="text-concrete-300">Este tipo é experimental e ainda não foi validado em testes de deploy.</p>}
        </div>
      )}
      {state?.online && (
        <a className="inline-block text-mint-300 underline" href={url} target="_blank" rel="noreferrer">
          {latest?.id === state.online.id ? "Abrir aplicativo" : "Abrir versão online"} · {url}
        </a>
      )}
      <DeploymentViews key={id} token={token} id={id} selected={selected} select={setSelected}
        busy={active || submitting} rollback={deploy} latest={latest?.status} />
    </section>
  );
}
