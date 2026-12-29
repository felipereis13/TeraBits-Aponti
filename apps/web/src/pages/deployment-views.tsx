import { useEffect, useRef, useState } from "react";
import { api, HttpError, type Deployment, type DeploymentStep, type LogLine } from "../http";

const status = {
  QUEUED: "○ Na fila", BUILDING: "◌ Construindo", DEPLOYING: "◌ Publicando",
  ONLINE: "✓ Online", FAILED: "✕ Falhou",
};
const steps = {
  PENDENTE: "○ Pendente", EM_ANDAMENTO: "◌ Em andamento", SUCESSO: "✓ Sucesso",
  FALHA: "✕ Falha", NAO_EXECUTADA: "⊘ Não executada",
};
const triggers = { PRIMEIRO_DEPLOY: "Primeiro deploy", DEPLOY_MANUAL: "Deploy manual", ROLLBACK: "Rollback" };
const button = "rounded-lg border border-forest-700 px-3 py-2 text-sm text-mint-300 disabled:opacity-50 hover:bg-forest-800";

function Duration({ row }: { row: Deployment }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (row.finishedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [row.finishedAt]);
  const seconds = Math.max(0, Math.floor(((row.finishedAt ? Date.parse(row.finishedAt) : now) - Date.parse(row.startedAt)) / 1000));
  return <span>{Math.floor(seconds / 60)}min {seconds % 60}s</span>;
}

export function DeploymentCard({ row }: { row: Deployment }) {
  return <div className="min-w-0 flex-1 space-y-2">
    <div className="flex flex-wrap items-center gap-3">
      <strong className={row.status === "FAILED" ? "text-red-300" : "text-mint-300"}>{status[row.status]}</strong>
      <span>{row.gatilho ? triggers[row.gatilho] : row.tipo === "ROLLBACK" ? "Rollback" : "Deploy"}</span>
      <code className="break-all text-sm">{row.tipo === "ROLLBACK" ? row.imageTag : row.commitSha?.slice(0, 8) ?? row.imageTag}</code>
    </div>
    <div className="flex gap-4 text-sm text-concrete-300">
      <time dateTime={row.startedAt}>{new Date(row.startedAt).toLocaleString("pt-BR")}</time>
      <Duration row={row} />
    </div>
    {row.motivoDaFalha && <p className="text-red-300">{row.motivoDaFalha}</p>}
  </div>;
}

type Props = {
  token: string; id: string; selected: string; select: (id: string) => void;
  busy: boolean; rollback: (id: string) => Promise<void>; latest?: Deployment["status"];
};

export function DeploymentViews({ token, id, selected, select, busy, rollback, latest }: Props) {
  const [tab, setTab] = useState("Histórico");
  const [history, setHistory] = useState<Deployment[]>([]);
  const [detail, setDetail] = useState<Deployment & { etapas: DeploymentStep[] }>();
  const [lines, setLines] = useState<LogLine[]>([]);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const viewport = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        if (selected) {
          const result = await api.deployment(token, id, selected, signal);
          if (signal.aborted) return;
          setDetail(result);
          setError("");
          if (result.finishedAt) return;
        } else if (tab === "Logs") {
          const result = await api.logs(token, id, signal);
          if (signal.aborted) return;
          setLines(result.linhas);
          setError("");
        } else {
          const result = await api.history(token, id, signal);
          if (signal.aborted) return;
          setHistory(result);
          setError("");
          return;
        }
      } catch (e) {
        if (signal.aborted) return;
        setError(e instanceof HttpError ? e.message : "Falha na consulta.");
      }
      timer = setTimeout(() => void update(), selected ? 3000 : 5000);
    }
    void update();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [token, id, selected, tab, latest]);

  useEffect(() => {
    const box = viewport.current;
    if (box && follow.current) box.scrollTop = box.scrollHeight;
  }, [lines, query, expanded]);

  const filtered = lines.filter(line => line.texto.toLowerCase().includes(query.toLowerCase()));
  return <div className="space-y-3 pt-3">
    <nav className="flex gap-2" aria-label="Publicação">
      {["Histórico", "Logs"].map(name => <button key={name} className={button} aria-pressed={!selected && tab === name}
        onClick={() => { select(""); setTab(name); setExpanded(false); }}>{name}</button>)}
    </nav>
    {error && <p role="alert">{error}</p>}
    {selected ? detail?.id === selected ? <>
      <div className="rounded-xl border border-forest-700 p-4"><DeploymentCard row={detail} /></div>
      {detail.etapas.map(step => <details key={step.ordem} open={step.status === "FALHA"} className="border-b border-forest-800 py-3">
        <summary className="cursor-pointer">{step.nome} · {steps[step.status]}</summary>
        {step.mensagemDeErro && <p className="py-2 text-red-300">{step.mensagemDeErro}</p>}
        {step.trechoDoLog && <pre className="overflow-auto whitespace-pre-wrap break-all bg-black p-4">{step.trechoDoLog}</pre>}
      </details>)}
    </> : <p>Carregando etapas…</p> : tab === "Histórico" ? history.map(row =>
      <article key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-forest-700 p-4">
        <DeploymentCard row={row} />
        <button className={button} onClick={() => select(row.id)}>Etapas</button>
        {row.ficouOnlineEm && <button className={button} disabled={busy} onClick={() => void rollback(row.id)}>Rollback</button>}
      </article>) :
      <div className={expanded ? "fixed inset-0 z-50 flex flex-col gap-3 bg-forest-900 p-5" : "space-y-3"}>
        <div className="flex gap-2">
          <input type="search" placeholder="Buscar nos logs" aria-label="Buscar nos logs" className="min-w-0 flex-1 rounded-lg border border-forest-700 bg-forest-900 px-3"
            value={query} onChange={event => setQuery(event.target.value)} />
          <button className={button} onClick={() => setExpanded(!expanded)}>{expanded ? "Reduzir" : "Tela cheia"}</button>
        </div>
        {expanded && error && <p role="alert">{error}</p>}
        <div ref={viewport} className="h-80 flex-1 overflow-auto rounded-lg bg-black p-4 font-mono text-sm"
          onScroll={({ currentTarget: box }) => { follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 4; }}>
          {filtered.length === 0 && <p>Sem linhas para exibir.</p>}
          {filtered.map(({ instante, texto }, i) => <div key={instante + i} className="whitespace-pre-wrap break-all">
            <time className="text-mint-300" dateTime={instante}>{new Date(instante).toLocaleTimeString("pt-BR")}</time> {texto}
          </div>)}
        </div>
      </div>}
  </div>;
}
