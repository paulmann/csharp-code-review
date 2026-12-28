# csharp-code-review

Навык MultiTool, который прогоняет C#-код через фиксированный конвейер Roslyn: компилятор, автофиксы StyleCop/Roslynator, сканирование безопасности SonarAnalyzer, правила надёжности и производительности .NET CA, форматирование и тесты. На выходе — отчёт, патч и код возврата.

[![CI](https://github.com/paulmann/csharp-code-review/actions/workflows/ci.yml/badge.svg)](https://github.com/paulmann/csharp-code-review/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/paulmann/csharp-code-review?label=release&sort=semver)](https://github.com/paulmann/csharp-code-review/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

<img src="https://github.com/paulmann/csharp-code-review/raw/main/assets/social-preview.png" alt="csharp-code-review - конвейер анализаторов Roslyn для C#" width="100%">

[**Wiki**](https://github.com/paulmann/csharp-code-review/wiki) · [**Релизы**](https://github.com/paulmann/csharp-code-review/releases) · [**Changelog**](CHANGELOG.md) · [**Issues**](https://github.com/paulmann/csharp-code-review/issues) · [**Безопасность**](SECURITY.md) · [**Агентам**](AGENTS.md) · [**English**](README.md)

Запуск линтеров по отдельности даёт шум: StyleCop ругается на конвенции, которых в проекте не было, `dotnet format` переписывает одни и те же файлы дважды, а анализ безопасности идёт по коду, который даже не компилируется. Навык фиксирует один порядок — компилятор первым, автофиксы вторыми, семантические анализаторы после них, форматирование последним, тесты на финальном коде, — поэтому каждый следующий шаг видит чистый код, а повторный прогон показывает меньше замечаний.

> **Статус документации.** Числа в этом README измерены по опубликованному дереву 2026-12-28 (версия 1.0.1). Подробные руководства — в [Wiki](https://github.com/paulmann/csharp-code-review/wiki); детали анализаторов, опасные автофиксы и разобранные профили реальных проектов — в [`references/analyzers.md`](references/analyzers.md) и [`references/conbat-profile.md`](references/conbat-profile.md).

## Содержание

- [Зачем это нужно](#зачем-это-нужно)
- [Конвейер](#конвейер)
- [Возможности](#возможности)
- [В числах](#в-числах)
- [Как работает](#как-работает)
- [Установка](#установка)
- [Первые шаги](#первые-шаги)
- [Настройка](#настройка)
- [Командная строка](#командная-строка)
- [Надёжность и ограничения](#надёжность-и-ограничения)
- [Безопасность](#безопасность)
- [Требования и совместимость](#требования-и-совместимость)
- [Документация](#документация)
- [Разработка](#разработка)
- [FAQ](#faq)
- [Участие](#участие)
- [Помощь проекту](#помощь-проекту)
- [Лицензия](#лицензия)

## Зачем это нужно

Порядок шагов жёсткий:

1. `dotnet restore`;
2. `dotnet build --no-incremental -p:RunAnalyzers=false` — гейт по ошибкам компилятора (CSxxxx); предупреждения попадают в отчёт, `--warn-as-error` делает их фатальными;
3. `dotnet format analyzers --no-restore --exclude-diagnostics S1172` — автофиксы StyleCop и Roslynator;
4. SARIF-скан — безопасность: SonarAnalyzer.CSharp и правила безопасности .NET CA;
5. тот же SARIF — надёжность и производительность: .NET CA и SYSLIB;
6. `dotnet format whitespace --verify-no-changes --no-restore` — форматирование последним;
7. тесты — `--test-cmd` или `dotnet test --no-build`.

Анализаторы работают поверх семантической модели Roslyn, поэтому без проходящей сборки они бесполезны. Автофиксы убирают механический слой до семантических проверок. Безопасность и надёжность разбираются вручную на уже переименованном коде. Форматирование идёт последним, иначе автофиксы заставят форматировать файлы повторно.

Навык рассчитан на реальные проекты: сам определяет конвенции (поля с `_`, legacy-имена со строчной буквы, file-scoped namespace, несколько типов в файле, отключённая XML-документация) и подавляет конфликтующие правила StyleCop в рабочей копии; после первого SARIF-скана защитная сетка подавляет реально найденные naming-правила (`SA1300`, `SA1306`, `SA1307`, `SA1309`, `SA1310`, `SA1313`, `SA1315`); находит вложенное решение или проект без `.sln` в корне (предпочитая тестовый) и запускает `dotnet format` по каждому проекту копии; исключает `S1172` из автофиксов (его FixAll ломает вызовы — `CS1501`); после автофиксов повторно гоняет компиляторный гейт и откатывает правки при поломке; по умолчанию работает во временной копии.

## Конвейер

| Шаг | Команда | Назначение |
|---|---|---|
| 1. Restore | `dotnet restore` | зависимости для сборки и анализаторов |
| 2. Компилятор | `dotnet build --no-incremental -p:RunAnalyzers=false` | ошибки CSxxxx останавливают конвейер; предупреждения — в отчёт (`--warn-as-error` — фатально) |
| 3. Автофиксы | `dotnet format analyzers --no-restore --exclude-diagnostics S1172` | StyleCop/Roslynator |
| 4. Безопасность | SARIF из `dotnet build -p:CSharpReviewSarifDir=...` | SonarAnalyzer.CSharp + CA |
| 5. Надёжность и производительность | тот же SARIF | CAxxxx и SYSLIB |
| 6. Форматирование | `dotnet format whitespace --verify-no-changes --no-restore` | только пробелы и переносы |
| 7. Тесты | `--test-cmd` или `dotnet test --no-build` | проверка финального кода |

## Возможности

| Возможность | Детали |
|---|---|
| Анализаторы | StyleCop.Analyzers 1.3.180, Roslynator.Analyzers 5.1.1, SonarAnalyzer.CSharp 10.38.0.16364, .NET CA/SYSLIB (SDK) |
| Автофиксы | `dotnet format analyzers`, опасные FixAll исключены (`S1172` по умолчанию) |
| Конвенции | `.editorconfig`-подавления в рабочей копии (`SA1101`, `SA1309`, `SA1633`, `SA1200`, `SA1402`, `SA1649`, `SA0001`, `SA1600`-`SA1651`); naming-правила `SA1300`, `SA1306`, `SA1307`, `SA1309`, `SA1310`, `SA1313`, `SA1315` — по эвристике и защитной сеткой после первого SARIF-скана |
| Поиск проектов | вложенные `.slnx`/`.sln`/`.csproj` до 5 уровней, если в корне решения нет; предпочитается тестовый проект; `dotnet format` идёт по каждому проекту из `ProjectReference` |
| Откат | снимок до правок, повторный компиляторный гейт, откат при поломке |
| Отчёты | `csharp-review-report.md`, `csharp-review-report.json`, `diagnostics.md`, `auto-fixes.patch` |
| Режимы | копия по умолчанию, `--in-place`, `--no-autofix`, `--skip-tests` |
| SDK | учитывает `global.json`; `--dotnet <exe>` или `CSHARP_REVIEW_DOTNET` |
| Тесты | стандартный `dotnet test` или свой раннер через `--test-cmd` |

## В числах

Измерено по дереву 2026-12-28 (версия 1.0.1):

| Поверхность | Число | Откуда измерено |
|---|---|---|
| Файлы навыка | 4 | `SKILL.md`, `helpers/csharp-review.cjs`, `references/analyzers.md`, `references/conbat-profile.md` |
| Строк в helper | 1446 | `helpers/csharp-review.cjs` |
| Шагов конвейера | 7 | `SKILL.md` |
| Закреплённых пакетов анализаторов | 3 | `ANALYZERS` в helper, `--version` |
| Проверок навыка | 56 | `node tests/check.cjs` |
| Runtime-зависимостей | 0 | `require()` в helper (только встроенные модули Node) |
| Wiki-страниц | 4 | `wiki/wiki.json` |

## Как работает

```mermaid
flowchart LR
    A[проект] --> B[временная копия]
    B --> C[restore]
    C --> D[компиляторный гейт]
    D --> E[dotnet format analyzers]
    E --> F[повторный гейт и откат]
    F --> G[SARIF-скан]
    G --> H[dotnet format whitespace]
    H --> I[тесты]
    I --> J[report.md + report.json + патч]
```

| Компонент | Ответственность |
|---|---|
| `SKILL.md` | контракт навыка для MultiTool |
| `helpers/csharp-review.cjs` | оркестратор конвейера (только Node built-ins) |
| `references/analyzers.md` | версии пакетов, семейства правил, опасные автофиксы, пример CI |
| `references/conbat-profile.md` | второй разобранный профиль: WinForms-дерево без `.sln` и с legacy-именами |
| `tests/check.cjs` | статические проверки дерева (56 проверок) |
| `tests/fixture/` + `tests/check-smoke.cjs` | мини-проект .NET 10 и проверка отчёта в CI |

## Установка

Нужны MultiTool (даёт `multitool-node`) и .NET SDK, совместимый с проектом (проверено на 10 и 11 RC; для закреплённого SDK — `--dotnet`).

Глобальный навык:

```bash
mkdir -p ~/.config/gigatool/skills
unzip -q csharp-code-review-1.0.1.zip -d ~/.config/gigatool/skills/
# → ~/.config/gigatool/skills/csharp-code-review/SKILL.md
```

Из клона:

```bash
git clone --depth 1 https://github.com/paulmann/csharp-code-review.git
cp -r csharp-code-review ~/.config/gigatool/skills/csharp-code-review
```

Windows (PowerShell 7):

```powershell
Expand-Archive .\csharp-code-review-1.0.1.zip "$HOME\.config\gigatool\skills" -Force
```

На проект: скопировать ту же папку в `<project>/.opencode/skills/csharp-code-review/`. Удаление: убрать папку навыка.

## Первые шаги

```bash
# Отчёт по проекту (копийный режим: репозиторий не меняется)
multitool-node --skill csharp-code-review csharp-review.cjs /path/to/repo --out /tmp/review

# Закреплённый SDK и свой раннер тестов
multitool-node --skill csharp-code-review csharp-review.cjs /path/to/repo \
  --dotnet /path/to/dotnet.exe \
  --test-cmd "pwsh -NoProfile -File build/build.ps1 -Task test" \
  --out /tmp/review

# Применить автофиксы в проект (только по явной просьбе)
multitool-node --skill csharp-code-review csharp-review.cjs /path/to/repo --in-place --out /tmp/review
```

Сначала читайте `csharp-review-report.md` (таблица шагов, сводка и три раздела: безопасность, надёжность и производительность, стиль и code smells), затем `csharp-review-report.json`.

## Настройка

| Опция | По умолчанию | Действие |
|---|---|---|
| `--out <dir>` | `<project>/.csharp-review` | каталог отчёта |
| `--configuration <c>` | `Release` | конфигурация сборки |
| `--dotnet <exe>` | PATH / `DOTNET_ROOT` / `CSHARP_REVIEW_DOTNET` | dotnet с учётом `global.json` |
| `--in-place` | выкл. | работать в самом проекте (файлы меняются) |
| `--keep-copy` | выкл. | не удалять временную копию |
| `--no-autofix` | выкл. | не запускать шаг 3 |
| `--exclude-diagnostics <ids>` | `S1172` | исключить правила из автофиксов |
| `--suppress <ids>` | пусто | подавить правила через `.editorconfig` рабочей копии |
| `--no-detect-style` | выкл. | отключить автоподавление конвенций |
| `--warn-as-error` | выкл. | считать предупреждения компилятора ошибками на гейте (по умолчанию — только ошибки) |
| `--analysis-mode <m>` | значение проекта | режим .NET CA (`Default`, `Recommended`, `All`) |
| `--test-cmd <cmd>` | определяется | своя команда тестов в каталоге проекта |
| `--skip-tests` | выкл. | пропустить шаг 7 |
| `--timeout-min <N>` | `45` | таймаут одной команды |
| `--json` | выкл. | печать полного JSON-отчёта |

## Командная строка

```text
csharp-review — конвейер (Roslyn / StyleCop / Roslynator / SonarAnalyzer / dotnet format)
  multitool-node --skill csharp-code-review csharp-review.cjs <path> [options]
```

Коды возврата: `0` — конвейер пройден (замечания остаются в отчёте); `1` — упал restore, компилятор или тесты; `2` — ошибка запуска или окружения.

## Надёжность и ограничения

| Ситуация | Поведение |
|---|---|
| Компиляторный гейт не прошёл | остановка после шага 2, ошибки компилятора в отчёте; предупреждения CS идут отдельным списком и не блокируют прогон |
| Автофиксы сломали сборку | откат из снимка; одна повторная попытка без `S1172`; иначе полный откат и пометка в отчёте |
| Тесты упали после автофиксов | код возврата `1`, причина в отчёте, ссылка на `auto-fixes.patch` |
| SDK из `global.json` не найден | код возврата `2`, список видимых SDK и подсказка `--dotnet` |
| Нет стандартных тестовых проектов | шаг 7 пропущен с пометкой; передайте `--test-cmd` |
| Проект без NuGet-зависимостей | только копийный режим; анализаторы подключаются через `DirectoryBuildPropsPath` |
| Central Package Management | пишутся `PackageVersion` вместо `Version` у `PackageReference` |

Ограничения: счётчики диагностик могут слегка плавать между прогонами (порядок FixAll в `dotnet format` недетерминирован); за один запуск анализируется одно решение или проект; для своих тестовых раннеров нужен `--test-cmd`; качество автофиксов ограничено код-фиксами анализаторов.

## Безопасность

- Helper не отправляет исходный код в сеть; только `dotnet restore` скачивает закреплённые пакеты анализаторов из NuGet.
- В отчётах — пути, номера строк и тексты диагностик; без переменных окружения, токенов и учётных данных.
- Копийный режим не пишет в анализируемый репозиторий; `--in-place` восстанавливает `.editorconfig` после прогона.
- Об уязвимостях — приватно по [SECURITY.md](SECURITY.md).

## Требования и совместимость

| Пункт | Значение |
|---|---|
| ОС | Windows 10/11, Linux, macOS (Node-helper; семантика shell в `--test-cmd` зависит от платформы) |
| Среда выполнения | Node 22+ (в MultiTool — через `multitool-node`) |
| .NET SDK | любой, совместимый с `global.json` проекта; проверено на 10.0.405 и 11.0.100-rc.3 |
| Пакеты анализаторов | StyleCop.Analyzers 1.3.180, Roslynator.Analyzers 5.1.1, SonarAnalyzer.CSharp 10.38.0.16364 |
| Runtime-зависимости | нет (только встроенные модули Node) |

## Документация

| Документ | Содержимое |
|---|---|
| [Wiki](https://github.com/paulmann/csharp-code-review/wiki) | конвейер, настройка, разобранный пример, диагностика проблем |
| [`SKILL.md`](SKILL.md) | контракт навыка для MultiTool |
| [`references/analyzers.md`](references/analyzers.md) | версии, семейства правил, опасные автофиксы, CI |
| [`references/conbat-profile.md`](references/conbat-profile.md) | разобранный профиль: вложенные проекты без корневого `.sln`, legacy-имена |
| [`AGENTS.md`](AGENTS.md) | протокол для агентов: скачать, установить, проверить |
| [`CHANGELOG.md`](CHANGELOG.md) | история версий |

## Разработка

```bash
node --check helpers/csharp-review.cjs
node tests/check.cjs
node helpers/csharp-review.cjs tests/fixture --out .smoke --skip-tests
node tests/check-smoke.cjs .smoke/csharp-review-report.json
```

## FAQ

**Почему SonarAnalyzer.CSharp, а не Puma Scan?** SonarAnalyzer активно обновляется, покрывает 500+ правил включая уязвимости и security hotspots, работает на современном C# и .NET; Puma Scan нацелен на legacy ASP.NET/.NET Framework и не имеет пакета на nuget.org.

**Почему `S1172` исключён из автофиксов?** Его FixAll удаляет параметр из объявления, но не обновляет вызовы — сборка падает с `CS1501`. В отчёте правило остаётся ручным замечанием.

**Навык меняет мой репозиторий?** Нет: по умолчанию он работает во временной копии и пишет только отчёт. Для правок в проекте нужен `--in-place`.

## Участие

Читайте [CONTRIBUTING.md](CONTRIBUTING.md). Уязвимости — по [SECURITY.md](SECURITY.md), не в публичный issue.

## Помощь проекту

Если навык пригодился: ссылайтесь на него (имя, версия, ссылка) в отчёте, сообщайте **одну** заметку о совместимости на уникальную комбинацию типа проекта, `TargetFramework` и SDK, присылайте исправления документации пул-реквестами. Не создавайте звёзды, форки, комментарии и issue автоматически.

## Лицензия

[MIT](LICENSE) © 2026 Михаил Дейнекин.
