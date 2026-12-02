import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { api, HttpError, type GithubBranch, type GithubRepository } from "../http";

const selectClass = "w-full rounded-lg border border-forest-800 bg-forest-900 px-3 py-2";

export type RepositorySelection = { repositorio: string; branch: string };

export function GithubRepositorySelector({ token, selection, onChange }: {
  token: string;
  selection: RepositorySelection;
  onChange: Dispatch<SetStateAction<RepositorySelection>>;
}) {
  const [repos, setRepos] = useState<GithubRepository[] | null>(null);
  const [branches, setBranches] = useState<GithubBranch[] | null>(null);
  const [repoError, setRepoError] = useState("");
  const [branchError, setBranchError] = useState("");
  const repo = repos?.find(({ fullName }) => fullName === selection.repositorio);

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
      if (items.some(({ name }) => name === repo.defaultBranch)) {
        onChange((current) => current.repositorio === repo.fullName && !current.branch
          ? { ...current, branch: repo.defaultBranch }
          : current);
      }
    }, (error: unknown) => {
      if (!controller.signal.aborted) {
        setBranchError(error instanceof HttpError ? error.message : "Não foi possível carregar as branches.");
      }
    });
    return () => controller.abort();
  }, [onChange, repo, token]);

  return (
    <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
      <label className="space-y-2">
        <span>Repositório</span>
        <select value={selection.repositorio} disabled={!repos?.length} className={selectClass} onChange={(event) => {
          onChange({ repositorio: event.target.value, branch: "" });
          setBranches(null);
          setBranchError("");
        }}>
          <option value="">{repos ? (repos.length ? "Selecione um repositório" : "Nenhum repositório disponível") : "Repositórios"}</option>
          {selection.repositorio && !repo && <option value={selection.repositorio}>{selection.repositorio}</option>}
          {repos?.map((item) => (
            <option key={item.fullName} value={item.fullName}>{item.fullName} ({item.private ? "privado" : "público"})</option>
          ))}
        </select>
        {!repos && !repoError && <span role="status">Carregando repositórios…</span>}
        {repoError && <span role="alert">{repoError}</span>}
      </label>
      <label className="space-y-2">
        <span>Branch</span>
        <select value={selection.branch} disabled={!branches?.length} className={selectClass} onChange={(event) => {
          const branch = event.target.value;
          onChange((current) => ({ ...current, branch }));
        }}>
          <option value="">{branches?.length === 0 ? "Nenhuma branch disponível" : "Selecione uma branch"}</option>
          {selection.branch && !branches?.some(({ name }) => name === selection.branch) && (
            <option value={selection.branch}>{selection.branch}</option>
          )}
          {branches?.map(({ name }) => <option key={name} value={name}>{name}</option>)}
        </select>
        {repo && !branches && !branchError && <span role="status">Carregando branches…</span>}
        {branchError && <span role="alert">{branchError}</span>}
      </label>
    </div>
  );
}
