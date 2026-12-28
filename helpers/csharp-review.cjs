#!/usr/bin/env node
'use strict';

/*
 * csharp-review.cjs — конвейер проверки C#-кода.
 *
 * Порядок шагов (менять нельзя):
 *   1. dotnet restore
 *   2. dotnet build --no-incremental -p:RunAnalyzers=false  (только компилятор, CSxxxx; гейт по ошибкам)
 *   3. dotnet format analyzers  (автофиксы StyleCop/Roslynator; исключены опасные FixAll)
 *   4. SARIF-скан анализаторов (SonarAnalyzer.CSharp + .NET CA): безопасность
 *   5. .NET CA / SYSLIB: надёжность и производительность
 *   6. dotnet format whitespace --verify-no-changes (форматирование — последним)
 *   7. тесты (--test-cmd или dotnet test --no-build)
 *
 * Запуск:
 *   multitool-node --skill csharp-code-review csharp-review.cjs <path> [options]
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');
const crypto = require('crypto');

const ANALYZERS = [
  { id: 'StyleCop.Analyzers', version: '1.3.180' },
  { id: 'Roslynator.Analyzers', version: '5.1.1' },
  { id: 'SonarAnalyzer.CSharp', version: '10.38.0.16364' },
];

// S1172: FixAll удаляет параметр из объявления, но не обновляет вызовы -> CS1501.
const DEFAULT_AUTOFIX_EXCLUDED = ['S1172'];

// Каталоги, которые не копируются/не сканируются и не считаются исходниками.
const EXCLUDED_DIRS = new Set([
  '.git', 'bin', 'obj', '.vs', 'node_modules', '.work', '.ragraf',
  'artifacts', '.csharp-review', '.idea', 'packages', 'publish', 'publish-debug',
]);

const INCLUDE_ASSETS = 'runtime; build; native; contentfiles; analyzers; buildtransitive';

// ------------------------------------------------------------------ utils

function log(msg) {
  process.stdout.write(msg + '\n');
}

function die(msg, code) {
  process.stderr.write('ОШИБКА: ' + msg + '\n');
  process.exit(code || 2);
}

function fmtSec(sec) {
  if (sec < 60) return sec.toFixed(1) + ' с';
  return Math.floor(sec / 60) + ' мин ' + Math.round(sec % 60) + ' с';
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function realPath(p) {
  try { return fs.realpathSync.native(p); } catch { return path.resolve(p); }
}

function isInside(rootDir, file) {
  const rel = path.relative(realPath(rootDir), realPath(file));
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep));
}

function relativeInside(rootDir, file) {
  if (!rootDir || !file) return file;
  try {
    const abs = path.isAbsolute(file) ? file : path.resolve(rootDir, file);
    const rel = path.relative(realPath(rootDir), realPath(abs));
    if (rel !== '..' && !rel.startsWith('..' + path.sep)) return rel;
  } catch { /* ignore */ }
  return file;
}

function hashFile(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// ------------------------------------------------------------------ args

function usage() {
  return [
    'csharp-review — конвейер проверки C#-кода (Roslyn / StyleCop / Roslynator / SonarAnalyzer / dotnet format)',
    '',
    'Использование:',
    '  multitool-node --skill csharp-code-review csharp-review.cjs <path> [options]',
    '',
    '  <path>                 каталог проекта, .sln/.slnx или .csproj (по умолчанию текущий каталог)',
    '',
    'Опции:',
    '  --out <dir>            каталог отчёта (по умолчанию <project>/.csharp-review)',
    '  --configuration <c>    Release (по умолчанию) | Debug',
    '  --dotnet <exe>         путь к dotnet (по умолчанию ищется по PATH/DOTNET_ROOT с учётом global.json)',
    '  --in-place             работать в самом проекте (автофиксы изменят файлы!), не копировать',
    '  --keep-copy            не удалять временную копию после прогона',
    '  --no-autofix           не запускать dotnet format analyzers (только отчёт)',
    '  --exclude-diagnostics <ids>  ID, исключённые из автофиксов (через запятую/пробел; по умолчанию S1172)',
    '  --suppress <ids>       ID, подавленные в рабочей копии (.editorconfig: severity = none)',
    '  --no-detect-style      отключить автоподавление правил, конфликтующих с конвенциями проекта',
    '  --warn-as-error        считать предупреждения компилятора ошибками (по умолчанию гейт только по CS-ошибкам)',
    '  --analysis-mode <m>    AnalysisMode для CA-правил (Default | Recommended | All)',
    '  --test-cmd <cmd>       команда тестов проекта (выполняется в каталоге проекта)',
    '  --skip-tests           пропустить шаг 7',
    '  --timeout-min <N>      таймаут одной команды в минутах (по умолчанию 45)',
    '  --json                 в конце напечатать полный JSON-отчёт',
    '  --version              показать закреплённые версии анализаторов',
    '  --help                 эта справка',
  ].join('\n');
}

function parseArgs(argv) {
  const o = {
    target: null,
    out: null,
    configuration: 'Release',
    dotnet: null,
    inPlace: false,
    keepCopy: false,
    noAutofix: false,
    exclude: null,
    suppress: [],
    noDetectStyle: false,
    warnAsError: false,
    analysisMode: null,
    testCmd: null,
    skipTests: false,
    timeoutMin: 45,
    json: false,
    help: false,
    version: false,
  };
  const splitIds = (v) => String(v).split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf('=');
    const key = a.startsWith('--') && eq > 0 ? a.slice(0, eq) : a;
    const inlineVal = a.startsWith('--') && eq > 0 ? a.slice(eq + 1) : null;
    const needVal = () => {
      if (inlineVal !== null) return inlineVal;
      if (i + 1 >= argv.length) die('для ' + key + ' нужно значение');
      return argv[++i];
    };
    switch (key) {
      case '--help': case '-h': o.help = true; break;
      case '--version': o.version = true; break;
      case '--out': o.out = needVal(); break;
      case '--configuration': case '-c': o.configuration = needVal(); break;
      case '--dotnet': o.dotnet = needVal(); break;
      case '--in-place': o.inPlace = true; break;
      case '--keep-copy': o.keepCopy = true; break;
      case '--no-autofix': o.noAutofix = true; break;
      case '--exclude-diagnostics':
        o.exclude = (o.exclude || []).concat(splitIds(needVal()));
        break;
      case '--suppress': o.suppress = o.suppress.concat(splitIds(needVal())); break;
      case '--no-detect-style': o.noDetectStyle = true; break;
      case '--warn-as-error': o.warnAsError = true; break;
      case '--analysis-mode': o.analysisMode = needVal(); break;
      case '--test-cmd': o.testCmd = needVal(); break;
      case '--skip-tests': o.skipTests = true; break;
      case '--timeout-min': o.timeoutMin = Number(needVal()) || 45; break;
      case '--json': o.json = true; break;
      default:
        if (a.startsWith('-')) die('неизвестная опция: ' + a);
        if (!o.target) o.target = a;
        else die('лишний аргумент: ' + a);
    }
  }
  if (!o.exclude) o.exclude = DEFAULT_AUTOFIX_EXCLUDED.slice();
  if (!['Release', 'Debug'].includes(o.configuration)) die('--configuration: только Release или Debug');
  return o;
}

// ------------------------------------------------------------------ process

function run(exe, args, opts) {
  opts = opts || {};
  const timeoutMs = opts.timeoutMs || (opts.timeoutMin || 45) * 60 * 1000;
  const started = Date.now();
  const res = cp.spawnSync(exe, args, {
    cwd: opts.cwd,
    env: opts.env || process.env,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    timeout: timeoutMs,
    windowsHide: true,
    shell: !!opts.shell,
  });
  const seconds = (Date.now() - started) / 1000;
  const stdout = res.stdout || '';
  const stderr = res.stderr || '';
  let code = res.status;
  let timedOut = false;
  if (res.error) {
    if (res.error.code === 'ETIMEDOUT') { timedOut = true; code = 124; }
    else if (res.error.code === 'ENOENT') { code = 127; }
    else if (code === null) code = 1;
  }
  if (code === null) code = 1;
  return {
    code,
    stdout,
    stderr,
    output: (stdout + (stdout && stderr ? '\n' : '') + stderr).trim(),
    seconds,
    timedOut,
    error: res.error ? res.error.message : '',
  };
}

function tailLines(text, n) {
  return String(text || '').split(/\r?\n/).filter((l) => l.trim()).slice(-n).join('\n');
}

