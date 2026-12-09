import { useEffect } from "react";

export function GithubCallbackPage() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const state = params.get("state");
    const code = params.get("code");
    const installationId = params.get("installation_id");
    window.history.replaceState(window.history.state, "", window.location.pathname);

    const opener: Window | null = window.opener;
    if (!opener || opener.closed || !state) return;
    if (code) {
      opener.postMessage({
        type: "terabits:github-callback",
        state,
        code,
        ...(installationId === null ? {} : { installation_id: installationId }),
      }, window.location.origin);
    } else {
      opener.postMessage({ type: "terabits:github-callback", state }, window.location.origin);
    }
  }, []);

  return (
    <main className="mx-auto max-w-lg px-5 py-10">
      <h1 className="text-2xl font-semibold">Conectar GitHub</h1>
      <p className="mt-3 text-concrete-300">Volte à janela do Terabits para concluir a conexão.</p>
    </main>
  );
}
