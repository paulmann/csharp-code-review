# Анализаторы и правила: справка

## Состав конвейера (версии закреплены в `csharp-review.cjs`)

| Пакет | Версия (проверено на nuget.org 2026-12-28) | Роль |
|---|---|---|
| StyleCop.Analyzers | 1.3.180 | стиль: именование, порядок элементов, layout (SAxxxx) |
| Roslynator.Analyzers | 5.1.1 | упрощения, рефакторинги, code smells (RCSxxxx) |
| SonarAnalyzer.CSharp | 10.38.0.16364 | безопасность (уязвимости/Security Hotspot) + code smells и баги (Sxxxx) |
| .NET SDK analyzers (встроены) | SDK 10/11, `AnalysisLevel=latest` | CAxxxx: надёжность, производительность, безопасность; SYSLIBxxxx; CSxxxx |
| dotnet format | из SDK | автофиксы (`analyzers`), форматирование (`whitespace`) |

## Почему SonarAnalyzer.CSharp, а не Puma Scan

- **SonarAnalyzer.CSharp** — активный Roslyn-анализатор (пакеты 10.x обновляются
  регулярно), 500+ правил: уязвимости (S2076 OS command injection, S3649 SQL
  injection, S5131 XSS, S2245 слабый PRNG, S5332 cleartext, S6444 ReDoS…),
  баги и code smells. Работает на современных C# (проверено на C# 15 preview /
  .NET 11 RC) и .NET 8–11, есть метаданные категорий в SARIF (`Vulnerability`,
  `Security Hotspot`, `Code Smell`, `Bug`) — по ним навык и делит выдачу на
  «безопасность» и «остальное».
- **Puma Scan** — security-ориентированный анализатор эпохи .NET Framework /
  ASP.NET; на nuget.org пакета `Puma Scan` нет (404 на flat-container
  2026-12-28), обновления редкие, покрытие современных паттернов (ASP.NET Core,
  каналы, `Span`, `System.Text.Json`) ограничено. Для security-ревью C# выигрыш
  Sonar надёжнее; CA-правила безопасности (.NET SDK) идут дополнением.

## Семейства диагностик в отчёте

| Семейство | ID | Куда попадает в отчёте |
|---|---|---|
| SonarAnalyzer.CSharp | `Sxxxx` | категория содержит `Vulnerability`/`Security` → **Безопасность**; остальное → **Стиль и code smells** |
| .NET CA | `CAxxxx` | security-категория или CA2100/CA2109/CA2153/CA23xx–CA31xx/CA5xxx → **Безопасность**; иначе → **Надёжность и производительность** |
| SYSLIB | `SYSLIBxxxx` | **Надёжность и производительность** |
| StyleCop | `SAxxxx` | **Стиль и code smells** |
| Roslynator | `RCSxxxx` | **Стиль и code smells** |
| Компилятор | `CSxxxx` | шаг 2 (ошибки компилятора) |

## Опасные и конфликтные автофиксы (проверено на MD.Viewer.Windows 1.10.0)

| Правило | Что делает фикс | Последствие | Решение |
|---|---|---|---|
| `S1172` (Sonar) | удаляет «неиспользуемый» параметр из объявления | вызовы в том же файле не обновляются → `CS1501` | **исключён по умолчанию** (`--exclude-diagnostics S1172`) |
| `SA1309` (StyleCop) | переименовывает `_field` → `field` | ломает reflection (`GetField("_view")` → NRE в тестах); конфликт конвенций `_поля` | автоподавление `SA1309` по конвенциям проекта |
| `SA1101` | добавляет `this.` к каждому обращению | безопасно, но массовый дифф (9697 вставок) при конвенции без `this.` | автоподавление по конвенциям |
| `SA1633` / `SA16xx` | добавляет файловые заголовки `PlaceholderCompany` и пустые XML-комментарии | шумный дифф, при `GenerateDocumentationFile=false` документация не анализируется | автоподавление по конвенциям |
| `SA1200` | переносит `using` внутрь namespace | конфликт с file-scoped namespace | автоподавление по конвенциям |
| `SA1402` / `SA1649` | разносит типы по файлам переименовывает файлы | меняет структуру проекта | автоподавление по конвенциям |
| `SA1201/SA1202/SA1204` | порядок элементов | FixAll часто не поддерживается (`Unable to fix`) | остаётся ручным замечанием; при желании `--suppress` |
| `SA1300` (StyleCop) | переименовывает элементы со строчной буквы (`connect` → `Connect`) | вызовы из других проектов/reflection не обновляются | автоподавление по конвенциям; защитная сетка по скану |
| `SA1306` / `SA1307` | меняет регистр полей (`my_com` → `My_com`) | ломает тесты и reflection, обращающиеся к старым именам | автоподавление при смешанном регистре полей |
| `SA1310` | убирает `_` из имён полей (`PRINAT_DAN` → `PRINATDAN`) | то же; на CONBAT BSL WIZARD 2 дало десятки ошибок сборки | автоподавление по конвенциям; защитная сетка |
| `SA1313` / `SA1315` | переименовывает параметры | ломает named arguments в других проектах (`CS1739: ... named 'ZAPIS_OTH'`) | защитная сетка по результатам первого SARIF-скана |

