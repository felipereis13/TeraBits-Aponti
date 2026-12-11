import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const output = join(process.env.RUNNER_TEMP, 'terabits-disk.jsonl');
const stop = `${output}.stop`;
const command = process.argv[2];

function filesystems() {
  const dockerRoot = execFileSync('docker', ['info', '--format', '{{.DockerRootDir}}'], { encoding: 'utf8' }).trim();
  return [process.env.GITHUB_WORKSPACE, process.env.RUNNER_TEMP, dockerRoot, '/var/lib/containerd']
    .filter((path) => path && existsSync(path));
}

function sample(paths) {
  const report = execFileSync('df', ['-B1', '--output=target,used,avail', '--', ...paths], { encoding: 'utf8' });
  const mounts = {};
  for (const line of report.trimEnd().split('\n').slice(1)) {
    const [, mount, used, free] = /^(.*?)\s+(\d+)\s+(\d+)\s*$/.exec(line);
    mounts[mount.trim()] = { used: Number(used), free: Number(free) };
  }
  appendFileSync(output, JSON.stringify(mounts) + '\n');
}

if (command === 'start') {
  const paths = filesystems();
  writeFileSync(output, '', { flag: 'wx' });
  sample(paths);
  const monitor = spawn(process.execPath, [fileURLToPath(import.meta.url), 'watch', ...paths],
    { detached: true, stdio: 'ignore' });
  monitor.unref();
} else if (command === 'watch') {
  const timer = setInterval(() => {
    if (existsSync(stop)) {
      clearInterval(timer);
      return;
    }
    sample(process.argv.slice(3));
  }, 2000);
} else if (command === 'finish' && existsSync(output)) {
  writeFileSync(stop, '');
  sample(filesystems());
  const samples = readFileSync(output, 'utf8').trim().split('\n').map(JSON.parse);
  const first = samples[0];
  const last = samples.at(-1);
  const gib = (bytes) => bytes === undefined ? 'não verificado' : (bytes / 1024 ** 3).toFixed(2);
  const table = [
    '| Volume | Livre inicial (GiB) | Livre final (GiB) | Mínimo livre (GiB) | Pico usado (GiB) |',
    '| --- | ---: | ---: | ---: | ---: |',
  ];
  let lowDisk = false;
  for (const mount of Object.keys({ ...first, ...last })) {
    const measurements = samples.map((item) => item[mount]).filter(Boolean);
    const min = Math.min(...measurements.map((item) => item.free));
    const peak = Math.max(...measurements.map((item) => item.used));
    if (min < 2 * 1024 ** 3) lowDisk = true;
    table.push(`| ${mount} | ${gib(first[mount]?.free)} | ${gib(last[mount]?.free)} | ${gib(min)} | ${gib(peak)} |`);
  }
  const report = `### Disco do runner (amostragem a cada 2 s)\n\n${table.join('\n')}\n`;
  console.log(report);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  if (lowDisk) console.log('::warning::O runner ficou abaixo de 2 GiB livres durante o job.');
}