// ------------------------------------------------------------------ target

// Ищет вложенные .sln/.slnx/.csproj в репозитории без корневого решения.
// Каталоги сборки и публикации пропускаются: там лежат готовые артефакты, а не исходники.
function findNestedTargets(rootDir, exts, maxDepth) {
  const stack = [{ dir: rootDir, depth: 0 }];
  const found = [];
  while (stack.length) {
    const { dir, depth } = stack.pop();
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (e.isFile() && exts.some((x) => e.name.toLowerCase().endsWith(x))) {
        found.push(path.relative(rootDir, path.join(dir, e.name)));
      }
    }
    if (depth >= maxDepth) continue;
    for (const e of ents) {
      if (e.isDirectory() && !EXCLUDED_DIRS.has(e.name)) {
        stack.push({ dir: path.join(dir, e.name), depth: depth + 1 });
      }
    }
  }
  return found.sort((a, b) => a.localeCompare(b));
}

function resolveTarget(input) {
  let p = path.resolve(input || process.cwd());
  if (!fs.existsSync(p)) die('путь не найден: ' + p, 2);
  const st = fs.statSync(p);
  let rootDir;
  let relTarget;

  if (st.isFile()) {
    if (!/\.(sln|slnx|csproj)$/i.test(p)) die('ожидался .sln, .slnx или .csproj: ' + p, 2);
    // Для .csproj ищем объемлющее решение, чтобы копировать весь репозиторий.
    let root = path.dirname(p);
    if (/\.csproj$/i.test(p)) {
      let d = path.dirname(p);
      for (let i = 0; i < 5; i++) {
        let entries = [];
        try { entries = fs.readdirSync(d); } catch { break; }
        const sln = entries.find((e) => /\.(slnx|sln)$/i.test(e));
        if (sln) { root = d; break; }
        const parent = path.dirname(d);
        if (parent === d) break;
        d = parent;
      }
    }
    rootDir = root;
    relTarget = path.relative(rootDir, p);
  } else {
    rootDir = p;
    const entries = fs.readdirSync(p).filter((e) => !EXCLUDED_DIRS.has(e));
    const pick = (re) => entries.filter((e) => re.test(e)).sort((a, b) => a.localeCompare(b))[0];
    relTarget = pick(/\.slnx$/i) || pick(/\.sln$/i) || pick(/\.csproj$/i);
    if (!relTarget) {
      // Решение может лежать не в корне (например, дерево из нескольких проектов без .sln).
      const nestedSolutions = findNestedTargets(p, ['.slnx', '.sln'], 5);
      if (nestedSolutions.length) {
        relTarget = nestedSolutions[0];
      } else {
        const nestedProjects = findNestedTargets(p, ['.csproj'], 5);
        if (nestedProjects.length) {
          // Тестовый проект тянет за собой основной; для такого дерева это лучший вход.
          const tests = nestedProjects.filter((r) => /(^|[\\/])[^\\/]*tests?[^\\/]*\.csproj$/i.test(r));
          relTarget = (tests.length ? tests : nestedProjects)[0];
        }
      }
    }
    if (!relTarget) die(`в каталоге ${p} нет .slnx/.sln/.csproj — передайте файл решения или проекта`, 2);
    if (!fs.existsSync(path.join(rootDir, relTarget))) {
      die(`не найден проект/решение: ${path.join(rootDir, relTarget)}`, 2);
    }
  }
  return { inputPath: p, rootDir, relTarget, targetFile: path.join(rootDir, relTarget), projectName: path.basename(rootDir) };
}

// ------------------------------------------------------------------ dotnet

function findOnPath(exeName) {
  const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
  const r = run(cmd, [exeName], { timeoutMs: 15000 });
  if (r.code !== 0) return null;
  const first = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
  return first || null;
}

function listSdks(exe) {
  const r = run(exe, ['--list-sdks'], { timeoutMs: 30000 });
  if (r.code !== 0) return [];
  const out = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+\[(.+)\]$/);
    if (m) out.push({ version: m[1], dir: m[2] });
  }
  return out;
}

function requiredSdk(rootDir) {
  let d = rootDir;
  for (let i = 0; i < 6; i++) {
    const g = path.join(d, 'global.json');
    if (fs.existsSync(g)) {
      try {
        const j = JSON.parse(fs.readFileSync(g, 'utf8'));
        if (j && j.sdk && j.sdk.version) return { version: String(j.sdk.version), file: g };
      } catch { /* ignore */ }
      break;
    }
    const parent = path.dirname(d);
    if (parent === d) break;
    d = parent;
  }
  return null;
}

function sdkSatisfies(sdks, req) {
  if (!req) return sdks.length > 0;
  const parts = req.version.split('.');
  const prefix = parts.slice(0, 2).join('.') + '.';
  return sdks.some((s) => s.version.startsWith(prefix) || s.version === req.version);
}

function resolveDotnet(rootDir, explicit) {
  const req = requiredSdk(rootDir);
  const candidates = [];
  const add = (p) => { if (p && !candidates.includes(p)) candidates.push(p); };
  if (explicit) add(path.resolve(explicit));
  if (process.env.CSHARP_REVIEW_DOTNET) add(path.resolve(process.env.CSHARP_REVIEW_DOTNET));
  if (process.env.DOTNET_ROOT) {
    add(path.join(process.env.DOTNET_ROOT, process.platform === 'win32' ? 'dotnet.exe' : 'dotnet'));
  }
  add(findOnPath(process.platform === 'win32' ? 'dotnet.exe' : 'dotnet'));
  add(process.platform === 'win32' ? 'dotnet.exe' : 'dotnet');
  const fallback = process.platform === 'win32' ? 'C:\\Program Files\\dotnet\\dotnet.exe' : '/usr/share/dotnet/dotnet';
  add(fallback);

  let firstWithSdks = null;
  const report = [];
  for (const c of candidates) {
    if (path.isAbsolute(c) && !fs.existsSync(c)) continue;
    let sdks = [];
    try { sdks = listSdks(c); } catch { /* ignore */ }
    if (!sdks.length) continue;
    const info = { exe: c, sdks, required: req, version: null };
    report.push(`${c}: ${sdks.map((s) => s.version).join(', ')}`);
    if (sdkSatisfies(sdks, req)) {
      const v = run(c, ['--version'], { cwd: rootDir, timeoutMs: 30000 });
      info.version = (v.stdout || '').trim();
      return info;
    }
    if (!firstWithSdks) firstWithSdks = info;
  }

  if (firstWithSdks) {
    if (req) {
      die(
        `Нужен .NET SDK ${req.version} (из ${req.file}), но подходящего не найдено.\n` +
        'Найдено:\n  ' + report.join('\n  ') + '\n' +
        'Передайте путь к нужному dotnet через --dotnet <exe> (или переменную CSHARP_REVIEW_DOTNET).'
      );
    }
    const v = run(firstWithSdks.exe, ['--version'], { cwd: rootDir, timeoutMs: 30000 });
    firstWithSdks.version = (v.stdout || '').trim();
    return firstWithSdks;
  }
  die('dotnet не найден. Установите .NET SDK или передайте --dotnet <путь к dotnet.exe>.');
}

function makeEnv(dotnetExe, wrapperProps) {
  const env = Object.assign({}, process.env);
  const home = env.USERPROFILE || env.HOME || os.homedir();
  if (!env.APPDATA) env.APPDATA = path.join(home, 'AppData', 'Roaming');
  if (!env.LOCALAPPDATA) env.LOCALAPPDATA = path.join(home, 'AppData', 'Local');
  if (!env.HOME) env.HOME = home;
  env.DOTNET_ROOT = path.dirname(dotnetExe);
  env.DOTNET_MULTILEVEL_LOOKUP = '0';
  env.DOTNET_NOLOGO = '1';
  env.DOTNET_CLI_TELEMETRY_OPTOUT = '1';
  env.DOTNET_SKIP_FIRST_TIME_EXPERIENCE = '1';
  if (wrapperProps) env.DirectoryBuildPropsPath = wrapperProps;
  return env;
}

// ------------------------------------------------------------------ files

function copyTree(src, dest) {
  mkdirp(dest);
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (s) => {
      const rel = path.relative(src, s);
      if (!rel) return true;
      const segs = rel.split(path.sep);
      return !segs.some((seg) => EXCLUDED_DIRS.has(seg));
    },
  });
}

