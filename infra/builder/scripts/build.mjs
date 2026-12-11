import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, readlinkSync, realpathSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';
import { detectVersions, prepareNodeVersions } from './versions.mjs';
import { startupTokens, validateInputs } from './inputs.mjs';

const families = {
  NODE: 'nodejs', STATIC: 'web-servers', JAVA: 'java', PYTHON: 'python',
  GO: 'go', PHP: 'php', RUBY: 'ruby', DOTNET: 'dotnet-core',
};
const languageError = 'LINGUAGEM_NAO_DETECTADA: escolha o tipo manualmente ou informe a pasta raiz';
const temporaryImage = (env) => `terabits-build-local:${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`;

function within(root, path) {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`);
}

function stagedPath(root, path) {
  const absolute = resolve(root, path);
  let ancestor = absolute;
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  if (!within(root, realpathSync(ancestor))) throw new Error('Caminho fora da raiz de build.');
  return absolute;
}

export function prepareContext(checkout, runnerTemp, input) {
  const clone = realpathSync(checkout);
  const source = stagedPath(clone, input.pastaRaiz);
  const sourceRoot = realpathSync(source);
  if (!lstatSync(sourceRoot).isDirectory()) throw new Error('A pasta raiz não é um diretório.');
  const scratch = mkdtempSync(join(runnerTemp, 'terabits-build-'));
  const context = join(scratch, 'source');
  cpSync(sourceRoot, context, {
    recursive: true,
    verbatimSymlinks: true,
    filter(path) {
      const name = basename(path);
      if (name === '.git' || name === '.env' || (name.startsWith('.env.') && name !== '.env.example')) return false;
      if (lstatSync(path).isSymbolicLink()) {
        let target;
        try {
          target = realpathSync(path);
        } catch {
          throw new Error('O contexto contém um link simbólico inválido.');
        }
        if (!within(sourceRoot, target)) throw new Error('Link simbólico fora da raiz de build.');
        const link = readlinkSync(path);
        if (isAbsolute(link) || !within(sourceRoot, resolve(dirname(path), link))) {
          throw new Error('Link simbólico fora do contexto temporário.');
        }
      }
      return true;
    },
  });

  const settings = detectVersions(context, input.tipo);
  if (['NODE', 'STATIC', 'AUTO'].includes(input.tipo)) prepareNodeVersions(context);
  if (input.tipo === 'STATIC') {
    const output = input.pastaDeSaida || 'dist';
    const outputPath = stagedPath(context, output);
    settings.BP_WEB_SERVER = 'nginx';
    settings.BP_WEB_SERVER_ROOT = output;
    if (existsSync(join(context, 'package.json'))) {
      // Malformed package.json is left for the selected buildpack to diagnose.
      const manifest = readFileSync(join(context, 'package.json'), 'utf8');
      let hasBuildScript;
      try {
        hasBuildScript = typeof JSON.parse(manifest)?.scripts?.build === 'string';
      } catch {
        hasBuildScript = true;
      }
      if (hasBuildScript) settings.BP_NODE_RUN_SCRIPTS = 'build';
    }
    if (!settings.BP_NODE_RUN_SCRIPTS &&
        (!existsSync(outputPath) || !lstatSync(outputPath).isDirectory())) throw new Error(languageError);
  }

  if (input.comandoDeInicio) {
    const launcher = basename(mkdtempSync(join(context, '.terabits-start-')));
    chmodSync(join(context, launcher), 0o755);
    const tokens = startupTokens(input.comandoDeInicio).map((token) =>
      token.endsWith('$PORT') ? `'${token.slice(0, -5)}'"${'$'}{PORT}"` : `'${token}'`);
    writeFileSync(join(context, launcher, 'start.sh'), `#!/bin/sh\nexec ${tokens.join(' ')}\n`, { flag: 'wx' });
    const procfile = join(context, 'Procfile');
    try {
      unlinkSync(procfile);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    writeFileSync(procfile, `web: /bin/sh ./${launcher}/start.sh\n`, { flag: 'wx' });
  }
  const descriptor = join(scratch, 'project.toml');
  writeFileSync(descriptor, '[_]\nschema-version = "0.2"\n', { flag: 'wx' });
  const packHome = join(scratch, 'pack');
  const dockerConfig = join(scratch, 'docker');
  mkdirSync(packHome);
  mkdirSync(dockerConfig);
  return { context, descriptor, settings, packHome, dockerConfig };
}

