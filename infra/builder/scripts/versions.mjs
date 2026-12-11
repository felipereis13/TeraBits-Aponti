import { lstatSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// These defaults come from the component manifests of Jammy Full 0.3.723.
const defaults = {
  BP_CPYTHON_VERSION: '3.11.x',
  BP_GO_VERSION: '1.26.*',
  BP_PHP_VERSION: '8.4.*',
  BP_MRI_VERSION: '3.4.*',
  BP_DOTNET_SDK_VERSION: '8.*',
};

function read(root, file, warn) {
  const path = join(root, file);
  try {
    const stat = lstatSync(path);
    if (stat.isFile() && stat.size <= 1024 * 1024) return readFileSync(path, 'utf8');
    warn(file, 'arquivo irregular ou maior que 1 MiB');
  } catch (error) {
    if (error.code !== 'ENOENT') warn(file, 'arquivo ilegível');
  }
  return '';
}

function json(root, file, warn) {
  const content = read(root, file, warn);
  if (!content) return {};
  try {
    return JSON.parse(content) ?? {};
  } catch {
    warn(file, 'JSON malformado');
    return {};
  }
}

const nodeVersionPart = /^(?:!=|>=|<=|=|>|<|~>|~|\^)?\s*(?:v)?(?:\d+|x|\*)(?:\.(?:\d+|x|\*)){0,2}(?:-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i;

function isNodeConstraint(value, file) {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (file === '.nvmrc' && /^(?:node|lts\/(?:\*|[a-z]+))$/i.test(text)) return true;
  return text.split(/\s*\|\|\s*/).every((range) =>
    range.replace(/\s+-\s+/g, ' ').replace(/([><=!~^])\s+/g, '$1')
      .split(/[\s,]+/).every((part) => nodeVersionPart.test(part)));
}

// Paketo detects both version files even when engines.node takes precedence.
// Remove malformed hints from the staged context and leave native resolution intact.
export function prepareNodeVersions(root, log = console.log) {
  const warn = (file) => log(`Aviso de versão (Node.js): declaração inválida em ${file} ignorada no contexto de build.`);
  const manifest = json(root, 'package.json', () => {});
  const version = manifest.engines?.node;
  if (version !== undefined && !isNodeConstraint(version, 'package.json')) {
    warn('package.json');
    delete manifest.engines.node;
    writeFileSync(join(root, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  }
  for (const file of ['.nvmrc', '.node-version']) {
    const content = read(root, file, () => {});
    if (content && !isNodeConstraint(content, file)) {
      warn(file);
      unlinkSync(join(root, file));
    }
  }
}

function javaMajor(value) {
  const match = /^(?:1\.)?([1-9]\d{0,2})(?:\.\d+){0,2}$/.exec(value);
  return match?.[1];
}

function javaVersion(root, warn) {
  const pom = read(root, 'pom.xml', warn).replace(/<!--[\s\S]*?-->/g, '');
  const properties = pom.match(/<properties\s*>([\s\S]*?)<\/properties>/)?.[1] ?? '';
  const values = new Map([...properties.matchAll(/<([\w.-]+)\s*>\s*([^<>]+?)\s*<\/\1>/g)]
    .map(([, name, value]) => [name, value]));
  for (const field of ['java.version', 'maven.compiler.release']) {
    const value = values.get(field);
    if (value === undefined) continue;
    let resolved = value;
    const visited = new Set();
    while (/^\$\{[\w.-]+\}$/.test(resolved) && !visited.has(resolved)) {
      visited.add(resolved);
      resolved = values.get(resolved.slice(2, -1)) ?? '';
    }
    const major = javaMajor(resolved);
    if (major) return major;
    warn(`pom.xml (${field})`, 'versão Java não reconhecida');
  }
  for (const file of ['build.gradle', 'build.gradle.kts']) {
    const gradle = read(root, file, warn).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    const toolchain = gradle.match(/\btoolchain\s*\{/);
    const languageVersion = toolchain &&
      gradle.slice(toolchain.index).match(/^[^}]*?\blanguageVersion\s*(?:\.set\s*\(\s*|=\s*)JavaLanguageVersion\.of\(\s*([1-9]\d{0,2})\s*\)/)?.[1];
    if (languageVersion) return languageVersion;
    if (toolchain) warn(file, 'toolchain Java sem versão literal reconhecida');
    const compatibility = gradle.match(/\bsourceCompatibility\s*(?:=\s*|\s+)(?:JavaVersion\.VERSION_(?:1_)?([1-9]\d{0,2})\b|['"]([\d.]+)['"]|(\d+)(?=\s|$))/);
    const major = compatibility && javaMajor(compatibility[1] ?? compatibility[2] ?? compatibility[3]);
    if (major) return major;
    if (/\bsourceCompatibility\b/.test(gradle)) warn(file, 'sourceCompatibility sem versão literal reconhecida');
  }
}

function tomlValue(content, section, key) {
  let currentSection;
  for (const line of content.split(/\r?\n/)) {
    const header = /^\s*\[([^\]]+)\]\s*(?:#.*)?$/.exec(line);
    if (header) currentSection = header[1].trim();
    if (currentSection !== section) continue;
    const entry = /^\s*([\w-]+)\s*=\s*(.*)$/.exec(line);
    if (entry?.[1] !== key) continue;
    return /^(["'])(.*?)\1\s*(?:#.*)?$/.exec(entry[2])?.[2] ?? '';
  }
}

function pythonVersion(root, warn) {
  const dotFile = read(root, '.python-version', warn).trim();
  if (dotFile) return { file: '.python-version', value: dotFile };
  const runtime = read(root, 'runtime.txt', warn).trim();
  if (runtime) return { file: 'runtime.txt', value: runtime.replace(/^python-/, '') };
  const pyproject = read(root, 'pyproject.toml', warn);
  const python = tomlValue(pyproject, 'project', 'requires-python') ??
    tomlValue(pyproject, 'tool.poetry.dependencies', 'python');
  if (python !== undefined) return { file: 'pyproject.toml', value: python };
  const pipfile = read(root, 'Pipfile', warn);
  const pip = tomlValue(pipfile, 'requires', 'python_full_version') ??
    tomlValue(pipfile, 'requires', 'python_version');
  if (pip !== undefined) return { file: 'Pipfile', value: pip };
  const locked = json(root, 'Pipfile.lock', warn)._meta?.requires;
  return { file: 'Pipfile.lock', value: locked?.python_full_version ?? locked?.python_version, native: true };
}

function dotnetVersion(root, warn) {
  const sdk = json(root, 'global.json', warn).sdk?.version;
  if (sdk !== undefined) return { file: 'global.json', value: sdk, native: true };
  const files = readdirSync(root).filter((file) => file.endsWith('.csproj')).sort();
  const declared = files.flatMap((file) => {
    const project = read(root, file, warn).replace(/<!--[\s\S]*?-->/g, '');
    return [...project.matchAll(/<TargetFrameworks?>\s*([^<]+?)\s*<\/TargetFrameworks?>/g)]
      .map(([, framework]) => framework);
  });
  if (declared.length === 0) return { file: '*.csproj' };
  const frameworks = [...new Set(declared)];
  const match = frameworks.length === 1 && /^net([1-9]\d*\.\d+)$/.exec(frameworks[0]);
  return { file: '*.csproj', value: match ? match[1] : '' };
}

const experimental = {
  PYTHON: ['BP_CPYTHON_VERSION', pythonVersion],
  GO: ['BP_GO_VERSION', (root, warn) => ({
    file: 'go.mod',
    value: /^\s*go[ \t]+([^\r\n]+?)\s*(?:\/\/[^\r\n]*)?$/m.exec(read(root, 'go.mod', warn))?.[1],
    native: true,
  })],
  PHP: ['BP_PHP_VERSION', (root, warn) => ({
    file: 'composer.json',
    value: json(root, 'composer.json', warn).require?.php,
    native: true,
  })],
  RUBY: ['BP_MRI_VERSION', (root, warn) => {
    const dotFile = read(root, '.ruby-version', warn).trim();
    if (dotFile) return { file: '.ruby-version', value: dotFile };
    const directive = /^\s*ruby\s+([^\r\n#]+)/m.exec(read(root, 'Gemfile', warn))?.[1];
    return { file: 'Gemfile', value: directive?.match(/^(["'])(.*?)\1\s*$/)?.[2] ??
      (directive === undefined ? undefined : ''), native: true };
  }],
  DOTNET: ['BP_DOTNET_SDK_VERSION', dotnetVersion],
};

const simpleVersion = /^[1-9]\d{0,2}(?:\.\d{1,4}){0,2}$/;

export function detectVersions(root, type, log = console.log) {
  const env = {};
  const warn = (_file, reason) => log(`Aviso de versão (${type}): ${reason}.`);
  if (['NODE', 'STATIC', 'AUTO'].includes(type)) {
    const node = json(root, 'package.json', warn).engines?.node;
    const candidates = [['package.json', node], ['.nvmrc', read(root, '.nvmrc', warn)],
      ['.node-version', read(root, '.node-version', warn)]];
    for (const [file, value] of candidates) {
      if (value !== undefined && value !== '' && !isNodeConstraint(value, file)) warn(file, 'declaração de versão Node.js inválida');
    }
    log(candidates.some(([file, value]) => isNodeConstraint(value, file))
      ? 'Node.js: resolução da versão delegada ao Paketo.'
      : 'Node.js: versão não declarada; o Paketo usa seu padrão se detectar Node.js.');
  }
  if (type === 'JAVA' || type === 'AUTO') {
    const major = javaVersion(root, warn);
    if (major) env.BP_JVM_VERSION = major;
    else log('Java: versão não detectada; o Paketo usa seu padrão se detectar Java.');
  }
  for (const [language, [variable, detect]] of Object.entries(experimental)) {
    if (type !== 'AUTO' && type !== language) continue;
    const { value, native } = detect(root, warn);
    if (value === undefined) {
      log(`${language}: versão não detectada; o Paketo usa seu padrão quando não houver fonte nativa.`);
      continue;
    }
    if (typeof value !== 'string' || !simpleVersion.test(value)) {
      log(`Aviso de versão (${language}): declaração inválida ou intervalo complexo; usando o padrão do Paketo.`);
      if (native) env[variable] = defaults[variable];
      continue;
    }
    if (!native) env[variable] = value.split('.').length < 3 ? `${value}.*` : value;
  }
  return env;
}
