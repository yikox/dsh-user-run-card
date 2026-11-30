import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const packageName = 'dsh-user-run-card';
const registry = 'https://registry.npmjs.org/';
const registryFlag = '--registry=' + registry;
const manifestPath = new URL('../package.json', import.meta.url);
const usage = 'npm run release | npm run release -- --dry-run | npm run release -- --verify [版本号]';
const verificationTime = 4 * 60 * 1000;

function versionParts(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u.test(version)) {
    throw new Error('只支持正式版本号 x.y.z。');
  }
  const parts = version.split('.').map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error('版本号超出范围。');
  return parts;
}

function compare(a, b) {
  const [a0, a1, a2] = versionParts(a);
  const [b0, b1, b2] = versionParts(b);
  return a0 - b0 || a1 - b1 || a2 - b2;
}

function nextPatch(version) {
  const parts = versionParts(version);
  parts[2]++;
  const next = parts.join('.');
  versionParts(next);
  return next;
}

function npm(args, capture = false) {
  const cli = process.env.npm_execpath;
  if (!cli || basename(cli) !== 'npm-cli.js') throw new Error('请用 npm run release 启动。');
  const child = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
  });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error('npm ' + args[0] + ' 未成功（' + (child.signal ?? child.status) + '）。');
  return child.stdout;
}

async function request(path, allowMissing = false) {
  const url = new URL(path, registry);
  url.searchParams.set('_check', String(Date.now()));
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'cache-control': 'no-cache' } });
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) throw new Error('npm 注册表返回 HTTP ' + response.status + '（' + path + '）。');
  return response;
}

async function latest() {
  const tags = await (await request('-/package/' + packageName + '/dist-tags')).json();
  versionParts(tags.latest);
  return tags.latest;
}

async function versionInfo(version) {
  const response = await request(packageName + '/' + version, true);
  return response ? response.json() : null;
}

function checkArchive(version) {
  const [pack] = JSON.parse(npm(['pack', '--dry-run', '--json', '--ignore-scripts'], true));
  if (pack?.name !== packageName || pack.version !== version || typeof pack.integrity !== 'string'
    || !pack.integrity.startsWith('sha512-') || !Array.isArray(pack.files)) throw new Error('npm 预检未返回有效的安装包清单。');
  const files = new Set(pack.files.map(entry => entry.path));
  const expected = ['package.json', 'README.md', 'client.js', 'cordis.patch.yml', 'src/host.mjs', 'skills/user-run-card/SKILL.md'];
  const allowed = /^(?:package\.json|README\.md|LICENSE(?:\.md)?|client\.js|cordis\.patch\.yml|src\/[\w.-]+\.mjs|skills\/[\w-]+\/SKILL\.md)$/u;
  if (expected.some(file => !files.has(file)) || [...files].some(file => !allowed.test(file))) {
    throw new Error('安装包文件范围有变化，未发布。请先检查 npm 预检清单：' + [...files].join(', '));
  }
  console.log('安装包清单通过（' + files.size + ' 个文件），未生成本地 tgz。');
  return pack.integrity;
}

async function verify(version, expectedIntegrity) {
  const deadline = Date.now() + verificationTime;
  console.log('核对 npm 上的 ' + version + '（同步最多等待 4 分钟）…');
  while (Date.now() < deadline) {
    const [tag, info] = await Promise.all([latest(), versionInfo(version)]);
    if (compare(tag, version) > 0) throw new Error('latest 已是 ' + tag + '，不会修改标签。');
    if (tag === version && info) {
      const tarball = packageName + '/-/' + packageName + '-' + version + '.tgz';
      const digest = info.dist?.integrity;
      if (info.name !== packageName || info.version !== version || info.dist?.tarball !== registry + tarball
        || typeof digest !== 'string' || !digest.startsWith('sha512-') || (expectedIntegrity && digest !== expectedIntegrity)) {
        throw new Error('公开包元数据和预期不符，请检查 npm，勿重复发布。');
      }
      const archive = await request(tarball, true);
      if (archive) {
        const bytes = Buffer.from(await archive.arrayBuffer());
        const actual = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
        if (actual !== digest) throw new Error('下载内容的 SHA-512 与 npm 记录不一致。');
        console.log('已确认 ' + packageName + '@' + version + '，latest 与公开下载校验通过。');
        console.log('https://www.npmjs.com/package/' + packageName + '/v/' + version);
        return;
      }
    }
    await wait(Math.max(0, Math.min(12000, deadline - Date.now())));
  }
  throw new Error('在等待时限内未确认 latest 和公开下载。');
}

async function main([mode, specified, ...rest]) {
  if ((mode !== undefined && !['--help', '--dry-run', '--verify'].includes(mode))
    || (specified !== undefined && mode !== '--verify') || rest.length) throw new Error('用法：' + usage);
  if (mode === '--help') { console.log(usage); return; }

  const before = await readFile(manifestPath, 'utf8');
  const manifest = JSON.parse(before);
  if (manifest.name !== packageName || manifest.private === true) throw new Error('当前目录不是可公开发布的 ' + packageName + ' 项目。');
  versionParts(manifest.version);
  if (mode === '--verify') {
    const version = specified ?? manifest.version;
    versionParts(version);
    await verify(version);
    return;
  }
  const dry = mode === '--dry-run';
  if (!dry && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    throw new Error('请在真实终端运行 npm run release，npm 双重验证需要交互。');
  }
  const tag = await latest();
  const order = compare(manifest.version, tag);
  if (order < 0) throw new Error('本地版本 ' + manifest.version + ' 落后于 latest ' + tag + '，请先同步源码。');
  const target = order === 0 ? nextPatch(tag) : manifest.version;
  const verifyCommand = 'npm run release -- --verify ' + target;
  if (await versionInfo(target)) throw new Error(target + ' 已在 npm 上；请先运行 ' + verifyCommand + '。');

  console.log((dry ? '试运行：' : '准备发布：') + packageName + '@' + target + ' → latest');
  npm(['test']);
  if (await readFile(manifestPath, 'utf8') !== before) throw new Error('测试期间清单被修改，已停止发布。');
  if (dry) {
    checkArchive(manifest.version);
    console.log('预检通过。没有改版本、发布或生成本地安装包。');
    return;
  }
  npm(['whoami', registryFlag]);
  if (target !== manifest.version) npm(['version', target, '--no-git-tag-version', '--ignore-scripts']);
  const integrity = checkArchive(target);
  if (compare(await latest(), target) >= 0 || await versionInfo(target)) {
    throw new Error('发布前 npm 版本发生变化；请运行 ' + verifyCommand + '。');
  }

  try {
    npm(['publish', '.', '--tag', 'latest', '--access', 'public', registryFlag, '--ignore-scripts']);
    await verify(target, integrity);
  } catch (error) {
    throw new Error(error.message + '\n已保留本地版本 ' + target + '。不要直接重跑发布；先运行 ' + verifyCommand + '。');
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error('发布流程未完成：' + error.message);
  process.exitCode = 1;
});
