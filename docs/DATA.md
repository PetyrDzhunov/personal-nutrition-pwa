# Хранителни данни и ETL pipeline

**Дата на изграждане:** 29.12.2026 г.
**Версия на seed:** `2026.12.29-1`
**Свързани документи:** [PROJECT-BRIEF.md](PROJECT-BRIEF.md) (секции 4 и 6), [ARCHITECTURE.md](ARCHITECTURE.md), [TOOLING.md](TOOLING.md).

Този документ описва възпроизводимия процес, с който се създава офлайн хранителната база
[`public/seed/foods.json`](../public/seed/foods.json) във формата, който приложението зарежда чрез
[`src/lib/seed.ts`](../src/lib/seed.ts) (`BASE_URL + seed/foods.json`).

## 1. Обобщение

| Показател | Стойност |
|---|---:|
| Общо храни | **21 611** |
| USDA (Foundation + SR Legacy + FNDDS) | **13 601** |
| Open Food Facts България (kaltrak-db pack) | **8 010** (всички редове от pack-а) |
| Размер на `foods.json` | **10 197 426 bytes** (~9,7 MiB) |
| SHA-256 на `foods.json` | `c74b6e0a72e3b40cc21c9e4d3764b68c8ac6afe21eb98d2976b09b80a38752d2` |
| USDA храни с български псевдоними | 11 365 |
| OFF храни с кирилско име | 4 977 |
| Български речник | 177 термина (`tools/data/bg_food_terms.json`) |

По източник/набор:

| Набор | Редове в източника | Включени | Забележка |
|---|---:|---:|---|
| USDA Foundation (`foundation_food`) | 436 в `food.csv` | 377 | 59 без енергийна стойност са пропуснати |
| USDA SR Legacy (`sr_legacy_food`) | 7 793 | 7 793 | всички имат енергия |
| USDA Survey/FNDDS (`survey_fndds_food`) | 5 432 | 5 431 | 1 без енергийна стойност е пропусната |
| Open Food Facts BG (kaltrak-db `bg.sqlite`) | 8 010 | 8 010 | 0 невалидни |

Не се включват Branded храни, изображения, ембединг вектори или други полета извън схемата.

## 2. Лицензи и атрибуция

- **USDA FoodData Central** — CC0 1.0 Universal (public domain). Данните са официалните CSV експорти
  от https://fdc.nal.usda.gov/download-datasets/.
- **Open Food Facts** — базата е под Open Database License (ODbL) 1.0, отделното съдържание е под
  Database Contents License (DbCL) 1.0. Използваният пакет е адаптираният `kaltrak-db` пакет за
  България, който сам посочва произход Open Food Facts. Текст за атрибуция:
  „Contains data from Open Food Facts, available under the Open Database License“.
- При публично разпространение на адаптираната база важи share-alike на ODbL. Лицензите и
  атрибуцията са записани и в `sources` на `foods.json`, и в `manifest.json`.

## 3. Фиксирани източници (lock файл)

Всички входове са фиксирани в [`tools/data/sources.lock.json`](../tools/data/sources.lock.json) —
точни URL-и, версии/дати, размери и SHA-256. Няма „latest“ адреси.

| Ключ | Версия | Дата (`source_updated_at`) | URL | Bytes | SHA-256 |
|---|---|---|---|---:|---|
| `usda_foundation` | `2025-12-18` | `2025-12-18` | `https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_foundation_food_csv_2025-12-18.zip` | 3 559 820 | `3850de85effd6d9aa471f48aab2a76c20f9bc5feb3f2f52c8ce693f9cf75d52b` |
| `usda_sr_legacy` | `2018-04` | `2018-04-01` | `https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip` | 6 074 592 | `b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0` |
| `usda_survey_fndds` | `2024-10-31` | `2024-10-31` | `https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_survey_food_csv_2024-10-31.zip` | 3 325 692 | `5ccc25ec2777a8982fbb61378a42f415316173eb11e48c9a8ba4cb19f5a4f29c` |
| `off_bg` | `v26.12.03` | `2026-12-03` | `https://github.com/mihai-stancu/kaltrak-db/releases/download/v26.12.03/bg.sqlite.zip` | 2 903 466 | `41d986b214f2a6cdeedacfc201e129f0c9246d6ad54fab0658e8456254821f1b` |

За kaltrak пакета се проверява и вътрешният `bg.sqlite`: 5 537 792 bytes, SHA-256
`a4a05ccb0152f100b0142164c718e951b99767dc4f01f0a10225a110c0c2a996`. ZIP digest-ът съвпада с
публикувания в release manifest на kaltrak-db.

