import { useEffect, useRef, useState } from "react";
import { api, HttpError, type GithubCallback, type GithubConnection } from "../http";
import { useSession } from "../session";
import { GithubRepositorySelector } from "./github-repository-selector";

const actionClass = "rounded-lg border border-forest-800 px-3 py-2 text-sm font-semibold hover:border-mint-300 disabled:opacity-50";

function errorMessage(error: unknown) {
  return error instanceof HttpError ? error.message : "Não foi possível conectar ao GitHub. Tente novamente.";
}

export function GithubPage() {
  const { token } = useSession();
  const [connection, setConnection] = useState<GithubConnection | null>(null);
  const [connectionError, setConnectionError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState<"install" | "authorize" | "connecting" | null>(null);
  const [actionError, setActionError] = useState("");
  const [showAuthorize, setShowAuthorize] = useState(false);
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [selection, setSelection] = useState({ repositorio: "", branch: "" });
  const pending = useRef<{ popup: Window; state: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void api.githubConnection(token, controller.signal).then((value) => {
      if (!controller.signal.aborted) setConnection(value);
    }, (error: unknown) => {
      if (!controller.signal.aborted) setConnectionError(errorMessage(error));
    });
    return () => controller.abort();
  }, [attempt, token]);

  useEffect(() => {
    if (!token) return;
    const sessionToken = token;

    function receiveCallback(event: MessageEvent<unknown>) {
      const flow = pending.current;
      if (!flow || event.origin !== window.location.origin || event.source !== flow.popup) return;
      if (!event.data || typeof event.data !== "object") return;
      const data = event.data as Partial<GithubCallback> & { type?: unknown };
      if (data.type !== "terabits:github-callback" || data.state !== flow.state) return;
      pending.current = null;
      flow.popup.close();
      if (typeof data.code !== "string" || !data.code
        || (data.installation_id !== undefined && typeof data.installation_id !== "string")) {
        setStep(null);
        setActionError("A autorização do GitHub foi interrompida. Tente novamente.");
        return;
      }
      const payload = { code: data.code, state: flow.state, installation_id: data.installation_id };
      setStep("connecting");
      void api.githubCallback(sessionToken, payload).then((value) => {
        setConnection(value);
        setSelectionVersion((version) => version + 1);
        setSelection({ repositorio: "", branch: "" });
        setShowAuthorize(false);
      }, (error: unknown) => setActionError(errorMessage(error))).finally(() => setStep(null));
    }

    window.addEventListener("message", receiveCallback);
    const timer = window.setInterval(() => {
      if (pending.current?.popup.closed) {
        pending.current = null;
        setStep(null);
        setActionError("A janela do GitHub fechou antes de concluir a autorização. Tente novamente.");
      }
    }, 1000);
    return () => {
      window.removeEventListener("message", receiveCallback);
      window.clearInterval(timer);
      pending.current?.popup.close();
      pending.current = null;
    };
  }, [token]);

  async function openGithub(action: "install" | "authorize") {
    if (!token) return;
    setActionError("");
    const popup = window.open("about:blank", "_blank", "popup,width=720,height=760");
    if (!popup) {
      setActionError("Permita janelas pop-up para conectar o GitHub.");
      return;
    }
    setStep(action);
    try {
      if (action === "install") {
        popup.opener = null;
        const { url } = await api.githubInstall(token);
        popup.location.replace(url);
        setShowAuthorize(true);
        setStep(null);
        return;
      }

      const { url } = await api.githubAuthorize(token);
      if (popup.closed) throw new Error();
      const state = new URL(url).searchParams.get("state");
      if (!state) throw new Error();
      pending.current = { popup, state };
      popup.location.replace(url);
    } catch (error) {
      popup.close();
      pending.current = null;
      setActionError(errorMessage(error));
      setStep(null);
    }
  }

  if (!token) return null;
  return (
    <section className="space-y-5">
      <h1 className="text-3xl font-semibold tracking-tight">Conectar GitHub</h1>
      {connectionError && (
        <div className="space-y-2">
          <p role="alert">{connectionError}</p>
          <button type="button" className={actionClass} onClick={() => {
            setConnectionError("");
            setAttempt((value) => value + 1);
          }}>Tentar novamente</button>
        </div>
      )}
      {!connection && !connectionError && <p role="status">Verificando conexão…</p>}
      {connection && (
        <>
          {connection.conectado && <p>Conta conectada: <strong>{connection.accountLogin}</strong></p>}
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={step !== null} className={actionClass} onClick={() => void openGithub("install")}>
              {connection.conectado ? "Instalar em outra conta" : "Instalar GitHub App"}
            </button>
            {(showAuthorize || connection.conectado) && (
              <button type="button" disabled={step !== null} className={actionClass} onClick={() => void openGithub("authorize")}>
                {connection.conectado ? "Reconectar GitHub" : "Autorizar e vincular"}
              </button>
            )}
          </div>
          {showAuthorize && !connection.conectado && <p>Depois de concluir a instalação, volte aqui e selecione Autorizar e vincular.</p>}
          {step === "authorize" && <p role="status">Conclua a autorização na janela do GitHub.</p>}
          {step === "connecting" && <p role="status">Vinculando a conta…</p>}
          {actionError && <p role="alert">{actionError}</p>}
          {connection.conectado && <GithubRepositorySelector key={selectionVersion} token={token} selection={selection} onChange={setSelection} />}
        </>
      )}
    </section>
  );
}
