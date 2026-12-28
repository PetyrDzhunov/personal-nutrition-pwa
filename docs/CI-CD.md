# CI/CD и автоматичен deploy (T-018)

**Дата:** 28 декември 2026 г.  
**Статус:** активно; GitHub Pages е включен с Source = GitHub Actions. CI/CD #12 (commit `deb9310`) е зелен за Quality, E2E, Build и Deploy.  
**Свързани документи:** [архитектура](ARCHITECTURE.md), [backlog](BACKLOG.md), [инструменти и GitHub](TOOLING.md).

Този документ описва как се проверяват и публикуват промените по проекта. Целта е всяка нова функция да минава през едни и същи автоматични проверки, а след успешен merge към `main` сайтът да се обновява без ръчни стъпки.

Файлове по T-018:

- [`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml) — единственият CI/CD workflow;
- [`.github/PULL_REQUEST_TEMPLATE.md`](../.github/PULL_REQUEST_TEMPLATE.md) — шаблон за pull request;
- [`.github/ISSUE_TEMPLATE/feature_request.yml`](../.github/ISSUE_TEMPLATE/feature_request.yml) — форма за нова функция;
- [`.github/ISSUE_TEMPLATE/bug_report.yml`](../.github/ISSUE_TEMPLATE/bug_report.yml) — форма за бъг;
- [`.github/dependabot.yml`](../.github/dependabot.yml) — седмични PR-и за зависимости и Actions.

---

## 1. Обобщение

Workflow-ът се казва **CI/CD** и се стартира:

| Събитие | Условие | Какво се случва |
|---|---|---|
| `pull_request` | към `main` (отваряне, нов push, повторно отваряне) | `quality`, `build` и `e2e`; **без deploy** |
| `push` | към `main` (вкл. след squash merge) | `quality`, `build`, `e2e` и след тях **автоматичен deploy** към GitHub Pages |
| `workflow_dispatch` | ръчно от Actions | пълният pipeline; deploy само ако е пуснат от `main` |

```text
quality (lint, typecheck, unit) ──► build (dist) ──┐
                                                   ├──► deploy (само main, след зелени quality + build + e2e)
e2e (Playwright, Chromium) ────────────────────────┘
```

Всички job-ове работят на `ubuntu-latest`, инсталират зависимости с `pnpm install --frozen-lockfile`, използват Node 24 и pnpm 12.29.0. `build` зависи от `quality`, а `e2e` тече паралелно с тях.

Основни принципи:

- **Един workflow** — няма отделни „deploy“ workflow-и, които могат да се разминат с проверките.
- **Минимални права** — по подразбиране само `contents: read`. Правата `pages: write` и `id-token: write` съществуват само в `deploy` job-а.
- **Без тайни** — не са нужни PAT, npm токени или environment secrets (виж [раздел 10](#10-тайни-какви-не-са-нужни)).
- **Stable major тагове** на официалните Actions + Dependabot, който ги обновява през PR със същите проверки.

---

## 2. Какво се случва при pull request

Когато отвориш или обновиш PR към `main`:

1. Стартират три job-а:
   - **`Quality (lint, typecheck, unit)`** — `pnpm lint`, `pnpm typecheck`, `pnpm test`;
   - **`Build (dist)`** — изчаква `quality`, после `pnpm build`, проверява че `dist/index.html` съществува и качва артефакт `dist` (пази се 7 дни);
   - **`E2E (Playwright, Chromium)`** — `pnpm test:e2e` с Chromium (приемателни сценарии + SQLite/OPFS проверки); след това `pnpm build` и `PWA_PREVIEW=1 pnpm exec playwright test tests/e2e/pwa.spec.ts tests/e2e/app.spec.ts` проверяват production build, service worker и офлайн зареждане. При провал качва `playwright-report/` и `test-results/` като артефакт `playwright-report` (пази се 7 дни).
2. **Няма deploy.** `deploy` job-ът има условие да не се изпълнява при `pull_request`.
3. Нов push в същия PR **отменя** стария незавършил run (за да не се трупат опашки); последният commit винаги се проверява изцяло.
4. PR от fork получава само read-only `GITHUB_TOKEN` и няма достъп до тайни. Затова е използван `pull_request`, а не `pull_request_target` — кодът на PR не се изпълнява с права на базовата репо.
5. Dependabot PR-ите минават през абсолютно същите проверки.

PR може да се обедини само когато трите проверки са зелени — ако е включена branch protection (виж [раздел 8](#8-еднократни-настройки)).

---

## 3. Какво се случва при merge към `main`

1. Push-ът към `main` стартира същите `quality`, `build` и `e2e` проверки.
2. Едва когато **и трите** са успешни, `deploy` job-ът:
   - изтегля артефакта `dist` от същия run;
   - `actions/configure-pages` прочита конфигурацията на Pages;
   - `actions/upload-pages-artifact` пакетира `dist/` като официалния Pages артефакт;
   - `actions/deploy-pages` публикува сайта (с OIDC токен чрез `id-token: write`).
3. Deploy-ът е в environment **`github-pages`** и URL-ът на сайта се показва в job-а и в deployment-а.
4. Адресът на сайта е **<https://petyrdzhunov.github.io/personal-nutrition-pwa/>** (проектен сайт на публичното repo `PetyrDzhunov/personal-nutrition-pwa`).
5. Ако някоя проверка е червена, deploy **не се** изпълнява и на сайта остава последната успешна версия.

Конкурентност:

- при `main` нов push **не отменя** вече стартирал run; изчаква го, за да не се прекъсне production deploy;
- deploy job-ът има отделна група `pages` с `cancel-in-progress: false` — възможен е само един deploy наведнъж (официалният модел на GitHub Pages);
- ако два push-а дойдат бързо един след друг, първият може да се деплойне, а вторият да го замести след успешни проверки.

> Веднага след deploy PWA може да показва стара версия от service worker кеша. Направи refresh (при нужда частичен/hard refresh) или затвори и отвори приложението. Механизмът за обновяване на service worker се настройва в T-001 (`vite-plugin-pwa`).

---

## 4. Ръчен deploy и повторение на run

**Ръчен deploy:**

1. Отвори repo → **Actions** → workflow **CI/CD** → **Run workflow**.
2. Избери branch **`main`** и натисни **Run workflow**.
3. Изчакай `quality`, `build` и `e2e`; после `deploy` се изпълнява автоматично и публикува текущия `main`.

Ако пуснеш `workflow_dispatch` от друг branch, проверките се изпълняват, но `deploy` се пропуска (условието изисква `refs/heads/main`).

**Повторение след временен проблем** (мрежов fail, паднал runner): Actions → отвори run-а → **Re-run failed jobs** (или **Re-run all jobs**). При `main` това билдва и деплойва отново същия commit.

---

## 5. Как се добавя нова функция — стъпка по стъпка

### 1. Issue

Отвори **New issue** и избери:

- **Нова функция** — попълни проблема/нуждата, предложението, критериите за готовност и областта;
- **Докладване на бъг** — какво се случва, очаквано поведение, стъпки, среда.

Шаблоните са на български и автоматично слагат етикет `type:feature` или `type:bug`. Ако етикетите още не съществуват, създай ги или ги добави в T-017. Не включвай лични хранителни данни, резервни копия, токени или пароли.

### 2. Branch от актуален `main`

```powershell
git switch main
git pull --ff-only
git switch -c feature/kratko-ime
```

Един branch за един issue; името може да е `feature/…` или `ticket-xxx-…` (виж [BACKLOG.md](BACKLOG.md)).

### 3. Малки промени

- Променяй малко и фокусирано; отделяй рефакторинга от новата функция.
- Добавяй **Vitest** тестове за изчисления, импорт/експорт, планер и рецепти; **Playwright** сценарий за основни потребителски потоци при UI промяна.
- Обновявай документацията, ако промяната засяга поведение, обхват или решения.
- Commit съобщения: `Refs T-xxx` (локално) или `Closes #NN` (за GitHub issue).
- Не комитвай тайни, лични хранителни данни, `.env`, големи сурови експорти или `dist/`.

### 4. Локални проверки (преди push)

```powershell
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build

# Еднократно на машината (на Linux CI ползва --with-deps):
pnpm exec playwright install chromium
pnpm test:e2e
```

Ако си променил зависимости, пусни `pnpm install` (без `--frozen-lockfile`), за да обновиш `pnpm-lock.yaml`, и комитни lockfile-а. CI използва Node 24, а локално може да е Node 26 — избягвай API-та, които съществуват само в по-новия Node.

### 5. Push и Pull Request

```powershell
git push -u origin feature/kratko-ime
```

Отвори PR към `main`. Попълни [шаблона](../.github/PULL_REQUEST_TEMPLATE.md):

- кратко описание и връзка към issue (`Closes #NN` в описанието или commit-а);
- как е тествано;
- screenshot-и „преди/след“ (мобилен ~360 px и десктоп) при UI промяна — без лични данни;
- checklist-а.

### 6. Зелен CI

Следи PR → **Checks** (или Actions → CI/CD). Всички тези проверки трябва да са зелени:

- `Quality (lint, typecheck, unit)`
- `Build (dist)`
- `E2E (Playwright, Chromium)`

Ако нещо е червено: отвори лога на job-а, поправи, push-ни нов commit. Новият push автоматично отменя стария run на PR-а.

### 7. Преглед и squash merge

Прегледай diff-а (и поискай ревю, ако има кой). След това **Squash and merge** → потвърди → изтрий branch-а. Squash merge оставя `main` линеен и една промяна = един commit, което прави rollback лесен. `Closes #NN` затваря issue-то автоматично.

### 8. Автоматичен deploy

Merge-ът в `main` стартира нов CI/CD run. След зелени `quality`, `build` и `e2e` deploy-ът е автоматичен — не се натиска нищо друго.

### 9. Проверка на резултата

1. Actions → **CI/CD** → последният run на `main` → виж жълто/зелено и `Deploy to GitHub Pages`.
2. Отвори <https://petyrdzhunov.github.io/personal-nutrition-pwa/> (при нужда refresh заради PWA кеша).
3. Провери новата функция на реалния HTTPS адрес, включително на телефон/инсталирана PWA, ако е приложимо.
4. Ако нещо не е наред на `main` — виж [rollback](#7-rollback).

---

## 6. Къде да видиш резултата и артефактите

| Какво | Къде |
|---|---|
| Статус на проверките | PR → **Checks**, или repo → **Actions** → **CI/CD** |
| Подробни логове | Actions → run → job → стъпките |
| `dist` артефакт (7 дни) | Actions → run → **Artifacts** → `dist` (качва се при всеки успешен `build`, вкл. на PR) |
| Playwright отчет, screenshot-и, trace | Actions → run → **Artifacts** → `playwright-report` (само при провал на E2E; вътре са `playwright-report/index.html` и `test-results/`) |
| Deploy и URL | run → job `Deploy to GitHub Pages`; environment **github-pages** в repo → **Environments**; deployment история |
| Публичен сайт | <https://petyrdzhunov.github.io/personal-nutrition-pwa/> |
| Зависимости | Dependabot PR-и в списъка с PR-и (със същите проверки) |

HTML отчетът на Playwright се сваля като zip и се отваря локално (`index.html`), защото artifact-ите не са публичен сайт.

---

## 7. Rollback

Предпочитаният начин е **revert през PR**, а не force-push или ръчна редакция на `main`.

**Вариант А — през GitHub UI:**

1. Отвори обединения PR, който искаш да върнеш.
2. Натисни **Revert** (създава branch и revert PR).
3. Изчакай зелените проверки и направи **Squash and merge**.
4. Автоматичният deploy публикува предишното състояние.

**Вариант Б — локално:**

```powershell
git switch main
git pull --ff-only
git switch -c revert/kratko-ime
git revert <sha-на-commit-а-в-main>
git push -u origin revert/kratko-ime
```

Отвори PR към `main`, изчакай зеления CI и го обедини. При squash merge всеки PR е един commit в `main`, затова `git revert <sha>` връща цялата промяна на този PR. Ако връщаш няколко последователни PR-а, revert-вай в обратен ред (или няколко SHA-та в един revert commit).

**Спешен временен вариант:** Actions → намери последния успешен run на `main` → **Re-run all jobs**. Това билдва и деплойва отново неговия commit. Ползвай го само като временна мярка: не създава revert commit, следващият push към `main` ще върне новата версия и историята остава „счупена“.

Важно за данните: приложението пази данните локално в браузъра. Rollback на кода не изтрива потребителските данни, но ако нова версия е приложила необратима миграция на локалната SQLite схема, стара версия може да не работи с новите данни. Затова миграциите трябва да са съвместими назад или промяната да се прави само след експорт на резервно копие.

---

## 8. Еднократни настройки

### 8.1. Публично repository

Repo: **`PetyrDzhunov/personal-nutrition-pwa`**, видимост **public**. Само тогава Pages и Actions за публични repo са безплатни (виж [раздел 9](#9-разходи)).

### 8.2. GitHub Pages — Source = GitHub Actions

> **Изпълнено на 29.12.2026:** Source е превключен на **GitHub Actions**, CI/CD run #12 е минал успешно и е публикувал първата пълна версия на <https://petyrdzhunov.github.io/personal-nutrition-pwa/>. Долното описание остава като справка при пресъздаване на репозиторито.

Направи това **веднъж, преди първия deploy**:

1. Repo → **Settings** → **Pages**.
2. **Build and deployment** → **Source** → избери **GitHub Actions**.
3. Ако GitHub предложи шаблони за workflow, не избирай нищо — ние вече имаме `.github/workflows/ci-cd.yml`.

Това е нужно, защото workflow-ът **умишлено не използва** `enablement: true` на `actions/configure-pages`: според официалния `action.yml` тази опция изисква токен **различен от `GITHUB_TOKEN`** (PAT с `repo`/Pages write или GitHub App с `administration:write` и `pages:write`). Това би означавало ръчна тайна, която проектът не иска.

Ако Pages още не е включен:

- PR проверките (`quality`, `build`, `e2e`) продължават да минават;
- `deploy` job-ът ще падне на стъпката **Configure GitHub Pages** със съобщение от вида „Get Pages site failed. Please verify that the repository has Pages enabled and configured to build using GitHub Actions…“;
- след като запазиш Source = GitHub Actions, пусни отново run-а (**Re-run failed jobs**) или нов push/`workflow_dispatch` от `main`.

Environment-ът **`github-pages`** се създава автоматично при първия deploy.

### 8.3. Опционално: защита на environment `github-pages`

Repo → **Settings** → **Environments** → **github-pages** → **Deployment branches and tags**: ограничи до `main` (или „Protected branches only“). Така дори при бъдеща промяна на workflow-а deploy към production няма да тръгне от друг branch. Workflow-ът вече има собствена проверка за `refs/heads/main`. Можеш да добавиш и required reviewers, но тогава всеки deploy ще чака ръчно одобрение.

### 8.4. Опционално, но препоръчително: branch protection за `main`

Repo → **Settings** → **Branches** (или **Rules** → **Rulesets**) → правило за `main`:

- **Require a pull request before merging** — без директен push;
- **Require status checks to pass before merging** → избери:
  - `Quality (lint, typecheck, unit)`
  - `Build (dist)`
  - `E2E (Playwright, Chromium)`
- по избор: **Require branches to be up to date before merging**, **Require linear history**, забрана на force push и изтриване на branch-а.

Не добавяй `Deploy to GitHub Pages` като required check за PR — той не се изпълнява при PR и PR-ът ще чака вечно. Проверките се появяват в списъка за избор след първия успешен run.

### 8.5. Опционално: сигурност на зависимостите

Repo → **Settings** → **Code security**: включи **Dependabot alerts** и **Dependabot security updates** (безплатни). Те са отделни от [`.github/dependabot.yml`](../.github/dependabot.yml), който прави седмични PR-и за нови версии.

`dependabot.yml` не задава custom `labels`: Dependabot сам създава default етикетите си (`dependencies` и етикет за екосистемата). Ако се добави изричен `labels` списък, всички посочени етикети трябва вече да съществуват в repo, иначе Dependabot няма да отвори PR.

### 8.6. Ако repo-то или адресът се сменят

Адресът на Pages зависи от името на repo-то (project site). Ако repo-то бъде преименувано или се добави custom domain, трябва да се обнови `base` в `vite.config.ts` (виж [раздел 12](#12-договор-към-t-001-какво-трябва-да-осигури-scaffold-ът)), за да зареждат правилно asset-ите, manifest-ът и service worker-ът.

---

## 9. Разходи

**0 лв./мес.** за избраната схема:

- **GitHub Actions** — за публично repository стандартните GitHub-hosted runner-и (`ubuntu-latest`) са безплатни и без месечен лимит на минутите;
- **GitHub Pages** — безплатен за публично repository;
- **Dependabot** — безплатен;
- няма платени runner-и, външни услуги, хранилища или API-та.

Реални ограничения (меки лимити на GitHub, не разходи): публикуван сайт до 1 GB, ~100 GB трафик на месец, разумна честота на deploy-и; Actions cache е с лимит 10 GB на repo и неактивни записи се изчистват. Артефактите в този workflow се пазят 7 дни. При преминаване към private repo безплатните минути на Actions са ограничени и Pages зависи от плана — това не е избраната схема.

---

## 10. Тайни: какви НЕ са нужни

Не са нужни и не трябва да се добавят:

- PAT / `PAGES_TOKEN` / GitHub App токен (включително за `enablement: true`);
- npm токен (всички пакети са публични);
- Playwright или browser secrets;
- environment secrets за `github-pages`;
- каквито и да е `.env` стойности за build-а.

Какво се използва вместо това:

- **`GITHUB_TOKEN`** — автоматичен, временен токен за всеки run, с права само колкото е зададено в `permissions`. В `quality`, `build` и `e2e` е само `contents: read`. В `deploy` — `pages: write` + `id-token: write` (нужни на `deploy-pages` за OIDC).
- **Dependabot** — работи със собствените си автоматични токени в рамките на GitHub; не изисква секрети от нас.

Никога не записвай тайни, токени или лични хранителни данни в Git, документация, issue, PR описания, screenshot-и или логове.

---

## 11. Използвани Actions (проверени на 28.12.2026)

Всички версии са проверени чрез GitHub REST API (`releases/latest`) и чрез `action.yml` на съответния major таг. Използват се **стабилни major тагове** — получават автоматично patch/minor поправки и са препоръчаният от GitHub начин за официалните Actions. Dependabot следи `github-actions` седмично и отваря PR при нов major; PR-ът минава през пълния CI преди merge.

| Action | Таг във workflow | Последна версия към 28.12.2026 | Роля |
|---|---|---|---|
| [`actions/checkout`](https://github.com/actions/checkout) | `@v7` | v7.0.1 | checkout на кода (`persist-credentials: false`) |
| [`pnpm/action-setup`](https://github.com/pnpm/action-setup) | `@v6` | v6.1.1 | инсталира pnpm 12.29.0 и кешира pnpm store (`cache: true`) |
| [`actions/setup-node`](https://github.com/actions/setup-node) | `@v7` | v7.2.0 | Node 24; без втори cache (pnpm кешът е от pnpm action-а) |
| [`actions/cache`](https://github.com/actions/cache) | `@v6` | v6.1.0 | кеш на Playwright браузърите (`~/.cache/ms-playwright`) |
| [`actions/upload-artifact`](https://github.com/actions/upload-artifact) | `@v7` | v7.0.2 | качва `dist` и Playwright отчета |
| [`actions/download-artifact`](https://github.com/actions/download-artifact) | `@v8` | v8.0.2 | изтегля `dist` в deploy job-а |
| [`actions/configure-pages`](https://github.com/actions/configure-pages) | `@v6` | v6.0.0 | конфигурира/чете GitHub Pages (без `enablement`) |
| [`actions/upload-pages-artifact`](https://github.com/actions/upload-pages-artifact) | `@v5` | v5.0.1 | пакетира `dist/` като Pages артефакт |
| [`actions/deploy-pages`](https://github.com/actions/deploy-pages) | `@v5` | v5.0.1 | публикува сайта в GitHub Pages |

Защо major тагове, а не SHA: по-лесна поддръжка и автоматични поправки; Dependabot покрива major upgrade-ите. Ако някога се наложи по-строга верига на доставки, може да се пин-нат пълни commit SHA-та и Dependabot да ги обновява — workflow-ът не зависи от друго.

Проверени факти за Pages:

- `actions/configure-pages` има вход `enablement` (по подразбиране `false`). `enablement: true` изисква токен извън `GITHUB_TOKEN`; затова не се използва.
- Без `enablement` и без включен Pages action-ът се проваля на `GET /repos/{owner}/{repo}/pages` — затова стъпките за Pages са само в `deploy` job-а и не блокират PR проверките.
- Официалният starter workflow за Pages използва същите три action-а, environment `github-pages` и concurrency група `pages` с `cancel-in-progress: false`.

Полезни връзки:

- [GitHub Pages — конфигуриране на publishing source (GitHub Actions)](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-with-a-custom-github-actions-workflow)
- [GitHub Actions — billing/limits за публични repo](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [GitHub Pages — лимити](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
- [Dependabot options reference](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference)

---

## 12. Договор към T-001: какво трябва да осигури scaffold-ът

Workflow-ът е готов, но няма да мине, докато T-001 не осигури следното.

| Изискване | Защо / бележка |
|---|---|
| `package.json` → `packageManager: "pnpm@12.29.0"` | трябва да съвпада с `PNPM_VERSION` в workflow-а, иначе `pnpm/action-setup` спира с грешка за две версии; алтернативата е да се махне `version` от workflow-а, но тогава полето е задължително |
| Комитнат `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` пада без lockfile или при разминаване с `package.json` |
| Node 24 съвместимост (локално 26) | CI изпълнява `NODE_VERSION: '24'`; по избор добави `engines` в `package.json` |
| script `lint` | Biome проверка **без** автоматично поправяне; ненулев exit код при проблем |
| script `typecheck` | `tsc --noEmit` (или еквивалент без emit); ненулев exit при грешка |
| script `test` | Vitest в **единичен run** (напр. `vitest run`), не watch режим; ненулев exit при провал |
| script `test:e2e` | `playwright test`; Playwright сам вдига сървъра чрез `webServer`; отчет `playwright-report/`, screenshot-и/trace в `test-results/`; **само Chromium** (или Chromium project при `CI`), защото CI инсталира само него |
| script `build` | production build в `dist/` с `dist/index.html`, manifest и service worker; работи без тайни и без мрежови достъп по време на build |
| script `dev` | локален dev сървър |
| Vite `base` за Pages | project site → `base: '/personal-nutrition-pwa/'` (или относителен base, ако е съвместим с PWA); hash router според [ARCHITECTURE.md](ARCHITECTURE.md); manifest `start_url`/`scope` и service worker scope съобразени с base |
| Playwright конфигурация | `use.baseURL` сочи към `webServer`-а; CI-friendly `retries`/`workers`; без зависимост от реална камера, външен интернет или реални потребителски данни; за офлайн тест използвай `context.setOffline()` и синтетични данни |
| E2E без реален хардуер | баркод скенерът да може да се тества с фалшиво устройство/файл или ръчно въвеждане; SQLite WASM/OPFS работи в headless Chromium |
| `.gitignore` | вече игнорира `dist/`, `playwright-report/`, `test-results/`, `node_modules/`, `.env*` |

Не са нужни промени в workflow-а за нова функция: стига тя да минава през същите scripts и проверки.

Ако някой script липсва, съответният job ще падне с ясно `ERR_PNPM_NO_SCRIPT`/`Missing script` съобщение — това е сигнал, че scaffold-ът не покрива договора.

---

## 13. Рискове и мерки

| Риск | Мярка / какво да правиш |
|---|---|
| Pages не е включен или Source е „Deploy from a branch“ | еднократна настройка Source = GitHub Actions; PR проверките не зависят от нея; deploy пада с ясно съобщение |
| Липсващ script, lockfile или разминаване на pnpm версията | договорът в [раздел 12](#12-договор-към-t-001-какво-трябва-да-осигури-scaffold-ът); грешките са видими в първия PR |
| Грешен `base` на Vite → бяла страница/404 за asset-и на Pages | провери URL-а след първия deploy; hash router избягва 404 при deep links; `start_url`/scope на PWA да съвпадат |
| Flaky E2E или среда без камера/OPFS в headless | синтетични данни, retries, Chromium-only, `setOffline`, fake media device; E2E не зависи от външни мрежи |
| Стар PWA кеш след deploy | refresh/затваряне и отваряне; update flow на `vite-plugin-pwa` в T-001/T-014 |
| Rollback след миграция на локалната база | пази съвместимост на миграциите/експорт; revert на код не връща данните |
| Промяна във workflow-а, която минава PR, но чупи deploy | PR пуска workflow-а от PR-а с read-only токен; `workflow_dispatch` от branch проверява checks без deploy; след merge следи първия deploy; deploy job-ът е само официалните Pages стъпки |
| Нов major на Action с променено поведение | Dependabot PR минава пълния CI; преглеждай release notes преди merge |
| Дълга опашка при много push-ове към `main` | `cancel-in-progress: false` за `main` пази production deploy; старите чакащи run-ове се заменят от по-новия |
| Артефакти с лични данни | E2E използва само синтетични данни; не качвай реални резервни копия като artifacts; отчетите се пазят 7 дни |

---

## 14. Локална валидация на промени по workflow-а (по избор)

```powershell
# YAML синтаксис (Node, с пакета `yaml`):
node -e "const fs=require('fs');const YAML=require('yaml');for(const f of ['.github/workflows/ci-cd.yml','.github/dependabot.yml','.github/ISSUE_TEMPLATE/feature_request.yml','.github/ISSUE_TEMPLATE/bug_report.yml']){YAML.parse(fs.readFileSync(f,'utf8'));console.log('OK',f)}"

# actionlint (ако е инсталиран; проверява workflow изразите и синтаксиса):
actionlint .github/workflows/ci-cd.yml
```

Тези проверки са ориентир — истинската проверка е първият run в GitHub Actions.