**Забележки по избора на версии (проверено на 29.12.2026 г.):**

- Страницата на USDA предлага и по-нов Foundation архив `...foundation_food_csv_2026-10-29.zip`,
  но той е в нова, непълна схема (липсват `food.csv` и `food_nutrient.csv`; има само
  `foundation_food.csv`, `sub_sample_result.csv` и др.) и не може да се мапне по същите nutrient ID.
  Затова е фиксиран пълният `2025-12-18` експорт. SR Legacy няма по-нов официален CSV от `2018-04`,
  а FNDDS/Survey — от `2024-10-31`.
- Не се използва общият `FoodData_Central_csv_*.zip` (~480 MB, включва и Branded).
- **USDA не публикува контролни суми** на страницата си за изтегляне (проверено — няма checksum/
  sha256/md5). Затова размерът и SHA-256 в lock файла са записани при първото изтегляне
  (trust-on-first-use) и се проверяват при всяко пускане; допълнително всеки ZIP entry минава CRC
  проверка чрез `zipfile.testzip()`. Ключът `off_bg` има публикуван от kaltrak-db SHA-256 и той е
  задължителен.

## 4. Pipeline и скриптове

Всичко е в [`tools/data/`](../tools/data/) и използва само Python стандартната библиотека
(`urllib`, `zipfile`, `sqlite3`, `csv`, `json`, `hashlib`) — без pip пакети. Node скриптът използва
вече наличните в проекта `zod` (от `pnpm-lock.yaml`) и вграденото `node:sqlite`.

| Файл | Роля |
|---|---|
| `tools/data/sources.lock.json` | Фиксирани URL-и, версии, размери, SHA-256, `seed_version`, `generated_at` |
| `tools/data/bg_food_terms.json` | Ръчно поддържан речник български → английски за USDA псевдоними |
| `tools/data/fetch_sources.py` | Изтегляне/кеширане, проверка на размер + SHA-256, ZIP CRC, разархивиране |
| `tools/data/build_seed.py` | Трансформация към общата схема, запис на `foods.json` + `manifest.json` |
| `tools/data/validate_seed.py` | Валидация на контракта, бройки, дубли, лицензи, българско покритие |
| `tools/data/verify_seed.mjs` | Валидация със същата Zod схема + реални SQLite/FTS5 заявки в паметта |
| `tools/data/requirements.txt` | Забележка, че няма външни Python зависимости |

Стъпки (от корена на хранилището; локално `python` е Python 3.13, в CI също):

```powershell
python tools/data/fetch_sources.py      # download -> verify sha256/size -> CRC -> extract
python tools/data/build_seed.py         # transform -> write public/seed/foods.json + manifest.json
python tools/data/validate_seed.py      # Python контрактни проверки
pnpm install --frozen-lockfile --ignore-scripts
node tools/data/verify_seed.mjs         # Zod схема + SQLite/FTS5 заявки
```

- Суровите експорти и разархивираните файлове отиват в `.cache/food-data/` (игнорирана от Git чрез
  `.cache/` в `.gitignore`) и **не се комитват**.
- `fetch_sources.py` е идемпотентен: при валидно кеширано копие не тегли отново; `--force` тегли
  принудително; `--source KEY` избира отделен източник.
- Скриптът тегли с проверен TLS. При локален часовник/CA проблем (сертификатът изглежда изтекъл)
  има `--insecure-tls` (или `ALLOW_INSECURE_TLS=1`), който прави повторен опит без проверка на
  сертификата, но **пак налага фиксирания SHA-256**; в GitHub Actions не е нужен.
- Изходът е детерминиран: компактен JSON, стабилно сортиране (USDA по числов FDC ID в рамките на
  набор, OFF по `id`), без часовник от реалното време — `generated_at` и `seed_version` идват от
  lock файла. Промяна на входовете изисква нов `seed_version` (и `generated_at`) в lock файла.

## 5. Трансформация

### 5.1. USDA FoodData Central → общи полета за 100 г

- `source = "usda"`, `source_id = fdc_id`, `barcode = null`, `brand = null`.
- `name = name_original = description` (оригиналното английско описание, с нормализирани интервали).
- `category` — от `food_category.csv` (Foundation/SR Legacy) или от `wweia_food_category.csv` през
  `survey_fndds_food.wweia_category_number` (FNDDS).
- `source_license = "CC0 1.0"`, `source_updated_at` = датата на съответния набор от lock файла.

Хранителни стойности — `nutrient_id` в `food_nutrient.csv`:

