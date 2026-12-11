import { spawnSync } from 'node:child_process';

const pathPattern = /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const tokenPattern = /^[A-Za-z0-9_.-][A-Za-z0-9_./-]*(?::[A-Za-z0-9_.-][A-Za-z0-9_./-]*)?$/;
const types = /^(AUTO|NODE|STATIC|JAVA|PYTHON|GO|PHP|RUBY|DOTNET)$/;

function assertFormat(value, pattern, max, name) {
  if (value.length > max || /[\r\n\0]/.test(value) || !pattern.test(value)) {
    throw new Error(`Input inválido: ${name}.`);
  }
}

export function startupTokens(command) {
  if (!command) return [];
  const [program, ...args] = command.split(' ');
  const safeToken = (token) => tokenPattern.test(token) && !token.split(/[/:]/).includes('..');
  let expansions = 0;
  const valid = command.length <= 256 && !/[\r\n\0]/.test(command) &&
    safeToken(program) && !program.startsWith('-') && args.every((arg) => {
      if (arg.endsWith('=$PORT') || arg.endsWith(':$PORT')) {
        return ++expansions === 1 && safeToken(arg.slice(0, -6));
      }
      const tokens = arg.split('=');
      return tokens.length <= 2 && tokens.every(safeToken);
    });
  if (!valid) throw new Error('Input inválido: comandoDeInicio.');
  return [program, ...args];
}

export function validateInputs(env) {
  const {
    INPUT_OWNER: owner = '', INPUT_REPO: repo = '', INPUT_REF: ref = '',
    INPUT_TIPO: tipo = '', INPUT_INSTALLATION_ID: installationId = '',
    INPUT_IMAGEM: imagem = '', INPUT_TAG: tag = '', INPUT_PASTA_DE_SAIDA: pastaDeSaida = '',
    INPUT_COMANDO_DE_INICIO: comandoDeInicio = '', INPUT_PASTA_RAIZ: pastaRaiz = '',
    GHCR_NAMESPACE: namespace = '',
  } = env;
  const account = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
  assertFormat(owner, account, 39, 'owner');
  assertFormat(namespace, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, 39, 'GHCR_NAMESPACE');
  assertFormat(repo, /^[A-Za-z0-9_.-]+$/, 100, 'repo');
  if (repo === '.' || repo === '..') throw new Error('Input inválido: repo.');
  assertFormat(ref, /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/, 255, 'ref');
  if (!/^[0-9a-f]{40}$/i.test(ref)) {
    const qualified = ref.startsWith('refs/') ? ref : `refs/heads/${ref}`;
    if (!/^refs\/(?:heads|tags)\//.test(qualified) ||
        spawnSync('git', ['check-ref-format', qualified], { stdio: 'ignore' }).status !== 0) {
      throw new Error('Input inválido: ref.');
    }
  }
  assertFormat(tipo, types, 6, 'tipo');
  assertFormat(installationId, /^[1-9][0-9]*$/, 19, 'installationId');
  assertFormat(imagem, /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/, 100, 'imagem');
  assertFormat(tag, /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/, 128, 'tag');
  for (const [name, value] of Object.entries({ pastaDeSaida, pastaRaiz })) {
    if (value) assertFormat(value, pathPattern, 240, name);
  }
  startupTokens(comandoDeInicio);
  if (tipo !== 'STATIC' && pastaDeSaida) throw new Error('pastaDeSaida é exclusiva de STATIC.');
  return {
    owner, repo, ref, tipo, installationId, pastaDeSaida, pastaRaiz, comandoDeInicio,
    image: `ghcr.io/${namespace}/${imagem}:${tag}`,
  };
}
