import { useEffect, useState } from "react";
import { api, HttpError, type GithubBranch, type GithubRepository } from "../http";

const selectClass = "w-full rounded-lg border border-forest-800 bg-forest-900 px-3 py-2";

export function GithubRepositorySelector({ token }: { token: string }) {
  const [repos, setRepos] = useState<GithubRepository[] | null>(null);
  const [repo, setRepo] = useState<GithubRepository | null>(null);
  const [branches, setBranches] = useState<GithubBranch[] | null>(null);
  const [branch, setBranch] = useState("");
  const [repoError, setRepoError] = useState("");
  const [branchError, setBranchError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void api.githubRepositories(token, controller.signal).then((items) => {
      if (!controller.signal.aborted) setRepos(items);
    }, (error: unknown) => {
      if (!controller.signal.aborted) {
        setRepoError(error instanceof HttpError ? error.message : "Não foi possível carregar os repositórios.");
      }
    });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (!repo) return;
    const controller = new AbortController();
    void api.githubBranches(token, repo.fullName, controller.signal).then((items) => {
      if (controller.signal.aborted) return;
      setBranches(items);
      if (items.some(({ name }) => name === repo.defaultBranch)) setBranch(repo.defaultBranch);
    }, (error: unknown) => {
      if (!controller.signal.aborted) {
        setBranchError(error instanceof HttpError ? error.message : "Não foi possível carregar as branches.");
      }
    });
    return () => controller.abort();
  }, [repo, token]);

  return (
    <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
      <label className="space-y-2">
        <span>Repositório</span>
        <select value={repo?.fullName ?? ""} disabled={!repos?.length} className={selectClass} onChange={(event) => {
          setRepo(repos?.find(({ fullName }) => fullName === event.target.value) ?? null);
          setBranches(null);
          setBranch("");
          setBranchError("");
        }}>
          <option value="">{repos ? (repos.length ? "Selecione um repositório" : "Nenhum repositório disponível") : "Repositórios"}</option>
          {repos?.map((item) => (
            <option key={item.fullName} value={item.fullName}>{item.fullName} ({item.private ? "privado" : "público"})</option>
          ))}
        </select>
        {!repos && !repoError && <span role="status">Carregando repositórios…</span>}
        {repoError && <span role="alert">{repoError}</span>}
      </label>
      <label className="space-y-2">
        <span>Branch</span>
        <select value={branch} disabled={!branches?.length} className={selectClass} onChange={(event) => setBranch(event.target.value)}>
          <option value="">{branches?.length === 0 ? "Nenhuma branch disponível" : "Selecione uma branch"}</option>
          {branches?.map(({ name }) => <option key={name} value={name}>{name}</option>)}
        </select>
        {repo && !branches && !branchError && <span role="status">Carregando branches…</span>}
        {branchError && <span role="alert">{branchError}</span>}
      </label>
    </div>
  );
}