| Поле | FDC ID (Foundation, SR Legacy) | FNDDS (`nutrient_nbr` в survey експорта) |
|---|---|---|
| Енергия kcal | `1008`, при липса `2047`, после `2048` | `208`, при липса `957`, после `958` |
| Протеин | `1003` | `203` |
| Мазнини | `1004` | `204` |
| Въглехидрати | `1005` | `205` |
| Фибри | `1079` | `291` |
| Захари | `2000`, при липса `1063` | `269`, при липса `269.3` |
| Натрий (mg) | `1093` | `307` |

Важно: FNDDS `food_nutrient.nutrient_id` използва старите номера (208, 203, 204, …), а не FDC ID;
мапването е през колоната `nutrient_nbr` на `nutrient.csv` от същия експорт. Всички използвани
енергийни ID-та са в KCAL.

Правила:

- `kcal_100g` е задължително и ≥ 0; храни без енергийна стойност се пропускат (59 Foundation + 1
  FNDDS). Храни с реално 0 kcal се запазват.
- Липсваща стойност → `null` (никога 0). Отрицателни стойности се третират като липсващи → `null`
  (в Foundation има 10 отрицателни `carbs` стойности; отчетени са в `manifest.build_stats`).
- Числата се закръглят до 2 знака; `salt_100g` се изчислява от натрия (`mg × 2.5 / 1000`, до 4
  знака), когато натрият е наличен; иначе `null`. USDA не дава захар/натрий за всички храни —
  липсите остават `null` (2 006 без захари, 755 без фибри, 91 без натрий).
- Foundation: `food.csv` съдържа 436 реда с `data_type = foundation_food`, а `foundation_food.csv`
  — 365; използвани са всички 436 валидни Foundation реда от `food.csv` (71 от тях са по-стари
  Foundation записи, които не са в краткия списък, но имат пълни данни). 377 имат енергия.

### 5.2. Open Food Facts България (kaltrak-db `bg.sqlite`, schema_version 1)

Реална схема (проверена в SQLite файла): таблица `foods` с колони `id, source, source_id, name,
name_en, lang, brand, barcode, kcal, protein, fat, carbs, fibre, portion_g, portion_name, lab,
country`; служебни таблици `meta` и `food_vec` (ембединг вектори — **не се използват**).
`meta` съдържа `pack = "bg"`, `country = "BG"`, `built_at = "2026-12-03T12:58:11+00:00"`,
`row_counts = {"off": 8010}`. Стойностите са за 100 г и вече са в kcal (README на пакета: kJ / 4.184
при само kJ), затова **не се преобразуват и не се закръглят**.

| Поле в seed | Източник в `foods` | Забележка |
|---|---|---|
| `source` | `"off"` | константа |
| `source_id` | `source_id` | уникален; равен на barcode в целия пакет |
| `barcode` | `barcode` / `source_id` | всички 8 010 са цифрови и уникални |
| `brand` | `brand` | `null` при празно |
| `name` | `name`, при нужда `name_en` | кирилско, ако някое от двете полета има кирилица; иначе оригиналното `name` |
| `name_original` | `name` | оригиналното име от пакета |
| `aliases` | `name_en`, `name`, `brand` | добавят се само ако са различни от `name`; без дубли (case-insensitive) |
| `category` | — | `null` (пакетът няма категория) |
| `kcal_100g`, `protein_100g`, `fat_100g`, `carbs_100g` | `kcal`, `protein`, `fat`, `carbs` | както са в пакета (за 100 г) |
| `fiber_100g` | `fibre` | `null` за 3 619 реда без фибри |
| `sugars_100g`, `sodium_100g`, `salt_100g` | — | `null` — пакетът не съдържа тези полета |
| `source_license` | `"ODbL 1.0 / DbCL 1.0"` | |
| `source_updated_at` | `"2026-12-03"` | дата на release `v26.12.03` / `built_at` |

Включени са всички валидни редове от пакета с неотрицателни стойности — 8 010 от 8 010 (нула
пропуснати, нула дублирани баркодове). Пропуснати са само `food_vec`/`foods_fts`/`portion_*`/
`country`/`lab`; снимки няма.

### 5.3. Български псевдоними за USDA

- Речникът [`tools/data/bg_food_terms.json`](../tools/data/bg_food_terms.json) съдържа **177**
  термина с варианти (ябълка, банан, домат, краставица, пилешки гърди, яйце, мляко, кисело мляко,
  ориз, овесени ядки, хляб, картоф, спанак, леща, боб, риба тон, сирене, кашкавал, краве масло,
  зехтин, мед, захар, брашно, макарони, пица, бургер, салата, супа и др.).