function walkFiles(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const d = stack.pop();
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      // Пропускаем и каталоги, и файлы из списка (в git-worktree .git — это файл).
      if (EXCLUDED_DIRS.has(e.name)) continue;
      if (e.isDirectory()) {
        stack.push(path.join(d, e.name));
      } else if (e.isFile()) {
        out.push(path.join(d, e.name));
      }
    }
  }
  out.sort();
  return out;
}

function diffTrees(snapshotDir, workDir) {
  const changed = [];
  const snapFiles = walkFiles(snapshotDir).map((f) => path.relative(snapshotDir, f));
  const workFiles = walkFiles(workDir).map((f) => path.relative(workDir, f));
  const snapSet = new Set(snapFiles);
  const workSet = new Set(workFiles);
  for (const rel of workFiles) {
    if (rel === '.editorconfig') continue;
    if (!snapSet.has(rel)) { changed.push({ rel, status: 'added' }); continue; }
    const a = path.join(snapshotDir, rel);
    const b = path.join(workDir, rel);
    if (hashFile(a) !== hashFile(b)) changed.push({ rel, status: 'modified' });
  }
  for (const rel of snapFiles) {
    if (rel === '.editorconfig') continue;
    if (!workSet.has(rel)) changed.push({ rel, status: 'removed' });
  }
  changed.sort((x, y) => x.rel.localeCompare(y.rel));
  return changed;
}

function restoreFromSnapshot(snapshotDir, workDir) {
  for (const f of walkFiles(snapshotDir)) {
    const rel = path.relative(snapshotDir, f);
    if (rel === '.editorconfig') continue; // подавления остаются
    const target = path.join(workDir, rel);
    mkdirp(path.dirname(target));
    fs.copyFileSync(f, target);
  }
  for (const f of walkFiles(workDir)) {
    const rel = path.relative(workDir, f);
    if (rel === '.editorconfig') continue;
    if (!/\.(cs|csproj|props|targets|sln|slnx)$/i.test(rel)) continue;
    if (!fs.existsSync(path.join(snapshotDir, rel))) {
      try { fs.rmSync(f, { force: true }); } catch { /* ignore */ }
    }
  }
}

function detectCpm(workDir) {
  const candidates = [
    path.join(workDir, 'Directory.Packages.props'),
    path.join(workDir, 'Directory.Build.props'),
  ];
  for (const f of candidates) {
    if (!fs.existsSync(f)) continue;
    try {
      const t = fs.readFileSync(f, 'utf8');
      if (/<ManagePackageVersionsCentrally>\s*true\s*<\/ManagePackageVersionsCentrally>/i.test(t)) return true;
    } catch { /* ignore */ }
  }
  return false;
}

function writeWrapperProps(workDir, scratchDir) {
  const originalProps = path.join(workDir, 'Directory.Build.props');
  const cpm = detectCpm(workDir);
  const lines = [];
  lines.push('<Project>');
  if (fs.existsSync(originalProps)) {
    lines.push(`  <Import Project="${xmlEscape(originalProps)}" Condition="Exists('${xmlEscape(originalProps)}')" />`);
  }
  lines.push('  <PropertyGroup>');
  lines.push('    <AnalysisMode Condition="\'$(CSharpReviewAnalysisMode)\' != \'\'">$(CSharpReviewAnalysisMode)</AnalysisMode>');
  lines.push('    <EnforceCodeStyleInBuild>false</EnforceCodeStyleInBuild>');
  lines.push('  </PropertyGroup>');
  lines.push('  <ItemGroup>');
  for (const a of ANALYZERS) {
    if (cpm) {
      lines.push(`    <PackageVersion Include="${a.id}" Version="${a.version}" />`);
      lines.push(`    <PackageReference Include="${a.id}" PrivateAssets="all" IncludeAssets="${INCLUDE_ASSETS}" />`);
    } else {
      lines.push(`    <PackageReference Include="${a.id}" Version="${a.version}" PrivateAssets="all" IncludeAssets="${INCLUDE_ASSETS}" />`);
    }
  }
  lines.push('  </ItemGroup>');
  lines.push('  <PropertyGroup Condition="\'$(CSharpReviewSarifDir)\' != \'\'">');
  lines.push('    <ErrorLog>$(CSharpReviewSarifDir)\\$(MSBuildProjectName).sarif</ErrorLog>');
  lines.push('  </PropertyGroup>');
  lines.push('</Project>');
  lines.push('');
  const wrapperPath = path.join(scratchDir, 'csharp-review.props');
  fs.writeFileSync(wrapperPath, lines.join('\n'), 'utf8');
  return { wrapperPath, cpm };
}

// ------------------------------------------------------------------ style detection

function docsEnabled(workDir) {
  const files = walkFiles(workDir).filter((f) => /(\.props|\.targets|\.csproj)$/i.test(f));
  let value = false;
  for (const f of files) {
    if (path.relative(workDir, f).split(path.sep).length > 4) continue;
    let t = '';
    try { t = fs.readFileSync(f, 'utf8'); } catch { continue; }
    const m = t.match(/<GenerateDocumentationFile>\s*([^<\s]+)\s*<\/GenerateDocumentationFile>/i);
    if (m) value = /^true$/i.test(m[1]);
  }
  return value;
}

function saDocRuleIds() {
  const ids = ['SA0001'];
  for (let i = 1600; i <= 1651; i++) ids.push('SA' + i);
  return ids;
}