export function packBuild(args, env, onOutput = process.stdout.write.bind(process.stdout)) {
  return new Promise((done, reject) => {
    let statusIsDetection = false;
    let usedCreator = false;
    let buildPhase = false;
    let detectorFailed = false;
    const child = spawn('pack', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const read = (stream) => {
      const decoder = new StringDecoder();
      let pending = '';
      const inspect = (line) => {
        const clean = line.replace(/\x1b\[[0-9;]*m/g, '');
        if (/^ERROR: failed to build: executing lifecycle: failed with status code: 20\s*$/.test(clean)) {
          statusIsDetection = true;
        }
        if (/^\[creator\]/.test(clean)) usedCreator = true;
        if (/^\[builder\]/.test(clean)) buildPhase = true;
        if (/^\[detector\].*No buildpack groups passed detection\./.test(clean)) detectorFailed = true;
      };
      stream.on('data', (chunk) => {
        onOutput(chunk);
        const lines = (pending + decoder.write(chunk)).split('\n');
        pending = lines.pop();
        lines.forEach(inspect);
      });
      stream.on('end', () => inspect(pending + decoder.end()));
    };
    read(child.stdout);
    read(child.stderr);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 20 || (code !== 0 && statusIsDetection && detectorFailed && !buildPhase)) {
        reject(new Error(languageError));
      } else if (code !== 0) reject(new Error(`pack build falhou (status ${code}).`));
      else if (usedCreator || !buildPhase) reject(new Error('As fases separadas do pack não foram observadas.'));
      else done();
    });
  });
}

async function main(env) {
  const input = validateInputs(env);
  if (process.argv[2] === 'validate') {
    const { owner, repo, ref, installationId, image } = input;
    appendFileSync(env.GITHUB_OUTPUT,
      Object.entries({ owner, repo, ref, installationId, image }).map(([key, value]) => `${key}=${value}\n`).join(''));
    return;
  }
  const checkout = join(env.GITHUB_WORKSPACE, '.terabits-target');
  const revision = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('SHA do projeto alvo inválido.');
  const { context, descriptor, settings, packHome, dockerConfig } = prepareContext(checkout, env.RUNNER_TEMP, input);
  const args = [
    'build', temporaryImage(env), '--no-color', '--builder', env.TERABITS_BUILDER_DIGEST_REF,
    '--path', context, '--descriptor', descriptor, '--pull-policy', 'if-not-present',
  ];
  if (input.tipo !== 'AUTO') args.push('--buildpack', `paketo-buildpacks/${families[input.tipo]}`);
  if (input.comandoDeInicio) args.push('--default-process', 'web');
  for (const [key, value] of Object.entries(settings)) args.push('--env', `${key}=${value}`);
  const created = new Date().toISOString();
  const stopCommands = env.GITHUB_ACTIONS === 'true' ? randomUUID() : null;
  if (stopCommands) console.log(`::stop-commands::${stopCommands}`);
  try {
    await packBuild(args, {
      PATH: env.PATH, HOME: env.HOME, TMPDIR: env.RUNNER_TEMP, LANG: 'C.UTF-8',
      PACK_HOME: packHome, DOCKER_CONFIG: dockerConfig,
    });
  } finally {
    if (stopCommands) console.log(`\n::${stopCommands}::`);
  }
  appendFileSync(env.GITHUB_OUTPUT, `revision=${revision}\ncreated=${created}\nlocal-image=${temporaryImage(env)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.env).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