`dotnet format analyzers` печатает `Unable to fix <ID>. No associated code fix
found` — это нормально: такие правила остаются в отчёте как ручные.

## Автоподавление конвенций (алгоритм в скрипте)

Перед шагом 1 скрипт смотрит до 400 `.cs`-файлов рабочей копии:

- `SA1101` — если `this.` встречается менее чем в 15 % файлов;
- `SA1309` — если есть поля с ведущим `_` (переименование ломает reflection);
- `SA1310` — если ≥ 5 полей содержат `_`;
- `SA1300` — если ≥ 5 методов/свойств начинаются со строчной буквы;
- `SA1306`, `SA1307` — если среди полей есть и строчные, и прописные (≥ 5 каждого);
- `SA1633` — если файловых заголовков (строка `copyright` в первых 500 байтах) нет в ≥ 85 % файлов;
- `SA1200` — если >30 % файлов используют `namespace X;` (file-scoped);
- `SA1402`, `SA1649` — если >15 % файлов содержат 2+ объявления типов;
- `SA0001`, `SA1600–SA1651` — если нигде не включён `<GenerateDocumentationFile>true</GenerateDocumentationFile>`.

Дополнительно после первого SARIF-скана helper проверяет фактически найденные
правила `SA1300/SA1306/SA1307/SA1309/SA1310/SA1313/SA1315`: если их ещё нет
в подавлениях, он дописывает их в `.editorconfig` копии, переснимает базу и
только потом запускает автофиксы. Это защита от случаев, которые эвристика
не уловила (например, `SA1313` на `ZAPIS_OTH`).

Подавления пишутся блоком `[*.cs]` в `.editorconfig` рабочей копии
(`dotnet_diagnostic.<ID>.severity = none`) и действуют только на прогон. В
`--in-place` режиме исходный `.editorconfig` возвращается после прогона.

## Профиль MD.Viewer.Windows (пример)

