import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { api, HttpError } from "../http";
import { useSession } from "../session";

const inputStyle = "w-full rounded-lg border border-forest-800 bg-forest-950 px-3.5 py-3 text-concrete-100 outline-none transition placeholder:text-concrete-300/70 focus:border-mint-300 focus:ring-2 focus:ring-mint-300/25 disabled:opacity-70";

export function CredentialsPage({ mode }: { mode: "login" | "register" }) {
  const isRegister = mode === "register";
  const heading = isRegister ? "Criar conta" : "Entrar";
  const navigate = useNavigate();
  const location = useLocation();
  const { setToken } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const submission = useRef<AbortController | null>(null);
  const registered = !isRegister && location.state?.registered === true;

  useEffect(() => () => submission.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submission.current) return;
    const form = new FormData(event.currentTarget);
    const credentials = { email: String(form.get("email")), password: String(form.get("password")) };
    const controller = new AbortController();
    submission.current = controller;
    setError("");
    setPending(true);

    try {
      if (isRegister) {
        await api.register(credentials, controller.signal);
        if (!controller.signal.aborted) navigate("/login", { replace: true, state: { registered: true } });
      } else {
        const { token } = await api.login(credentials, controller.signal);
        if (controller.signal.aborted) return;
        setToken(token);
        navigate("/dashboard", { replace: true });
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof HttpError ? failure.message : "Não foi possível conectar à API. Tente novamente.");
      }
    } finally {
      submission.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">{heading}</h1>
      <div className="mt-6 space-y-3">
        {registered && <p role="status" className="rounded-lg border border-mint-300/25 bg-mint-300/8 px-3 py-2.5 text-sm text-mint-200">Conta criada. Entre para acessar o painel.</p>}
        {error && <p role="alert" className="rounded-lg border border-red-300/30 bg-red-300/8 px-3 py-2.5 text-sm text-red-200">{error}</p>}
      </div>
      <form onSubmit={submit} aria-busy={pending} className="mt-5 space-y-5">
        <div className="space-y-2">
          <label htmlFor="email" className="block text-sm font-medium">E-mail</label>
          <input className={inputStyle} id="email" name="email" type="email" required autoComplete="email" disabled={pending} />
        </div>
        <div className="space-y-2">
          <label htmlFor="password" className="block text-sm font-medium">Senha</label>
          <input className={inputStyle} id="password" name="password" type="password" required autoComplete={isRegister ? "new-password" : "current-password"} disabled={pending} />
        </div>
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 w-full rounded-lg bg-mint-300 px-4 py-2.5 font-semibold text-forest-950 transition enabled:hover:bg-mint-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-300 disabled:cursor-wait disabled:opacity-65"
        >
          {pending ? (isRegister ? "Criando conta…" : "Entrando…") : heading}
        </button>
      </form>
      <p className="mt-6 text-sm text-concrete-300">
        {isRegister ? "Já tem uma conta? " : "Ainda não tem uma conta? "}
        <Link to={isRegister ? "/login" : "/register"} className="font-semibold text-mint-300 underline underline-offset-4 hover:text-mint-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-300">
          {isRegister ? "Entrar" : "Criar conta"}
        </Link>
      </p>
    </>
  );
}
