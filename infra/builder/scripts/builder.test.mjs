import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { prepareContext } from './build.mjs';
import { startupTokens, validateInputs } from './inputs.mjs';
import { detectVersions } from './versions.mjs';

function fixture(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'terabits-builder-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return root;
}

const delegated = [
  ['NODE', 'package.json', '{"engines":{"node":"22.20.0"}}', '{"engines":{"node":"^22.12.0 || ^24.0.0"}}', '{bad', {}],
  ['STATIC', '.node-version', '22.20.0', '22.x', '\u0000', {}],
  ['GO', 'go.mod', 'module example.net/app\ngo 1.24.0\n', 'go >=1.24', 'go invalid', { BP_GO_VERSION: '1.26.*' }],
  ['PHP', 'composer.json', '{"require":{"php":"8.4.1"}}', '{"require":{"php":"^8.1"}}', '{"require":{"php":[]}}', { BP_PHP_VERSION: '8.4.*' }],
  ['RUBY', 'Gemfile', "ruby '3.4.1'", "ruby '~> 3.4'", 'ruby broken()', { BP_MRI_VERSION: '3.4.*' }],
];
const supplemented = [
  ['JAVA', 'pom.xml', '<properties><java.version>17</java.version></properties>', '<properties><java.version>[17,21)</java.version></properties>', '<properties><java.version>unset</java.version></properties>', { BP_JVM_VERSION: '17' }],
  ['PYTHON', 'pyproject.toml', '[project]\nrequires-python = "3.11.7"', '[project]\nrequires-python = ">=3.10"', '[project]\nrequires-python = bad', { BP_CPYTHON_VERSION: '3.11.7' }],
  ['DOTNET', 'app.csproj', '<TargetFramework>net8.0</TargetFramework>', '<TargetFrameworks>net8.0;net9.0</TargetFrameworks>', '<TargetFramework>broken</TargetFramework>', { BP_DOTNET_SDK_VERSION: '8.0.*' }],
];

for (const [type, file, exact, range, malformed, fallback] of delegated) {
  test(`${type} delega versões nativas e trata ausência, intervalo e valor malformado`, (t) => {
    const root = fixture(t);
    const log = [];
    const detect = () => detectVersions(root, type, (line) => log.push(line));
    assert.deepEqual(detect(), {});
    assert.match(log.join('\n'), /padrão/);
    writeFileSync(join(root, file), exact);
    assert.deepEqual(detect(), {});
    writeFileSync(join(root, file), range);
    assert.deepEqual(detect(), fallback);
    writeFileSync(join(root, file), malformed);
    assert.deepEqual(detect(), fallback);
    assert.match(log.join('\n'), /Aviso/);
  });
}

for (const [type, file, exact, range, malformed, expected] of supplemented) {
  test(`${type} complementa a versão nativa e avisa sobre intervalos e valores inválidos`, (t) => {
    const root = fixture(t);
    const log = [];
    const detect = () => detectVersions(root, type, (line) => log.push(line));
    assert.deepEqual(detect(), {});
    assert.match(log.pop(), /padrão/);
    writeFileSync(join(root, file), exact);
    assert.deepEqual(detect(), expected);
    for (const invalid of [range, malformed]) {
      log.length = 0;
      writeFileSync(join(root, file), invalid);
      assert.deepEqual(detect(), {});
      assert.match(log.join('\n'), /Aviso/);
    }
  });
}

test('Maven resolve propriedades locais e Gradle Groovy/Kotlin prioriza a toolchain', (t) => {
  const maven = fixture(t, {
    'pom.xml': '<properties><java.version>${release}</java.version><release>17</release><maven.compiler.release>21</maven.compiler.release></properties>',
  });
  assert.deepEqual(detectVersions(maven, 'JAVA', () => {}), { BP_JVM_VERSION: '17' });
  for (const [file, toolchain] of [
    ['build.gradle', 'languageVersion = JavaLanguageVersion.of(21)'],
    ['build.gradle.kts', 'languageVersion.set(JavaLanguageVersion.of(21))'],
  ]) {
    const root = fixture(t, { [file]: `java { toolchain { ${toolchain} } sourceCompatibility = JavaVersion.VERSION_17 }` });
    assert.deepEqual(detectVersions(root, 'JAVA', () => {}), { BP_JVM_VERSION: '21' });
  }
  const gradle = fixture(t, { 'build.gradle': 'sourceCompatibility = "17"' });
  assert.deepEqual(detectVersions(gradle, 'JAVA', () => {}), { BP_JVM_VERSION: '17' });
});