- Цель: `C:\GIT\MD.Viewer.Windows.git\MD.Viewer.Windows` (1.10.0, .NET 11 RC,
  C# 15 preview, WinForms, **ноль NuGet-зависимостей** по AGENTS.md).
- SDK: `C:\GIT\_tools\dotnet11\dotnet.exe` (11.0.100-rc.3.26522.148) —
  `build/build.ps1` находит его сам; в PATH лежит только 10.0.405/8.0.428.
- Тесты: свой раннер `mdview-tests.exe --verbose`, команда
  `pwsh -NoProfile -File build/build.ps1 -Task test` (602 проверки).
- Команда отладки навыка:

```bash
multitool-node --skill csharp-code-review csharp-review.cjs "C:/GIT/MD.Viewer.Windows.git/MD.Viewer.Windows" \
  --dotnet "C:/GIT/_tools/dotnet11/dotnet.exe" \
  --out "C:/GIT/MD.Viewer.Windows.git/.csharp-review" \
  --test-cmd "pwsh -NoProfile -File build/build.ps1 -Task test"
```

- Конвенции проекта: `_поля`, без `this.`, file-scoped namespace, несколько
  типов в файле, без файловых заголовков, `GenerateDocumentationFile=false` —
  поэтому автоподавление снимает `SA1101/SA1309/SA1633/SA1200/SA1402/SA1649/SA16xx`.
- Замеры на 1.10.0 (прогоны навыка 2026-12-28, конфигурация Release):
  - без подавлений: 13 519 уникальных диагностик (в основном SA1101/SA1309/SA1633);
    `dotnet format analyzers` менял все 183 файла, сборка падала (`S1172` →
    2×CS1501), тесты 601 из 602 (переименование `_view` → `view` правилом SA1309);
  - с автоподавлением конвенций и `--exclude-diagnostics S1172`, копийный режим:
    шаг 2 ok; автофиксы 3373 → 946 (исчезло 2427), изменено 143 файла; whitespace
    применён (итого 144 файла в патче); безопасность 56 (S6444 38, S2245 8,
    S5332 8, S4036 2), надёжность/производительность 137 (SYSLIB1045 36,
    CA1859 30, CA1861 18, CA1822 17, CA1806 15, SYSLIB1054 13, …), стиль и
    code smells 753; тесты: **ALL PASSED — 602 проверки**; exit 0; ~2 мин 20 с;
  - живой прогон `--in-place` на отдельном git worktree (detached 29d2e80):
    exit 0; автофиксы 3373 → 775 (изменено 143 файла); безопасность 56,
    надёжность/производительность 137, стиль 582; `.editorconfig` после прогона
    восстановлен (diff 0 строк), основной worktree не тронут (`git status` пуст),
    тесты 602/602; счётчики немного плавают между прогонами (порядок FixAll);
  - отчёты: копийный — `C:\GIT\MD.Viewer.Windows.git\.csharp-review\`,
    in-place — `C:\GIT\MD.Viewer.Windows.git\.csharp-review-live\`
    (report.md/json, diagnostics.md, auto-fixes.patch).

## Профиль CONBAT BSL WIZARD 2 (BSG, 28.12.2026)

- Цель: `C:\AutoClaw\CONBAT_BSL_WIZARD_V2`, версия 2.8.51 → 2.9.0, WinForms,
  .NET 11, C# 15, **решения `.sln` в корне нет**, четыре `.csproj`; выбран
  `Source.15.Tests\Source.15.Tests.csproj` (он строит основной `Source.15`).
- Запуск:

```powershell
& 'C:\Program Files\MultiTool\resources\skill-runtime\multitool-node.cmd' `
  --skill csharp-code-review csharp-review.cjs 'C:\AutoClaw\CONBAT_BSL_WIZARD_V2' `
  --dotnet 'C:\tools\dotnet11\dotnet.exe' --analysis-mode Recommended `
  --out 'C:\AutoClaw\CONBAT_BSL_WIZARD_V2\artifacts\csharp-review'
```

- Конвенции: legacy-имена (`my_com`, `PRINAT_DAN`, `connect`, `ZAPIS_OTH`),
  кириллические идентификаторы, смешанный регистр полей; XML-документация не
  включена, file-scoped namespace, несколько типов в файле. Автоподавление:
  `SA1300/1306/1307/1309/1310/1313/1315`, `SA1633`, `SA1200`, `SA1402/SA1649`,
  `SA0001/SA1600–SA1651`.
- База до правок 2.9.0: `build\verify.ps1 -Clean` — 259 файлов гигиены, 0 ошибок,
  8 предупреждений CS (4 уникальных: CS0114, CS0108, CS0169, CS0414), 929 тестов.
- Первый полный прогон без naming-подавлений: автофиксы сломали сборку
  (117 ошибок CS1061: `my_com`, `PRINAT_DAN`, `connect`), откат; после
  добавления подавлений ещё 22 ошибки CS1739 (`ZAPIS_OTH`) — сработала
  защитная сетка для `SA1313/SA1315`.
- Рабочий прогон (`--skip-tests`): до автофиксов 10 907 диагностик, применено
  9 746, изменено 192 файла; после автофиксов и whitespace — 1 161 диагностика
  (безопасность 7, надёжность/производительность 561, стиль 588).
- Подтверждённые и исправленные в 2.9.0 находки:
  - `S6444` ×6 (regex без таймаута): `COM.cs:216`, `ReportDocument.cs:106,108,111,114`,
    `StationFileRegistry.cs:28` → добавлен конечный `matchTimeout` (1 с; в COM —
    статическое `NonDigits` с таймаутом);
  - `S5332` `Form1.cs:890` — `http://www.conbat.ru` → `Branding.SiteUrl`
    (`https://conbat.ru/`, HTTPS проверен: 200 после редиректа);
  - компиляторные CS0114 (`V5Exception.Data`), CS0108 (`Form1.Margin` → `LayoutMargin`),
    CS0169 (`Form2.VREM_DAT`), CS0414 (`Form1.CONNECT`, сохранён для reflection-тестов,
    подавлен точечно), CS0067 (тестовая заглушка `DataReceived`).
- Оставшиеся категории — в основном шум тестов и стиль: `CA1305` (176, культура
  `ToString`), `CA1707` (170, подчёркивания в именах тестов), `CA1861` (69),
  `SA1401` (29, публичные поля legacy), `RCS1146` (36), `S3881`/`CA1816` (dispose
  в тестовых контейнерах). Финальные счётчики после правок 2.9.0 — в
  `REPORT-V2.9.0.md`.
- Грабли прогона: helper с `-warnaserror` падал на 4 штатных CS-предупреждениях;
  временный путь `MVD~1.AMD` (8.3) заставлял `dotnet format` молча ничего не
  делать; `dotnet format` по `.csproj` не форматирует `ProjectReference`;
  SARIF-пути через короткий путь теряли каталог (`COM.cs:216` вместо
  `Source.15/COM.cs:216`) — исправлено `realpath`-нормализацией и относительными
  целями.

## CI-пример (отдельные шаги)

```yaml
- name: Restore
  run: dotnet restore
- name: Build (compiler errors)
  run: dotnet build --no-restore --no-incremental -p:RunAnalyzers=false
- name: Auto-fix style analyzers
  run: dotnet format analyzers --no-restore --exclude-diagnostics S1172
- name: Security scan
  run: dotnet build --no-restore --no-incremental -p:RunAnalyzers=true -p:AnalysisMode=Recommended
- name: Verify formatting (last)
  run: dotnet format whitespace --verify-no-changes --no-restore
- name: Test
  run: dotnet test --no-build
```

## Диагностика проблем

| Симптом | Причина | Что делать |
|---|---|---|
| `Нужен .NET SDK X (из global.json)` | закреплённого SDK нет в PATH | `--dotnet <exe>` или `CSHARP_REVIEW_DOTNET` |
| `error NU1008` | Central Package Management | скрипт уже пишет `PackageVersion`; если конфликт остался — проверь `Directory.Packages.props` |
| после шага 3 `CS1501`/`CS0246` | автофикс удалил/переименовал член | скрипт откатывает; исключи правило через `--exclude-diagnostics` |
| тесты упали после автофиксов | фикс изменил поведение (rename/reflection) | `--no-autofix` или исключение правила; смотри `auto-fixes.patch` |
| `dotnet format whitespace` exit 2 | есть расхождения форматирования | скрипт применяет форматирование и перепроверяет; вручную — `dotnet format whitespace` |
| `Unable to fix SA1601. Code fix … doesn't support Fix All` | ограничение StyleCop | правило остаётся ручным |
| `Value cannot be null (Parameter 'path1')` при restore | в сессии нет `APPDATA`/`LOCALAPPDATA` | скрипт выставляет их сам; для ручного запуска задай переменные |
| `dotnet format` выходит 0, но не меняет ни одного файла | абсолютный путь через короткое имя 8.3 (`MVD~1.AMD`) или форматируется только тестовый проект | helper использует относительные цели и `ProjectReference`; вручную — `cd` в рабочую копию и относительный путь к `.csproj` |
| после шага 3 `CS1061`/`CS1739` на старых именах | naming-фикс StyleCop переименовал член/параметр в одном проекте | не отключай автоподавление `SA13xx`; проверь `autofix.excluded` и `autofix.compileErrors` в JSON |