function detectStyleConventions(workDir) {
  const csFiles = walkFiles(workDir).filter(
    (f) => /\.cs$/i.test(f) && !/\.(g|designer)\.cs$/i.test(f) && !/[\\/]obj[\\/]/i.test(f)
  );
  const limit = Math.min(csFiles.length, 400);
  let scanned = 0, thisCount = 0, filesWithThis = 0, underFields = 0, plainFields = 0;
  let lowerFields = 0, upperFields = 0, underscoreFields = 0, lowerMembers = 0;
  let headers = 0, fileScopedNs = 0, multiTypeFiles = 0;

  for (let idx = 0; idx < limit; idx++) {
    let text;
    try { text = fs.readFileSync(csFiles[idx], 'utf8'); } catch { continue; }
    scanned++;
    const body = text.replace(/^\uFEFF/, '');
    const tc = (body.match(/\bthis\s*\./g) || []).length;
    thisCount += tc;
    if (tc > 0) filesWithThis++;

    const fieldRe = /^[ \t]*(?:public|private|protected|internal)\s+(?:(?:static|readonly|volatile|const|new)\s+)*(?:[\w<>\[\],.?]+\s+)+([_A-Za-z]\w*)\s*(?:=(?![=>])|;)/gm;
    let m;
    while ((m = fieldRe.exec(body))) {
      const name = m[1];
      if (name.startsWith('_')) underFields++; else plainFields++;
      if (/^[a-z]/.test(name)) lowerFields++; else upperFields++;
      if (name.includes('_')) underscoreFields++;
    }

    // Методы и свойства со строчной буквы: легаси-имена вроде connect()/myProperty.
    const memberRe = /^[ \t]*(?:public|private|protected|internal)\s+(?:(?:static|virtual|override|async|sealed|new|extern|unsafe|partial|abstract)\s+)*(?:[\w<>\[\],.?]+\s+)+([a-z]\w*)\s*(?:\(|\{|=>)/gm;
    while ((m = memberRe.exec(body))) {
      lowerMembers++;
    }

    const head = body.slice(0, 500);
    if (/^\s*(?:\/\/|\/\*)/.test(body) && /copyright/i.test(head)) headers++;
    if (/^\s*namespace\s+[\w.]+\s*;/m.test(body)) fileScopedNs++;
    const typeRe = /^[ \t]*(?:(?:public|internal|private|protected|sealed|static|abstract|partial|readonly|unsafe|file)\s+)*(?:class|record|struct|enum|interface)\s+\w+/gm;
    let types = 0;
    while (typeRe.exec(body)) { types++; if (types >= 2) break; }
    if (types >= 2) multiTypeFiles++;
  }

  const found = [];
  if (scanned >= 5 && filesWithThis / scanned < 0.15) {
    found.push({ ids: ['SA1101'], reason: `this. почти не используется (${filesWithThis} из ${scanned} файлов)` });
  }
  if (underFields > 0) {
    found.push({ ids: ['SA1309'], reason: `поля с ведущим _: ${underFields} (переименование ломает reflection)` });
  }
  if (underscoreFields >= 5) {
    found.push({ ids: ['SA1310'], reason: `полей с подчёркиванием: ${underscoreFields}` });
  }
  if (lowerMembers >= 5) {
    found.push({ ids: ['SA1300'], reason: `элементы со строчной буквы: ${lowerMembers}` });
  }
  if (lowerFields >= 5 && upperFields >= 5) {
    found.push({ ids: ['SA1306', 'SA1307'], reason: `смешанный регистр полей: lower=${lowerFields}, upper=${upperFields}` });
  }
  if (scanned >= 5 && headers / scanned < 0.15) {
    found.push({ ids: ['SA1633'], reason: `файловых заголовков почти нет (${headers} из ${scanned})` });
  }
  if (scanned >= 5 && fileScopedNs / scanned > 0.3) {
    found.push({ ids: ['SA1200'], reason: `file-scoped namespace в ${fileScopedNs} из ${scanned} файлов` });
  }
  if (scanned >= 5 && multiTypeFiles / scanned > 0.15) {
    found.push({ ids: ['SA1402', 'SA1649'], reason: `несколько типов в файле в ${multiTypeFiles} из ${scanned} файлов` });
  }
  if (!docsEnabled(workDir)) {
    found.push({ ids: saDocRuleIds(), reason: 'GenerateDocumentationFile не включён — XML-документация не проверяется' });
  }
  return found;
}

function applySuppressions(workDir, ids) {
  const uniq = Array.from(new Set(ids.map((s) => s.trim()).filter(Boolean)));
  if (!uniq.length) return [];
  const ecPath = path.join(workDir, '.editorconfig');
  let text = '';
  if (fs.existsSync(ecPath)) {
    try { text = fs.readFileSync(ecPath, 'utf8'); } catch { text = ''; }
  } else {
    text = 'root = true\n';
  }
  const toAdd = uniq.filter((id) => !new RegExp('dotnet_diagnostic\\.' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.severity', 'i').test(text));
  if (!toAdd.length) return [];
  const block = [
    '',
    '',
    '# csharp-code-review: подавление правил, конфликтующих с конвенциями проекта (рабочая копия)',
    '[*.cs]',
    ...toAdd.map((id) => `dotnet_diagnostic.${id}.severity = none`),
    '',
  ].join('\n');
  fs.writeFileSync(ecPath, text.replace(/\s*$/, '') + block, 'utf8');
  return toAdd;
}

// ------------------------------------------------------------------ diagnostics

function ruleFamily(id) {
  if (/^SA\d+/.test(id)) return 'StyleCop';
  if (/^RCS\d+/.test(id)) return 'Roslynator';
  if (/^S\d+/.test(id)) return 'Sonar';
  if (/^CA\d+/.test(id)) return '.NET CA';
  if (/^SYSLIB\d+/.test(id)) return 'SYSLIB';
  if (/^IDE\d+/.test(id)) return 'IDE style';
  if (/^CS\d+/.test(id)) return 'Compiler';
  return 'Other';
}

function isSecurity(d) {
  const cat = String(d.category || '').toLowerCase();
  if (/vulnerab|security/.test(cat)) return true;
  const tags = d.tags || [];
  if (tags.some((t) => /security|cwe/i.test(String(t)))) return true;
  if (/^CA(2100|2109|2153|2[3-9]\d\d|30\d\d|31[0-2]\d|21\d\d|5\d\d\d)$/.test(d.ruleId)) return true;
  return false;
}

function isReliabilityPerf(d) {
  if (isSecurity(d)) return false;
  const f = d.family;
  return f === '.NET CA' || f === 'SYSLIB';
}

function parseSarifDir(sarifDir, workDir) {
  const meta = new Map();
  const byKey = new Map();
  const realWorkDir = realPath(workDir);
  let files = [];
  try { files = fs.readdirSync(sarifDir).filter((f) => /\.sarif$/i.test(f)); } catch { /* ignore */ }
  for (const f of files) {
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(sarifDir, f), 'utf8')); } catch { continue; }
    const runs = Array.isArray(j.runs) ? j.runs : [];
    for (const runObj of runs) {
      let rules = runObj.rules || (runObj.tool && runObj.tool.driver && runObj.tool.driver.rules) || {};
      if (Array.isArray(rules)) {
        for (const r of rules) if (r && r.id) meta.set(r.id, r);
      } else if (rules && typeof rules === 'object') {
        for (const [id, r] of Object.entries(rules)) if (r && typeof r === 'object') meta.set(id, r);
      }
      const results = Array.isArray(runObj.results) ? runObj.results : [];
      for (const res of results) {
        const loc = (res.locations && res.locations[0]) || {};
        const rf = loc.resultFile || (loc.physicalLocation && loc.physicalLocation.artifactLocation) || {};
        let uri = rf.uri || '';
        const region = (loc.resultFile && loc.resultFile.region) ||
          (loc.physicalLocation && loc.physicalLocation.region) || {};
        let file = uri;
        if (/^file:\/\//i.test(uri)) {
          try { file = decodeURIComponent(uri.replace(/^file:\/\/\/?/i, '')); } catch { /* ignore */ }
        }
        file = file.replace(/\//g, path.sep);
        let rel;
        try {
          // workDir из os.tmpdir() может быть в короткой форме 8.3 (MVD~1.AMD), а SARIF/компилятор
          // печатают длинный путь — сравниваем реальные пути, иначе теряется каталог файла.
          const abs = path.isAbsolute(file) ? file : path.resolve(workDir, file);
          rel = path.relative(realWorkDir, realPath(abs));
        } catch { rel = file; }
        if (rel === '..' || rel.startsWith('..' + path.sep)) rel = path.basename(file);
        const ruleId = res.ruleId || (res.rule && res.rule.id) || '';
        const line = region.startLine || 0;
        const col = region.startColumn || 0;
        const key = `${rel}|${line}|${col}|${ruleId}`;
        if (byKey.has(key)) continue;
        const m = meta.get(ruleId) || {};
        const props = (m.properties && typeof m.properties === 'object') ? m.properties : {};
        let msg = '';
        if (typeof res.message === 'string') msg = res.message;
        else if (res.message && res.message.text) msg = res.message.text;
        byKey.set(key, {
          file: rel.replace(/\\/g, '/'),
          line,
          col,
          ruleId,
          severity: String(res.level || m.defaultLevel || 'warning'),
          message: String(msg).split(/\r?\n/)[0],
          category: props.category || '',
          tags: Array.isArray(props.tags) ? props.tags.map(String) : [],
          family: ruleFamily(ruleId),
          helpUri: m.helpUri || '',
        });
      }
    }
  }
  const all = Array.from(byKey.values());
  all.sort((a, b) => (a.file.localeCompare(b.file) || a.line - b.line || a.ruleId.localeCompare(b.ruleId)));
  return all;
}

function groupByRule(diags) {
  const map = new Map();
  for (const d of diags) {
    let g = map.get(d.ruleId);
    if (!g) {
      g = { ruleId: d.ruleId, category: d.category, family: d.family, severity: d.severity, helpUri: d.helpUri, count: 0, examples: [] };
      map.set(d.ruleId, g);
    }
    g.count++;
    if (g.examples.length < 8) g.examples.push(`${d.file}:${d.line} — ${d.message}`);
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId));
}

function parseCompilerDiagnostics(output, cwd) {
  const errors = new Map();
  const warnings = new Map();
  for (const raw of String(output).split(/\r?\n/)) {
    const m = raw.match(/^(.+?)\((\d+),(\d+)\): (error|warning) ([A-Z]+\d+): (.+?)(?: \[(.+)\])?$/);
    if (!m) continue;
    // Предупреждения MSBuild (MSBxxxx) — шум сборки, а не компилятора; ошибки оставляем все.
    if (m[4] !== 'error' && !/^CS\d+$/.test(m[5])) continue;
    let file = relativeInside(cwd, m[1]);
    file = file.replace(/\\/g, '/');
    const diag = { file, line: Number(m[2]), col: Number(m[3]), code: m[5], message: m[6], project: m[7] || '' };
    const key = `${file}|${diag.line}|${diag.code}|${diag.message}`;
    const map = m[4] === 'error' ? errors : warnings;
    if (!map.has(key)) map.set(key, diag);
  }
  return { errors: Array.from(errors.values()), warnings: Array.from(warnings.values()) };
}

// ------------------------------------------------------------------ build helpers

function scanBuild(dotnet, targetFile, cfg, env, cwd, sarifDir, timeoutMin) {
  fs.rmSync(sarifDir, { recursive: true, force: true });
  mkdirp(sarifDir);
  const args = ['build', targetFile, '-c', cfg, '--no-restore', '--no-incremental',
    `-p:CSharpReviewSarifDir=${sarifDir}`, '-v', 'quiet', '--nologo'];
  const res = run(dotnet, args, { cwd, env, timeoutMin });
  return { res, args, sarifDir };
}

function compilerGate(dotnet, targetFile, cfg, env, cwd, timeoutMin, warnAsError) {
  const args = ['build', targetFile, '-c', cfg, '--no-restore', '--no-incremental',
    '-p:RunAnalyzers=false', '-v', 'minimal', '--nologo'];
  if (warnAsError) args.push('-warnaserror');
  const res = run(dotnet, args, { cwd, env, timeoutMin });
  const parsed = parseCompilerDiagnostics(res.output, cwd);
  return { res, args, errors: parsed.errors, warnings: parsed.warnings, ok: res.code === 0, command: 'dotnet ' + args.join(' ') };
}

// dotnet format <project> обрабатывает только сам проект, не его ProjectReference.
// Поэтому для такого входа собираем ссылки рекурсивно и форматируем каждый проект в копии.
function collectProjectTargets(targetFile, workDir) {
  if (!/\.csproj$/i.test(targetFile)) return [targetFile];
  const out = [];
  const seen = new Set();
  const visit = (file) => {
    const abs = path.resolve(file);
    const key = abs.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    if (!fs.existsSync(abs) || !isInside(workDir, abs)) return;
    out.push(abs);
    let text = '';
    try { text = fs.readFileSync(abs, 'utf8'); } catch { return; }
    const re = /<ProjectReference\s+[^>]*Include="([^"]+)"/gi;
    let m;
    while ((m = re.exec(text))) {
      const ref = path.resolve(path.dirname(abs), m[1].replace(/\\/g, path.sep));
      if (/\.csproj$/i.test(ref)) visit(ref);
    }
  };
  visit(targetFile);
  return out;
}

