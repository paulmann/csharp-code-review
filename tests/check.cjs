#!/usr/bin/env node
'use strict';

/*
 * tests/check.cjs — статические проверки навыка csharp-code-review.
 * Запуск: node tests/check.cjs  (или multitool-node tests/check.cjs)
 * Только Node built-ins; сеть и .NET не нужны.
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { builtinModules } = require('module');

const root = path.resolve(__dirname, '..');
let total = 0;
let passed = 0;
const failures = [];

function check(name, cond, detail) {
  total++;
  if (cond) passed++;
  else failures.push(name + (detail ? ': ' + detail : ''));
}

function read(rel) {
  const p = path.join(root, rel);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

function runHelper(args) {
  return cp.spawnSync(process.execPath, ['helpers/csharp-review.cjs', ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 60000,
  });
}

// 1. Обязательные файлы
const required = [
  'SKILL.md', 'README.md', 'README.ru.md', 'LICENSE', 'CHANGELOG.md', 'AGENTS.md',
  'SECURITY.md', 'CONTRIBUTING.md', '.gitattributes', '.gitignore',
  'helpers/csharp-review.cjs', 'references/analyzers.md', 'references/conbat-profile.md',
  'tests/fixture/Fixture.csproj', 'tests/fixture/Sample.cs',
];
for (const f of required) check('exists: ' + f, fs.existsSync(path.join(root, f)));

// 2. SKILL.md: frontmatter и ссылки
const skill = read('SKILL.md');
const fm = skill.match(/^---\r?\n([\s\S]*?)\r?\n---/);
check('SKILL.md starts with frontmatter', !!fm);
check('frontmatter name = csharp-code-review', !!fm && /^name:\s*csharp-code-review\s*$/m.test(fm[1]));
check('frontmatter has non-trivial description', !!fm && /^description:/m.test(fm[1]) && fm[1].length > 200);
check('folder name equals skill name', path.basename(root) === 'csharp-code-review');
check('SKILL.md shows helper invocation', /multitool-node --skill csharp-code-review csharp-review\.cjs/.test(skill));
check('SKILL.md links references/analyzers.md', /references\/analyzers\.md/.test(skill));

// 3. Синтаксис helper-скрипта
const syntax = cp.spawnSync(process.execPath, ['--check', 'helpers/csharp-review.cjs'], { cwd: root, encoding: 'utf8' });
check('helper passes node --check', syntax.status === 0, (syntax.stderr || '').trim());

// 4. --version: закреплённые версии анализаторов
const ver = runHelper(['--version']);
check('--version exits 0', ver.status === 0, (ver.stderr || '').trim());
const verLines = (ver.stdout || '').trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
check('--version lists StyleCop.Analyzers 1.3.180', verLines.includes('StyleCop.Analyzers 1.3.180'));
check('--version lists Roslynator.Analyzers 5.1.1', verLines.includes('Roslynator.Analyzers 5.1.1'));
check('--version lists SonarAnalyzer.CSharp 10.38.0.16364', verLines.includes('SonarAnalyzer.CSharp 10.38.0.16364'));
check('--version prints exactly 3 lines', verLines.length === 3, verLines.length + ' lines');

// 5. --help: опции, без которых навык не управляем
const help = runHelper(['--help']);
check('--help exits 0', help.status === 0, (help.stderr || '').trim());
const helpText = help.stdout || '';
for (const opt of ['--in-place', '--exclude-diagnostics', '--suppress', '--test-cmd', '--dotnet', '--out', '--no-autofix', '--analysis-mode', '--warn-as-error']) {
  check('--help documents ' + opt, helpText.includes(opt));
}

// 6. Только встроенные модули Node (никаких зависимостей)
const src = read('helpers/csharp-review.cjs');
const reqs = Array.from(src.matchAll(/require\(['"]([^'"]+)['"]\)/g)).map((m) => m[1]);
const builtins = new Set(builtinModules);
check('helper requires only Node built-ins', reqs.length > 0 && reqs.every((r) => builtins.has(r.replace(/^node:/, ''))), reqs.join(', '));

// 7. CHANGELOG по Keep a Changelog
const cl = read('CHANGELOG.md');
check('CHANGELOG has [Unreleased]', /^## \[Unreleased\]/m.test(cl));
check('CHANGELOG has dated [1.0.0]', /^## \[1\.0\.0\] - 2026-12-28$/m.test(cl));
check('CHANGELOG has Added and Fixed sections', /### Added/.test(cl) && /### Fixed/.test(cl));
check('CHANGELOG has comparison links',
  /\[Unreleased\]: https:\/\/github\.com\/paulmann\/csharp-code-review\/compare\/v1\.0\.1\.\.\.HEAD/.test(cl) &&
  /\[1\.0\.0\]: https:\/\/github\.com\/paulmann\/csharp-code-review\/releases\/tag\/v1\.0\.0/.test(cl) &&
  /\[1\.0\.1\]: https:\/\/github\.com\/paulmann\/csharp-code-review\/releases\/tag\/v1\.0\.1/.test(cl));

// 8. License
check('LICENSE is MIT', /MIT License/.test(read('LICENSE')));

// 9. README
const readme = read('README.md');
check('README uses absolute social-preview URL',
  readme.includes('https://github.com/paulmann/csharp-code-review/raw/main/assets/social-preview.png'));
check('README has no template placeholders', !/OWNER\/REPO|REPLACE_ME|X\.Y\.Z|TODO/.test(readme));
check('README links AGENTS.md and SECURITY.md', /AGENTS\.md/.test(readme) && /SECURITY\.md/.test(readme));
check('README has Russian counterpart', fs.existsSync(path.join(root, 'README.ru.md')) && read('README.ru.md').length > 1000);

// 10. AGENTS.md: агентский протокол
const agents = read('AGENTS.md');
check('AGENTS.md has agent protocol sections',
  ['## 2. Download', '## 3. Install', '## 4. Verify before use', '## 5. Use non-interactively', '## 6. Report bugs']
    .every((s) => agents.includes(s)));

// 11. Social preview 1280x640 PNG
const pngPath = path.join(root, 'assets', 'social-preview.png');
if (fs.existsSync(pngPath)) {
  const b = fs.readFileSync(pngPath);
  const isPng = b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const w = isPng ? b.readUInt32BE(16) : 0;
  const h = isPng ? b.readUInt32BE(20) : 0;
  check('social preview is PNG', isPng);
  check('social preview is 1280x640', w === 1280 && h === 640, w + 'x' + h);
} else {
  check('social preview is PNG', false, 'missing');
  check('social preview is 1280x640', false, 'missing');
}

// 12. Wiki-исходники (манифест + страницы; _Sidebar/_Footer генерирует ghagent wiki build)
const wikiJsonPath = path.join(root, 'wiki', 'wiki.json');
if (fs.existsSync(wikiJsonPath)) {
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(wikiJsonPath, 'utf8')); } catch { /* ignore */ }
  check('wiki/wiki.json is valid JSON', !!manifest);
  const pages = manifest && Array.isArray(manifest.groups) ? manifest.groups.flatMap((g) => g.pages || []) : [];
  check('wiki manifest lists Home.md', pages.includes('Home.md'));
  const missingPages = pages.filter((p) => !fs.existsSync(path.join(root, 'wiki', p)));
  check('every wiki page in manifest exists on disk', missingPages.length === 0, missingPages.join(', '));
  const onDisk = fs.readdirSync(path.join(root, 'wiki')).filter((f) => f.endsWith('.md') && !f.startsWith('_'));
  const unlisted = onDisk.filter((f) => !pages.includes(f));
  check('every wiki/*.md page is listed in manifest', unlisted.length === 0, unlisted.join(', '));
} else {
  check('wiki/wiki.json is valid JSON', false, 'missing');
  check('wiki manifest lists Home.md', false, 'missing');
  check('every wiki page in manifest exists on disk', false, 'missing');
  check('every wiki/*.md page is listed in manifest', false, 'missing');
}

// 13. CI workflow
const ci = read('.github/workflows/ci.yml');
check('CI runs tests/check.cjs', ci.includes('tests/check.cjs'));
check('CI runs fixture smoke', ci.includes('tests/fixture') && ci.includes('check-smoke.cjs'));

console.log(`${passed}/${total} checks passed`);
if (failures.length) {
  for (const f of failures) console.log('FAIL: ' + f);
  process.exit(1);
}
