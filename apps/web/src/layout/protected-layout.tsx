import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router";
import { api, HttpError, type Profile } from "../http";
import { useSession } from "../session";
import { Brand } from "./brand";

type ProfileState = { status: "loading" } | { status: "error" } | { status: "ready"; profile: Profile };

function VerifiedLayout({ token }: { token: string }) {
  const { setToken } = useSession();
  const [state, setState] = useState<ProfileState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void api.me(token, controller.signal).then(
      (profile) => {
        if (!controller.signal.aborted) setState({ status: "ready", profile });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof HttpError && error.status === 401) setToken(null);
        else setState({ status: "error" });
      },
    );
    return () => controller.abort();
  }, [attempt, setToken, token]);

  return (
    <div className="min-h-dvh">
      <header className="border-b border-forest-800 bg-forest-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <Brand />
          <div className="flex min-w-0 items-center gap-4">
            {state.status === "ready" && <span className="truncate text-sm text-concrete-300">{state.profile.email}</span>}
            <button type="button" onClick={() => setToken(null)} className="rounded-lg border border-forest-800 px-3 py-2 text-sm font-semibold transition hover:border-mint-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-300">
              Sair
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        {state.status === "loading" && <p role="status" className="text-concrete-300">Carregando sessão…</p>}
        {state.status === "error" && (
          <div className="space-y-4">
            <p role="alert">Não foi possível verificar a sessão.</p>
            <button
              type="button"
              className="rounded-lg border border-forest-800 px-3 py-2 text-sm hover:border-mint-300 focus-visible:outline-2 focus-visible:outline-mint-300"
              onClick={() => {
                setState({ status: "loading" });
                setAttempt(attempt + 1);
              }}
            >
              Tentar novamente
            </button>
          </div>
        )}
        {state.status === "ready" && <Outlet />}
      </main>
    </div>
  );
}

export function ProtectedLayout() {
  const { token } = useSession();
  if (!token) return <Navigate to="/login" replace />;
  return <VerifiedLayout key={token} token={token} />;
}