// ------------------------------------------------------------------ patch

function makePatch(snapshotDir, workDir, changed, scratchDir, patchPath) {
  const meaningful = changed.filter((c) => /\.(cs|csproj|props|targets|sln|slnx|editorconfig)$/i.test(c.rel));
  if (!meaningful.length) return null;
  const g = run('git', ['--version'], { timeoutMs: 15000 });
  if (g.code !== 0) return null;
  const diffRoot = path.join(scratchDir, 'diff');
  const aDir = path.join(diffRoot, 'a');
  const bDir = path.join(diffRoot, 'b');
  fs.rmSync(diffRoot, { recursive: true, force: true });
  mkdirp(aDir);
  mkdirp(bDir);
  for (const rec of meaningful) {
    if (rec.status !== 'removed') {
      const from = path.join(snapshotDir, rec.rel);
      if (fs.existsSync(from)) {
        const dst = path.join(aDir, rec.rel);
        mkdirp(path.dirname(dst));
        fs.copyFileSync(from, dst);
      }
    }
    if (rec.status !== 'added') {
      const to = path.join(workDir, rec.rel);
      if (fs.existsSync(to)) {
        const dst = path.join(bDir, rec.rel);
        mkdirp(path.dirname(dst));
        fs.copyFileSync(to, dst);
      }
    }
  }
  const r = run('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--no-color',
    '--src-prefix=', '--dst-prefix=', 'a', 'b'], { cwd: diffRoot, timeoutMs: 180000 });
  if (r.stdout && r.stdout.includes('diff --git')) {
    fs.writeFileSync(patchPath, r.stdout, 'utf8');
    return patchPath;
  }
  return null;
}

// ------------------------------------------------------------------ tests