- Съвпадение само срещу английското `description` на USDA; българските форми се добавят в
  `aliases`, а `name`/`name_original` остават оригинала. Търсенето на кирилица намира USDA записи
  през `aliases`.
- Правила против фалшиви съвпадения:
  - `en` низовете изискват **цели токени** (в произволен ред) — „apple“ не хваща „pineapple“;
  - `start` изисква описанието да **започва** с токените (напр. `salt`, `sugar`, `honey`, `water`,
    `cream`, `butter`, `orange`, `cheese`) — рисковите общи думи се закачат само в началото;
  - `exclude` отменя съвпадението (напр. „butter“ не хваща „peanut butter“, „cream“ не хваща
    „ice cream“/„cream cheese“, „cucumber“ не хваща „pickles“, „sugar“ не хваща „sugar-apples“);
  - ако са зададени и `start`, и `en`, трябва да са изпълнени **и двете** (напр. „кашкавал“:
    описание започва с „cheese“ и съдържа cheddar/gouda/edam/swiss/…).
- Резултат: 11 365 USDA храни имат кирилски псевдоними (337 Foundation, 6 682 SR Legacy,
  4 346 FNDDS). Примерни заявки: „ябълка“ → 119 USDA записа (Apples, …; без ананас), „пилешки
  гърди“ → 66, „кисело мляко“ → 153, „кашкавал“ → 54, „зехтин“ → 6, „домат“, „сирене“ (754),
  „хляб“ (291), „ориз“ (450) и др.

## 6. Изходни файлове

### 6.1. `public/seed/foods.json`

Точно форматът от `src/lib/seed.ts` (`foodSeedSchema`):

```json
{
  "version": "2026.12.29-1",
  "generated_at": "2026-12-29T00:00:00Z",
  "sources": [{ "key": "...", "name": "...", "license": "...", "url": "...", "updated_at": "..." }],
  "foods": [
    {
      "source": "usda",
      "source_id": "321358",
      "barcode": null, "brand": null,
      "name": "Hummus, commercial", "name_original": "Hummus, commercial",
      "aliases": null, "category": "Legumes and Legume Products",
      "kcal_100g": 229, "protein_100g": 7.35, "carbs_100g": 14.9, "fat_100g": 17.1,
      "fiber_100g": 5.4, "sugars_100g": 0.34, "sodium_100g": 438, "salt_100g": 1.095,
      "source_license": "CC0 1.0", "source_updated_at": "2025-12-18"
    }
  ]
}
```

- `sources` в `foods.json` има 4 записа: `usda_foundation`, `usda_sr_legacy`,
  `usda_survey_fndds`, `off_bg`.
- Файлът е компактен UTF-8 JSON (кирилицата не е escape-ната) с нов ред накрая; всички 18 полета на
  всяка храна присъстват (липсващите са `null`), без извънредни ключове и без изображения.
- `version` е уникална (`2026.12.29-1`) и съвпада с manifest; при промяна на входовете се вдига в
  `sources.lock.json`.

### 6.2. `public/seed/manifest.json`

Съдържа: `schema`, `version`, `generated_at`, `foods_file`, `foods_bytes`, `foods_sha256`,
`total_foods`, `counts_by_source` (`usda`/`off`), `counts_by_dataset` (`usda_foundation`,
`usda_sr_legacy`, `usda_survey_fndds`, `off_bg`), подробен списък `sources` (URL, версия, дата,
лиценз, размер, SHA-256, за OFF и release/upstream URL и SQLite хеша), `licenses`, `attribution`,
`verification` (как са проверени източниците) и `build_stats` (пропуснати храни, отрицателни
стойности, брой храни с псевдоними).

## 7. Валидация

Изпълнена локално на 29.12.2026 г. върху реално изтеглените източници:

1. `fetch_sources.py` — размер + SHA-256 на всеки ZIP (и на `bg.sqlite`), CRC на всички ZIP
   entries; за kaltrak SHA-256 съвпада с публикувания (`41d986b2…`).
2. `validate_seed.py` — Python проверки: manifest ↔ foods (версия, SHA-256, bytes, бройки);
   задължителни/опционални полета и типове; неотрицателни крайни числа; липсващи полета; дублирани
   `(source, source_id)`; уникални OFF баркодове и всички 8 010 OFF реда включени; присъствие на
   трите USDA набора; лицензи и дати; ≥ 1 000 USDA с кирилски псевдоними; речник ≥ 80 термина;
   всички 28 задължителни български термина намират USDA запис; проверки против фалшиви съвпадения
   (ябълка/ананас, вода/water convolvulus, краве масло/peanut butter, сметана/cream cheese,
   краставица/pickles, захар/sugar-apples, мед/honey sausage, портокал/цветове и др.).