test('AUTO reúne overrides de versão, sem selecionar buildpack', (t) => {
  const root = fixture(t, {
    '.python-version': '3.12',
    'runtime.txt': 'python-3.11.0',
    Pipfile: '[requires]\npython_version = "3.10"',
    '.ruby-version': '3.4.1',
    Gemfile: "ruby '3.3.1'",
    'pom.xml': '<properties><maven.compiler.release>17</maven.compiler.release></properties>',
    'app.csproj': '<TargetFramework>net8.0</TargetFramework>',
    'global.json': '{"sdk":{"version":"8.0.424"}}',
  });
  assert.deepEqual(detectVersions(root, 'AUTO', () => {}), {
    BP_JVM_VERSION: '17', BP_CPYTHON_VERSION: '3.12.*', BP_MRI_VERSION: '3.4.1',
  });
});

const validInputs = {
  INPUT_OWNER: 'felipereis13', INPUT_REPO: 'repo', INPUT_REF: 'main', INPUT_TIPO: 'NODE',
  INPUT_INSTALLATION_ID: '1', INPUT_IMAGEM: 'repo', INPUT_TAG: 'Deploy_01', GHCR_NAMESPACE: 'felipereis13',
};

test('valida fronteiras de ref, caminhos, argumentos, instalação e endereço de publicação', () => {
  assert.equal(validateInputs(validInputs).image, 'ghcr.io/felipereis13/repo:Deploy_01');
  for (const [field, value] of [
    ['INPUT_OWNER', 'a,b'], ['INPUT_REPO', '..'], ['INPUT_REF', 'main..topic'],
    ['INPUT_REF', 'refs/pull/1/head'], ['INPUT_TIPO', 'node'], ['INPUT_INSTALLATION_ID', '0'],
    ['INPUT_IMAGEM', 'outro/repo'], ['INPUT_TAG', 'tag\nsecond=1'], ['INPUT_PASTA_RAIZ', 'apps/../api'],
    ['GHCR_NAMESPACE', 'FelipeReis13'], ['GHCR_NAMESPACE', ''],
    ['INPUT_COMANDO_DE_INICIO', 'npm start; echo secret'],
  ]) assert.throws(() => validateInputs({ ...validInputs, [field]: value }));
  assert.deepEqual(startupTokens('node index.js --port=$PORT'), ['node', 'index.js', '--port=$PORT']);
  assert.throws(() => startupTokens('node index.js --port=$PORT --other=$PORT'));
});

test('prepara somente a raiz escolhida e gera Procfile no contexto sem copiar .env ou metadados Git', (t) => {
  const clone = fixture(t, {
    'apps/node/.git/config': 'private', 'apps/node/.env.production': 'private', 'apps/node/Procfile': 'web: original',
    'apps/node/package.json': '{"scripts":{"start":"node app.js"}}', 'outside.js': '',
  });
  const state = prepareContext(clone, fixture(t), {
    tipo: 'NODE', pastaRaiz: 'apps/node', comandoDeInicio: 'node app.js --port=$PORT',
  });
  const files = readdirSync(state.context);
  const launcher = files.find((file) => file.startsWith('.terabits-start-'));
  assert.deepEqual(files.sort(), [launcher, 'Procfile', 'package.json'].sort());
  assert.equal(readFileSync(join(state.context, launcher, 'start.sh'), 'utf8'),
    "#!/bin/sh\nexec 'node' 'app.js' '--port='\"${PORT}\"\n");
  assert.match(readFileSync(join(state.context, 'Procfile'), 'utf8'), /^web: \/bin\/sh /);
  assert.equal(readFileSync(join(clone, 'apps/node/Procfile'), 'utf8'), 'web: original');
});

test('rejeita symlink para fora da pasta raiz', (t) => {
  const clone = fixture(t, { 'src/index.js': '' });
  const outside = fixture(t);
  symlinkSync(outside, join(clone, 'src/outside'), 'junction');
  assert.throws(() => prepareContext(clone, fixture(t), { tipo: 'NODE', pastaRaiz: 'src' }), /fora/);
});

test('STATIC de arquivos prontos usa nginx sem pedir build Node', (t) => {
  const clone = fixture(t, { 'public/index.html': '<h1>Terabits</h1>' });
  const state = prepareContext(clone, fixture(t), { tipo: 'STATIC', pastaRaiz: '', pastaDeSaida: 'public' });
  assert.deepEqual(state.settings, { BP_WEB_SERVER: 'nginx', BP_WEB_SERVER_ROOT: 'public' });
});

test('ignora dicas Node malformadas somente no contexto do build', (t) => {
  const clone = fixture(t, {
    'package.json': '{"engines":{"node":{}}}', '.nvmrc': 'lts/*', '.node-version': 'invalid',
  });
  const state = prepareContext(clone, fixture(t), { tipo: 'NODE', pastaRaiz: '' });
  assert.deepEqual(JSON.parse(readFileSync(join(state.context, 'package.json'), 'utf8')), { engines: {} });
  assert.deepEqual(readdirSync(state.context).sort(), ['.nvmrc', 'package.json']);
  assert.equal(readFileSync(join(clone, '.node-version'), 'utf8'), 'invalid');
});