function detectStandardTests(workDir) {
  const projs = walkFiles(workDir).filter((f) => /\.csproj$/i.test(f));
  for (const p of projs) {
    let t = '';
    try { t = fs.readFileSync(p, 'utf8'); } catch { continue; }
    if (/Microsoft\.NET\.Test\.Sdk|<IsTestProject>\s*true/i.test(t)) return true;
    if (/Include="(xunit|NUnit|MSTest\.TestFramework|Microsoft\.VisualStudio\.TestPlatform)/i.test(t)) return true;
  }
  return false;
}

// ------------------------------------------------------------------ report rendering

function mdEscape(s) {
  return String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function renderGroupSection(groups, options) {
  const limit = (options && options.limit) || 300;
  if (!groups.length) return '_Замечаний нет._\n';
  const lines = [];
  lines.push('| Правило | Семейство | Категория | Кол-во |');
  lines.push('|---|---|---|---|');
  for (const g of groups.slice(0, limit)) {
    lines.push(`| ${g.ruleId} | ${mdEscape(g.family)} | ${mdEscape(g.category || '-')} | ${g.count} |`);
  }
  lines.push('');
  for (const g of groups.slice(0, limit)) {
    lines.push(`### ${g.ruleId} — ${mdEscape(g.category || g.family)} (${g.count})`);
    for (const ex of g.examples) lines.push(`- \`${ex}\``);
    if (g.count > g.examples.length) lines.push(`- … ещё ${g.count - g.examples.length}`);
    lines.push('');
  }
  return lines.join('\n');
}

function renderMarkdown(report) {
  const L = [];
  const r = report;
  L.push(`# Проверка C# кода — ${r.projectName}`);
  L.push('');
  L.push(`- Дата: ${r.generatedAt}`);
  L.push(`- Цель: \`${r.target}\``);
  L.push(`- Режим: ${r.mode === 'copy' ? 'копия (репозиторий не изменялся)' : 'in-place (изменения внесены в проект)'}${r.workingDir && r.mode === 'copy' ? `, рабочая копия: \`${r.workingDir}\`` : ''}`);
  L.push(`- Конфигурация: ${r.configuration}`);
  if (r.dotnet) L.push(`- .NET SDK: ${r.dotnet.version || '?'} (\`${r.dotnet.exe}\`)`);
  L.push(`- Анализаторы: ${ANALYZERS.map((a) => `${a.id} ${a.version}`).join(', ')}`);
  if (r.analysisMode) L.push(`- AnalysisMode: ${r.analysisMode}`);
  L.push('');
  L.push('## Последовательность шагов');
  L.push('');
  L.push('| # | Шаг | Команда | Результат | Время |');
  L.push('|---|---|---|---|---|');
  for (const s of r.steps) {
    const icon = s.status === 'ok' || s.status === 'fixed' ? 'OK' : s.status === 'skipped' ? '—' : s.status === 'warning' ? '!' : 'ОШИБКА';
    L.push(`| ${s.id} | ${mdEscape(s.title)} | \`${mdEscape(s.command)}\` | ${icon}${s.note ? ' ' + mdEscape(s.note) : ''} | ${s.seconds ? fmtSec(s.seconds) : '-'} |`);
  }
  L.push('');

  if (r.compiler && r.compiler.errors && r.compiler.errors.length) {
    L.push('## Ошибки компилятора — шаг 2 не пройден');
    L.push('');
    for (const e of r.compiler.errors.slice(0, 80)) L.push(`- \`${e.file}:${e.line}:${e.col}\` ${e.code}: ${e.message}`);
    if (r.compiler.errors.length > 80) L.push(`- … ещё ${r.compiler.errors.length - 80}`);
    L.push('');
    L.push('Дальнейшие шаги не выполнялись: анализаторы и форматирование работают поверх семантической модели Roslyn.');
    L.push('');
  } else {
    L.push('## Сводка');
    L.push('');
    if (r.autofix) {
      if (r.autofix.enabled) {
        L.push(`- Автофиксы (шаг 3): диагностик до ${r.autofix.before} → после ${r.autofix.after} (исчезло ${r.autofix.fixed}); файлов изменено: ${r.autofix.changedFiles.length}${r.autofix.rolledBack ? '; АВТОФИКСЫ ОТКАЧЕНЫ (ломали сборку)' : ''}`);
        if (r.autofix.excluded && r.autofix.excluded.length) L.push(`- Исключено из автофиксов: ${r.autofix.excluded.join(', ')}`);
      } else {
        L.push('- Автофиксы (шаг 3): отключены (--no-autofix)');
      }
    }
    L.push(`- Безопасность (шаг 4, ручной разбор): ${r.counts.security}`);
    L.push(`- Надёжность и производительность (шаг 5, CA/SYSLIB): ${r.counts.reliability}`);
    L.push(`- Стиль и code smells (осталось): ${r.counts.style}`);
    if (r.formatting) L.push(`- Форматирование (шаг 6): ${r.formatting.clean ? 'чисто' : 'НЕ чисто'}${r.formatting.applied ? ', применено' : ''}`);
    if (r.tests) L.push(`- Тесты (шаг 7): ${r.tests.status}${r.tests.command ? ' — `' + mdEscape(r.tests.command) + '`' : ''}`);
    L.push('');
    if (r.suppressed && r.suppressed.auto && r.suppressed.auto.length) {
      L.push('Подавлено в рабочей копии по конвенциям проекта:');
      for (const s of r.suppressed.auto) L.push(`- ${s.ids.slice(0, 6).join(', ')}${s.ids.length > 6 ? ` (+${s.ids.length - 6})` : ''} — ${s.reason}`);
      if (r.suppressed.explicit && r.suppressed.explicit.length) L.push(`- явно (--suppress): ${r.suppressed.explicit.join(', ')}`);
      L.push('');
    } else if (r.suppressed && r.suppressed.explicit && r.suppressed.explicit.length) {
      L.push(`Подавлено явно (--suppress): ${r.suppressed.explicit.join(', ')}`);
      L.push('');
    }

    if (r.tests && r.tests.failed) {
      L.push('## Падение тестов после автофиксов');
      L.push('');
      L.push('Автофиксы могли изменить поведение (например, переименование полей ломает reflection). Просмотрите `auto-fixes.patch` и исключите проблемное правило через `--exclude-diagnostics`.');
      L.push('');
      L.push('```');
      L.push(tailLines(r.tests.output, 25));
      L.push('```');
      L.push('');
    }

    L.push('## 4. Безопасность — ручной разбор (SonarAnalyzer.CSharp / CA)');
    L.push('');
    L.push(renderGroupSection(r.groups.security));
    L.push('## 5. Надёжность и производительность — ручной разбор (CAxxxx / SYSLIB)');
    L.push('');
    L.push(renderGroupSection(r.groups.reliability));
    L.push('## Стиль и code smells — что осталось после автофиксов (SA / RCS / S)');
    L.push('');
    L.push(renderGroupSection(r.groups.style));
  }

  if (r.changedFiles && r.changedFiles.length) {
    L.push('## Изменённые файлы (автофиксы + форматирование)');
    L.push('');
    for (const c of r.changedFiles.slice(0, 200)) L.push(`- ${c.status === 'modified' ? 'M' : c.status === 'added' ? 'A' : 'D'} \`${c.rel}\``);
    if (r.changedFiles.length > 200) L.push(`- … ещё ${r.changedFiles.length - 200}`);
    L.push('');
  }

  if (r.compiler && r.compiler.warnings && r.compiler.warnings.length) {
    L.push('## Предупреждения компилятора');
    L.push('');
    L.push(`Всего: ${r.compiler.warnings.length}. Гейт их не блокирует; разбор — вручную.`);
    L.push('');
    for (const w of r.compiler.warnings.slice(0, 80)) L.push(`- \`${w.file}:${w.line}:${w.col}\` ${w.code}: ${w.message}`);
    if (r.compiler.warnings.length > 80) L.push(`- … ещё ${r.compiler.warnings.length - 80}`);
    L.push('');
  }
  L.push('## Артефакты');
  L.push('');
  L.push(`- JSON-отчёт: \`${r.artifacts.reportJson}\``);
  if (r.artifacts.reportMd) L.push(`- Этот отчёт: \`${r.artifacts.reportMd}\``);
  if (r.artifacts.diagnosticsMd) L.push(`- Полный список замечаний: \`${r.artifacts.diagnosticsMd}\``);
  if (r.artifacts.patch) L.push(`- Патч автофиксов (+whitespace): \`${r.artifacts.patch}\``);
  L.push('');
  return L.join('\n');
}

function renderDiagnosticsMd(report) {
  const L = [];
  L.push(`# Все оставшиеся замечания — ${report.projectName}`);
  L.push('');
  L.push(`Цель: \`${report.target}\`; дата: ${report.generatedAt}`);
  L.push('');
  const all = Array.isArray(report.diagnostics) ? report.diagnostics : [];
  const sections = [
    ['Безопасность', (d) => isSecurity(d)],
    ['Надёжность и производительность (CA/SYSLIB)', (d) => !isSecurity(d) && isReliabilityPerf(d)],
    ['Стиль и code smells', (d) => !isSecurity(d) && !isReliabilityPerf(d) && d.family !== 'Compiler'],
  ];
  for (const [title, pred] of sections) {
    const diags = all.filter(pred);
    L.push(`## ${title}`);
    L.push('');
    if (!diags.length) { L.push('_Нет._'); L.push(''); continue; }
    L.push(`Всего замечаний: ${diags.length}`);
    L.push('');
    const grouped = new Map();
    for (const d of diags) {
      let g = grouped.get(d.ruleId);
      if (!g) {
        g = { ruleId: d.ruleId, category: d.category, family: d.family, count: 0, items: [] };
        grouped.set(d.ruleId, g);
      }
      g.count++;
      g.items.push(d);
    }
    const groups = Array.from(grouped.values()).sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId));
    for (const g of groups) {
      L.push(`### ${g.ruleId} (${g.count}) — ${g.category || g.family}`);
      for (const d of g.items) L.push(`- \`${d.file}:${d.line}:${d.col}\` ${d.severity} — ${d.message}`);
      L.push('');
    }
  }
  const warnings = (report.compiler && report.compiler.warnings) || [];
  L.push('## Предупреждения компилятора (CS)');
  L.push('');
  if (!warnings.length) {
    L.push('_Нет._');
    L.push('');
  } else {
    L.push(`Всего: ${warnings.length}`);
    L.push('');
    for (const w of warnings) L.push(`- \`${w.file}:${w.line}:${w.col}\` ${w.code}: ${w.message}`);
    L.push('');
  }
  return L.join('\n');
}