3. `verify_seed.mjs` — същата Zod схема като `src/lib/seed.ts` (огледално копие, защото `src/` е
   Vite модул и не се пипа); зарежда всички 21 611 храни в in-memory SQLite с таблица `foods` и
   FTS5 тригер като в приложението; пуска реални FTS5 заявки на кирилица („ябълка“, „пилешки
   гърди“, „кисело мляко“, „кашкавал“, „зехтин“, „домат“, „сирене“, „хляб“, „ориз“, „овесени ядки“,
   „мед“, „захар“, „брашно“, „макарони“, „пица“, „бургер“, „салата“, „супа“) и проверява, че всяка
   връща USDA резултат; търсене по баркод `0380021234577` → `[off] Кисело мляко Родопчанка 3.8%`
   (70 kcal/100 г); всички 8 010 OFF баркода са търсими.

## 8. GitHub Actions

Workflow: [`.github/workflows/build-food-seed.yml`](../.github/workflows/build-food-seed.yml)

- **Тригери:** `push` на `main` при промяна в `.github/food-seed/**` (marker файл
  [`.github/food-seed/trigger.txt`](../.github/food-seed/trigger.txt)) или ръчно
  `workflow_dispatch`.
- **Права:** `contents: write` (за commit/push); `persist-credentials: true` при checkout.
- **Стъпки:** checkout → Python 3.13 (`actions/setup-python@v7`) → pnpm 12.29.0 + Node 24 →
  `fetch_sources.py` → `build_seed.py` → `validate_seed.py` → `pnpm install --frozen-lockfile
  --ignore-scripts` → `node tools/data/verify_seed.mjs` → качване на артефакт `food-seed`
  (`foods.json` + `manifest.json`, 7 дни) → ако файловете са се променили, `git add`/`commit`/
  `push` с `GITHUB_TOKEN` и bot самоличност (`github-actions[bot]`).
- Маркерът е необходим, защото workflow не се тригва от промени в `tools/data/**` или `public/seed/**`.
  За нова версия: обнови `seed_version`/`generated_at` (и URL/хешове при нови източници) в
  `tools/data/sources.lock.json`, направи промяна в `.github/food-seed/trigger.txt` (или пусни
  workflow_dispatch) и workflow-ът ще презапише `public/seed/foods.json` и `manifest.json` в `main`.
  Ако seed-ът вече е актуален, workflow-ът не прави commit.
- Артефактът е резервен път за сваляне на големия JSON от runner-а; основният път е commit+push.

## 9. Ограничения и известни особености

- USDA имената остават на английски; българското търсене разчита на `aliases` от речника (не се
  превежда `name`). Речникът е ръчно поддържан и покрива често срещани храни, не всички описания.
- OFF пакетът на kaltrak-db е филтриран по качество (енергия > 0, налични протеин/мазнини/
  въглехидрати, разумно съответствие с макросите, име на езика на държавата или английски), затова
  не съдържа всички продукти на Open Food Facts с българска маркировка. Няма захари, натрий, сол и
  категория — те са `null`; липсващите стойности не се показват като 0.
- USDA не публикува официални контролни суми; интегритетът е осигурен чрез фиксирани размер/
  SHA-256 в lock файла + ZIP CRC. При първоначално изтегляне в нова среда SHA-256 се сравнява с
  фиксирания в lock файла (не се преизчислява).
- Няма изображения, ембединги, Branded храни, MyFitnessPal данни или външни заявки от
  приложението; всичко е офлайн в един JSON файл.
- FNDDS експортът е с `publication_date` 2022-10-28 в редовете, но release датата на архива е
  `2024-10-31`; за `source_updated_at` е използвана release датата.

## 10. Файлове, добавени от T-003/T-004

```text
tools/data/sources.lock.json
tools/data/bg_food_terms.json
tools/data/fetch_sources.py
tools/data/build_seed.py
tools/data/validate_seed.py
tools/data/verify_seed.mjs
tools/data/requirements.txt
.github/workflows/build-food-seed.yml
.github/food-seed/trigger.txt
docs/DATA.md
public/seed/foods.json
public/seed/manifest.json
```

Суровите източници и междинните файлове са в `.cache/food-data/` (не са в Git).
