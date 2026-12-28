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

`dotnet format analyzers` печатает `Unable to fix <ID>. No associated code fix
found` — это нормально: такие правила остаются в отчёте как ручные.

## Автоподавление конвенций (алгоритм в скрипте)

Перед шагом 1 скрипт смотрит до 400 `.cs`-файлов рабочей копии:

- `SA1101` — если `this.` встречается менее чем в 15 % файлов;
- `SA1309` — если приватных полей с `_` ≥ 15 и их вдвое больше, чем без `_`;
- `SA1633` — если файловых заголовков (строка `copyright` в первых 500 байтах) нет в ≥ 85 % файлов;
- `SA1200` — если >30 % файлов используют `namespace X;` (file-scoped);
- `SA1402`, `SA1649` — если >15 % файлов содержат 2+ объявления типов;
- `SA0001`, `SA1600–SA1651` — если нигде не включён `<GenerateDocumentationFile>true</GenerateDocumentationFile>`.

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

## CI-пример (отдельные шаги)

```yaml
- name: Restore
  run: dotnet restore
- name: Build (compiler errors)
  run: dotnet build --no-restore --no-incremental -warnaserror -p:RunAnalyzers=false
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