// ------------------------------------------------------------------ main

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { log(usage()); return; }
  if (opts.version) {
    log(ANALYZERS.map((a) => `${a.id} ${a.version}`).join('\n'));
    return;
  }

  const startedAt = new Date();
  const target = resolveTarget(opts.target);
  const dotnet = resolveDotnet(target.rootDir, opts.dotnet);
  log(`Цель: ${target.targetFile}`);
  log(`dotnet: ${dotnet.exe} (${dotnet.version})`);

  const outDir = opts.out ? path.resolve(opts.out) : path.join(target.rootDir, '.csharp-review');
  mkdirp(outDir);

  const scratchRootRaw = path.join(os.tmpdir(), 'gigatool', 'csharp-review',
    `${target.projectName.replace(/[^\w.-]+/g, '_')}-${stamp()}`);
  mkdirp(scratchRootRaw);
  // os.tmpdir() на Windows бывает в короткой форме 8.3 (MVD~1.AMD). dotnet format с
  // абсолютным путём через короткое имя молча не находит документы и выходит с кодом 0,
  // поэтому дальше работаем только с реальным (длинным) путём и относительными целями.
  const scratchRoot = realPath(scratchRootRaw);

  const workDir = opts.inPlace ? target.rootDir : path.join(scratchRoot, 'work');
  const snapshotDir = opts.inPlace ? path.join(scratchRoot, 'snapshot') : null;

  const steps = [];
  const addStep = (id, title, command, res, status, note) => {
    steps.push({
      id, title, command,
      exitCode: res ? res.code : null,
      seconds: res ? Number(res.seconds.toFixed(1)) : 0,
      status, note: note || '',
    });
  };

  const envBase = makeEnv(dotnet.exe, null);
  const timeoutMin = opts.timeoutMin;

  try {
    // ---- Подготовка рабочей копии
    if (opts.inPlace) {
      copyTree(target.rootDir, snapshotDir);
    } else {
      copyTree(target.rootDir, workDir);
    }
    const workTarget = opts.inPlace ? target.targetFile : path.join(workDir, target.relTarget);
    const formatTargets = collectProjectTargets(workTarget, workDir);
    const formatTargetRels = formatTargets.map((t) => path.relative(workDir, t) || t);
    const formatTargetNames = formatTargetRels.map((r) => r.replace(/\\/g, '/'));
    const workTargetRel = path.relative(workDir, workTarget) || workTarget;

    const wrapper = writeWrapperProps(workDir, scratchRoot);
    const env = makeEnv(dotnet.exe, wrapper.wrapperPath);
    if (opts.analysisMode) env.CSharpReviewAnalysisMode = opts.analysisMode;
    log(`Рабочая копия: ${workDir}${wrapper.cpm ? ' (Central Package Management)' : ''}`);
    if (formatTargets.length > 1) log(`Проекты для форматирования: ${formatTargetNames.join(', ')}`);

    const snapshotForDiff = opts.inPlace ? snapshotDir : target.rootDir;

    // ---- Подавления по конвенциям (в рабочей копии)
    const ecPath = path.join(workDir, '.editorconfig');
    const editorconfigBackup = fs.existsSync(ecPath) ? fs.readFileSync(ecPath, 'utf8') : null;
    const autoSupp = opts.noDetectStyle ? [] : detectStyleConventions(workDir);
    const autoIds = autoSupp.flatMap((s) => s.ids);
    const suppressIds = autoIds.concat(opts.suppress);
    const addedSuppressions = applySuppressions(workDir, suppressIds);
    if (autoSupp.length) {
      log(`Автоподавление по конвенциям: ${autoSupp.map((s) => s.ids[0] + (s.ids.length > 1 ? `…(+${s.ids.length - 1})` : '')).join(', ')}`);
    }

    const report = {
      generatedAt: startedAt.toISOString(),
      projectName: target.projectName,
      target: target.targetFile,
      workingDir: opts.inPlace ? target.rootDir : workDir,
      mode: opts.inPlace ? 'in-place' : 'copy',
      configuration: opts.configuration,
      dotnet: { exe: dotnet.exe, version: dotnet.version },
      analysisMode: opts.analysisMode || null,
      steps,
      suppressed: { auto: autoSupp, explicit: opts.suppress, appliedIds: addedSuppressions },
      compiler: { errors: [], warnings: [] },
      autofix: null,
      formatting: null,
      tests: null,
      counts: { security: 0, reliability: 0, style: 0 },
      groups: { security: [], reliability: [], style: [] },
      diagnostics: [],
      changedFiles: [],
      artifacts: {},
    };
    let hadFailure = false;
    let compilerOk = false;
    let restoreOk = true;

    // ---- Шаг 1: restore
    log('[1/7] dotnet restore...');
    {
      const args = ['restore', workTargetRel, '--nologo', '-v', 'minimal'];
      const res = run(dotnet.exe, args, { cwd: workDir, env, timeoutMin });
      const ok = res.code === 0;
      addStep(1, 'Восстановление зависимостей', 'dotnet ' + args.join(' '), res, ok ? 'ok' : 'failed');
      log(`      ${ok ? 'ok' : 'ОШИБКА'} (${fmtSec(res.seconds)})`);
      if (!ok) {
        hadFailure = true;
        restoreOk = false;
      }
    }

    // ---- Шаг 2: компиляторный гейт
    if (restoreOk) {
      log(`[2/7] компилятор (dotnet build --no-incremental${opts.warnAsError ? ' -warnaserror' : ''} -p:RunAnalyzers=false)...`);
      const g = compilerGate(dotnet.exe, workTargetRel, opts.configuration, env, workDir, timeoutMin, opts.warnAsError);
      report.compiler = { errors: g.errors, warnings: g.warnings, ok: g.ok };
      addStep(2, 'Ошибки компилятора (CSxxxx)', g.command, g.res, g.ok ? 'ok' : 'failed',
        g.ok
          ? (g.warnings.length ? `${g.warnings.length} предупреждений (не блокируют)` : '')
          : (g.errors.length
            ? `${g.errors.length} ошибок${g.warnings.length ? `, ${g.warnings.length} предупреждений` : ''}`
            : `${g.warnings.length} предупреждений (--warn-as-error)`));
      log(`      ${g.ok ? 'ok' : 'ОШИБКА'} (${fmtSec(g.res.seconds)})`);
      compilerOk = g.ok;
      if (!g.ok) hadFailure = true;
    }

    if (restoreOk && compilerOk) {
      // ---- Шаг 3: автофиксы анализаторов
      const beforeScan = scanBuild(dotnet.exe, workTargetRel, opts.configuration, env, workDir,
        path.join(scratchRoot, 'sarif-before'), timeoutMin);
      let beforeDiags = parseSarifDir(beforeScan.sarifDir, workDir);
      let beforeCount = beforeDiags.length;
      if (!opts.noAutofix && !opts.noDetectStyle) {
        // Защитная сетка: правила именования StyleCop переименовывают члены, а их
        // автофиксы не обновляют вызовы из других проектов, named arguments и reflection.
        // Если такие диагностики реально есть в проекте, подавляем их в рабочей копии
        // и переснимаем базу до запуска автофиксов.
        const riskyNaming = new Set(['SA1300', 'SA1306', 'SA1307', 'SA1309', 'SA1310', 'SA1313', 'SA1315']);
        const known = new Set([...autoIds, ...addedSuppressions, ...opts.suppress]);
        const present = Array.from(new Set(beforeDiags.map((d) => d.ruleId).filter((id) => riskyNaming.has(id))));
        const extra = present.filter((id) => !known.has(id));
        if (extra.length) {
          const added = applySuppressions(workDir, extra);
          if (added.length) {
            report.suppressed.auto.push({
              ids: added,
              reason: 'правила именования найдены анализатором: автофиксы переименовывают члены и ломают вызовы/reflection',
            });
            log(`Дополнительное автоподавление по результатам сканирования: ${added.join(', ')}`);
            const rescan = scanBuild(dotnet.exe, workTargetRel, opts.configuration, env, workDir,
              path.join(scratchRoot, 'sarif-before'), timeoutMin);
            beforeDiags = parseSarifDir(rescan.sarifDir, workDir);
            beforeCount = beforeDiags.length;
          }
        }
      }
      let afterDiags = null;
      let autofixState = {
        enabled: !opts.noAutofix,
        applied: false,
        rolledBack: false,
        excluded: opts.exclude.slice(),
        before: beforeCount,
        after: beforeCount,
        fixed: 0,
        changedFiles: [],
      };
      report.autofix = autofixState;

      if (!opts.noAutofix) {
        log(`[3/7] dotnet format analyzers (исключено: ${opts.exclude.join(', ') || '—'})...`);
        const runFormat = () => {
          let code = 0;
          let seconds = 0;
          let timedOut = false;
          const parts = [];
          for (const relT of formatTargetRels) {
            const args = ['format', 'analyzers', relT, '--no-restore', '-v', 'minimal'];
            if (opts.exclude.length) args.push('--exclude-diagnostics', ...opts.exclude);
            const r = run(dotnet.exe, args, { cwd: workDir, env, timeoutMin });
            parts.push(`### ${relT.replace(/\\/g, '/')}\n${r.output}`);
            seconds += r.seconds;
            if (r.timedOut) timedOut = true;
            if (r.code !== 0 && code === 0) code = r.code;
          }
          const output = parts.join('\n');
          return { code, stdout: output, stderr: '', output, seconds, timedOut, error: '' };
        };
        let fmtRes = runFormat();
        addStep(3, 'Автофиксы анализаторов (StyleCop/Roslynator)', 'dotnet format analyzers', fmtRes,
          fmtRes.code === 0 ? 'ok' : 'failed', formatTargets.length > 1 ? `проектов: ${formatTargets.length}` : '');
        log(`      ${fmtRes.code === 0 ? 'ok' : 'ОШИБКА'} (${fmtSec(fmtRes.seconds)})`);

        let g2 = compilerGate(dotnet.exe, workTargetRel, opts.configuration, env, workDir, timeoutMin, opts.warnAsError);
        if (!g2.ok) {
          log(`      автофиксы сломали сборку (${g2.errors.length} ошибок) — откат...`);
          for (const e of g2.errors.slice(0, 12)) log(`        ${e.file}:${e.line}:${e.col} ${e.code}: ${e.message}`);
          autofixState.compileErrors = g2.errors.slice(0, 100);
          // Повтор с исключением известного опасного FixAll S1172, если он не был исключён
          if (!opts.exclude.includes('S1172')) {
            restoreFromSnapshot(snapshotForDiff, workDir);
            opts.exclude.push('S1172');
            autofixState.excluded = opts.exclude.slice();
            fmtRes = runFormat();
            g2 = compilerGate(dotnet.exe, workTargetRel, opts.configuration, env, workDir, timeoutMin, opts.warnAsError);
            if (!g2.ok) {
              autofixState.compileErrors = g2.errors.slice(0, 100);
              for (const e of g2.errors.slice(0, 12)) log(`        ${e.file}:${e.line}:${e.col} ${e.code}: ${e.message}`);
            }
          }
          if (!g2.ok) {
            restoreFromSnapshot(snapshotForDiff, workDir);
            autofixState.rolledBack = true;
            g2 = compilerGate(dotnet.exe, workTargetRel, opts.configuration, env, workDir, timeoutMin, opts.warnAsError);
          }
        }
        autofixState.applied = !autofixState.rolledBack && g2.ok;
      } else {
        addStep(3, 'Автофиксы анализаторов (StyleCop/Roslynator)', '—', null, 'skipped', '--no-autofix');
      }

      // ---- Шаги 4-5: сканирование SARIF
      log('[4-5/7] сканирование анализаторов (SARIF)...');
      const afterScan = scanBuild(dotnet.exe, workTargetRel, opts.configuration, env, workDir,
        path.join(scratchRoot, 'sarif-after'), timeoutMin);
      afterDiags = parseSarifDir(afterScan.sarifDir, workDir);
      if (autofixState.enabled) {
        autofixState.after = afterDiags.length;
        autofixState.fixed = Math.max(0, beforeCount - afterDiags.length);
        autofixState.changedFiles = diffTrees(snapshotForDiff, workDir).map((c) => c.rel);
      }
      addStep(4, 'Сканирование: безопасность (SonarAnalyzer / CA)', 'dotnet build -p:CSharpReviewSarifDir=...', afterScan.res,
        afterScan.res.code === 0 ? 'ok' : 'warning');
      addStep(5, 'Сканирование: надёжность и производительность (CA / SYSLIB)', 'тот же SARIF', null, 'ok');
      log(`      диагностик: ${afterDiags.length}`);

      // CSxxxx уже разобраны шагом 2; в SARIF-группы их не дублируем.
      const scannable = afterDiags.filter((d) => d.family !== 'Compiler');
      const security = scannable.filter(isSecurity);
      const reliability = scannable.filter((d) => !isSecurity(d) && isReliabilityPerf(d));
      const style = scannable.filter((d) => !isSecurity(d) && !isReliabilityPerf(d));
      report.diagnostics = afterDiags;
      report.counts = { security: security.length, reliability: reliability.length, style: style.length };
      report.groups = {
        security: groupByRule(security),
        reliability: groupByRule(reliability),
        style: groupByRule(style),
      };

      // ---- Шаг 6: форматирование
      log('[6/7] dotnet format whitespace (последним)...');
      {
        const runWhitespace = (verify) => {
          let code = 0;
          let seconds = 0;
          let timedOut = false;
          const parts = [];
          for (const relT of formatTargetRels) {
            const args = ['format', 'whitespace', relT, '--no-restore', '-v', 'minimal'];
            if (verify) args.push('--verify-no-changes');
            const r = run(dotnet.exe, args, { cwd: workDir, env, timeoutMin });
            parts.push(`### ${relT.replace(/\\/g, '/')}\n${r.output}`);
            seconds += r.seconds;
            if (r.timedOut) timedOut = true;
            if (r.code !== 0 && code === 0) code = r.code;
          }
          const output = parts.join('\n');
          return { code, stdout: output, stderr: '', output, seconds, timedOut, error: '' };
        };
        let v = runWhitespace(true);
        const verifySeconds = Number(v.seconds.toFixed(1));
        let applied = false;
        let clean = v.code === 0;
        if (!clean) {
          const a = runWhitespace(false);
          applied = a.code === 0;
          if (applied) {
            v = runWhitespace(true);
            clean = v.code === 0;
          }
          report.formatting = { clean, applied, initialVerifySeconds: verifySeconds };
        } else {
          report.formatting = { clean: true, applied: false };
        }
        addStep(6, 'Форматирование (whitespace, последним)', 'dotnet format whitespace --verify-no-changes', v,
          clean ? (applied ? 'fixed' : 'ok') : 'warning',
          applied ? `применено${formatTargets.length > 1 ? `; проектов: ${formatTargets.length}` : ''}` : '');
        log(`      ${clean ? (applied ? 'применено' : 'чисто') : 'НЕ чисто'} (${fmtSec(v.seconds)})`);
      }

      // ---- Шаг 7: тесты
      if (opts.skipTests) {
        addStep(7, 'Тесты', '—', null, 'skipped', '--skip-tests');
        report.tests = { status: 'skipped', failed: false, command: null, output: '' };
      } else {
        let testCmd = opts.testCmd;
        let isCustom = !!testCmd;
        if (!testCmd && detectStandardTests(workDir)) {
          testCmd = null; // сигнал: dotnet test
        }
        if (!testCmd && !detectStandardTests(workDir)) {
          addStep(7, 'Тесты', '—', null, 'skipped', 'тестовые проекты не найдены; передайте --test-cmd');
          report.tests = { status: 'skipped', failed: false, command: null, output: '' };
          log('[7/7] тесты: пропущено (не найдены стандартные тестовые проекты)');
        } else {
          log('[7/7] тесты...');
          let res;
          let cmdStr;
          if (isCustom) {
            cmdStr = testCmd;
            res = run(testCmd, [], { cwd: workDir, env, timeoutMin, shell: true });
          } else {
            const args = ['test', workTargetRel, '-c', opts.configuration, '--no-build', '--nologo', '-v', 'minimal'];
            cmdStr = 'dotnet ' + args.join(' ');
            res = run(dotnet.exe, args, { cwd: workDir, env, timeoutMin });
          }
          const failed = res.code !== 0;
          report.tests = { status: failed ? 'failed' : 'passed', failed, command: cmdStr, exitCode: res.code, seconds: Number(res.seconds.toFixed(1)), output: res.output };
          addStep(7, 'Тесты', cmdStr, res, failed ? 'failed' : 'ok');
          log(`      ${failed ? 'ОШИБКА' : 'ok'} (${fmtSec(res.seconds)})`);
          if (failed) hadFailure = true;
        }
      }

      // ---- Изменённые файлы и патч
      const changed = diffTrees(snapshotForDiff, workDir);
      report.changedFiles = changed;
      const patchPath = path.join(outDir, 'auto-fixes.patch');
      const patch = makePatch(snapshotForDiff, workDir, changed, scratchRoot, patchPath);
      const art = finalizeArtifacts(outDir);
      if (patch) art.patch = patch;
      report.artifacts = art;
    } else {
      report.artifacts = finalizeArtifacts(outDir);
    }

    // В in-place режиме возвращаем исходный .editorconfig (подавления были нужны только для прогона).
    if (opts.inPlace) {
      try {
        if (editorconfigBackup === null) fs.rmSync(ecPath, { force: true });
        else fs.writeFileSync(ecPath, editorconfigBackup, 'utf8');
      } catch { /* ignore */ }
    }

    writeReport(report, outDir, opts);
    log(`Отчёт: ${report.artifacts.reportMd}`);
    if (report.artifacts.patch) log(`Патч автофиксов: ${report.artifacts.patch}`);
    if (opts.json) log(JSON.stringify(report, null, 2));
    process.exitCode = hadFailure ? 1 : 0;
  } finally {
    if (!opts.inPlace && !opts.keepCopy) {
      try { fs.rmSync(scratchRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }

  function finalizeArtifacts(dir) {
    const a = {
      reportJson: path.join(dir, 'csharp-review-report.json'),
      reportMd: path.join(dir, 'csharp-review-report.md'),
      diagnosticsMd: path.join(dir, 'diagnostics.md'),
    };
    return a;
  }

  function writeReport(report, dir, options) {
    const artifacts = finalizeArtifacts(dir);
    report.artifacts = Object.assign(report.artifacts || {}, artifacts);
    fs.writeFileSync(artifacts.reportMd, renderMarkdown(report), 'utf8');
    fs.writeFileSync(artifacts.diagnosticsMd, renderDiagnosticsMd(report), 'utf8');
    fs.writeFileSync(artifacts.reportJson, JSON.stringify(report, null, 2), 'utf8');
    if (report.artifacts.patch) {
      report.artifacts.patch = path.join(dir, 'auto-fixes.patch');
    }
  }
}

main();
