import { Download, FileUp, HardDriveDownload } from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { Alert, Button, Field, Panel, Select } from "../../components/ui";
import { useDbData, useDbInvalidate } from "../../db/hooks";
import {
  type BackupFile,
  CSV_EXPORT_OPTIONS,
  type CsvExportKind,
  downloadBackupJson,
  downloadCsv,
  formatBackupError,
  formatBackupTimestamp,
  importBackup,
  parseBackupJson,
  shouldRemindBackup,
  summarizeBackup,
} from "../../lib/backup";
import { formatNutrient } from "../../lib/nutrition";

type BusyState = "json" | "csv" | "import" | null;

function restoredSummary(backup: BackupFile): string {
  const data = backup.data;
  return `Възстановени: ${data.diaryEntries.length} записа в дневника, ${data.supplementLogs.length} отметки за добавки, ${data.goals.length} цели, ${data.recipes.length} рецепти, ${data.measurements.length} измервания, ${data.mealPlans.length} плана и ${data.groceryItems.length} продукта за пазаруване.`;
}

export function BackupSection() {
  const invalidate = useDbInvalidate();
  const { data: backupRows = [] } = useDbData<{ value: string }>(
    ["settings", "last-backup"],
    "SELECT value FROM settings WHERE key = 'last_backup_at'",
  );
  const lastBackupAt = backupRows[0]?.value ?? null;
  const remind = shouldRemindBackup(lastBackupAt);

  const [busy, setBusy] = useState<BusyState>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [csvKind, setCsvKind] = useState<CsvExportKind>("diary");
  const [importPreview, setImportPreview] = useState<BackupFile | null>(null);
  const [importFileName, setImportFileName] = useState<string>("");
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmChecked, setConfirmChecked] = useState(false);

  const handleJsonExport = async () => {
    setBusy("json");
    setError(null);
    setStatus(null);
    try {
      const { filename } = await downloadBackupJson();
      await invalidate();
      setStatus(`JSON резервното копие е изтеглено като ${filename}.`);
    } catch (caught) {
      setError(formatBackupError(caught));
    } finally {
      setBusy(null);
    }
  };

  const handleCsvExport = async () => {
    setBusy("csv");
    setError(null);
    setStatus(null);
    try {
      const filename = await downloadCsv(csvKind);
      await invalidate();
      setStatus(`CSV файлът е изтеглен като ${filename}.`);
    } catch (caught) {
      setError(formatBackupError(caught));
    } finally {
      setBusy(null);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    input.value = "";
    setImportError(null);
    setImportPreview(null);
    setConfirmChecked(false);
    setImportFileName(file.name);
    setStatus(null);
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      setImportPreview(parsed);
    } catch (caught) {
      setImportPreview(null);
      setImportError(formatBackupError(caught));
    }
  };

  const handleImport = async () => {
    if (!importPreview || !confirmChecked) {
      return;
    }
    setBusy("import");
    setError(null);
    setImportError(null);
    setStatus(null);
    try {
      const result = await importBackup(importPreview);
      await invalidate();
      setStatus(
        `${restoredSummary(importPreview)} Всички текущи потребителски данни бяха заменени.`,
      );
      setImportPreview(null);
      setConfirmChecked(false);
      setImportFileName("");
      setBusy(null);
      return result;
    } catch (caught) {
      setImportError(formatBackupError(caught));
    } finally {
      setBusy(null);
    }
    return undefined;
  };

  const closePreview = () => {
    setImportPreview(null);
    setImportError(null);
    setConfirmChecked(false);
    setImportFileName("");
  };

  const summary = importPreview ? summarizeBackup(importPreview) : [];

  return (
    <Panel>
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">Резервно копие</p>
        <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">
          Твоите данни, в твои ръце
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/55">
          Всичко живее само в този браузър. Ако изтриеш данните на браузъра или смениш устройството,
          без експорт информацията се губи. Редовното резервно копие е единственият начин да я
          запазиш.
        </p>
      </div>

      <div className="mt-5 rounded-2xl border border-ink/10 bg-canvas/60 p-4">
        <p className="text-sm font-semibold">
          Последно резервно копие:{" "}
          <span className="font-display text-lg">
            {lastBackupAt ? formatBackupTimestamp(lastBackupAt) : "още няма"}
          </span>
        </p>
        {remind ? (
          <div className="mt-3">
            <Alert tone="warning">
              {lastBackupAt
                ? "Последното резервно копие е от преди повече от 7 дни. Изтегли свеж JSON backup, за да не зависиш от браузъра."
                : "Още няма резервно копие. Изтегли JSON backup, за да можеш да възстановиш данните при нужда."}
            </Alert>
          </div>
        ) : (
          <p className="mt-2 text-xs text-ink/50">
            Копието е на по-малко от 7 дни. Продължавай да го обновяваш редовно.
          </p>
        )}
      </div>

      {error ? (
        <div className="mt-4">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      {status ? (
        <div className="mt-4">
          <Alert tone="info">{status}</Alert>
        </div>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <section
          aria-labelledby="backup-export-json"
          className="rounded-2xl border border-ink/10 bg-white/50 p-4 sm:p-5"
        >
          <h3 id="backup-export-json" className="font-display text-xl font-semibold">
            JSON резервно копие
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink/60">
            Пълен backup на профила, целите, историята, дневника, собствените храни, рецептите,
            ястията, теглото, мерките, водата, плановете, списъците и настройките. Вградената
            хранителна база (USDA и Open Food Facts) не се включва — тя се зарежда отделно.
          </p>
          <Button
            className="mt-4 w-full sm:w-auto"
            onClick={() => void handleJsonExport()}
            disabled={busy !== null}
          >
            <HardDriveDownload className="size-4" aria-hidden="true" />
            {busy === "json" ? "Изтеглям…" : "Изтегли JSON backup"}
          </Button>
        </section>

        <section
          aria-labelledby="backup-export-csv"
          className="rounded-2xl border border-ink/10 bg-white/50 p-4 sm:p-5"
        >
          <h3 id="backup-export-csv" className="font-display text-xl font-semibold">
            CSV експорт
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink/60">
            Таблични файлове за дневника, собствените храни, измерванията, теглото и водата. Удобни
            са за преглед в Excel или за собствен анализ.
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field label="Какво да изтегля" htmlFor="csv-kind" className="min-w-0 flex-1">
              <Select
                id="csv-kind"
                value={csvKind}
                onChange={(event) => setCsvKind(event.target.value as CsvExportKind)}
                disabled={busy !== null}
              >
                {CSV_EXPORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Button
              className="w-full sm:w-auto"
              onClick={() => void handleCsvExport()}
              disabled={busy !== null}
            >
              <Download className="size-4" aria-hidden="true" />
              {busy === "csv" ? "Изтеглям…" : "Изтегли CSV"}
            </Button>
          </div>
          <p className="mt-3 text-xs leading-5 text-ink/45">
            Файловете са UTF-8 с BOM, разделител запетая, десетична точка и CRLF окончания на
            редовете — отварят се коректно в Excel и таблични програми. Датите са във формат
            ДД.ММ.ГГГГ.
          </p>
        </section>
      </div>

      <section
        aria-labelledby="backup-import"
        className="mt-6 rounded-2xl border border-ink/10 bg-white/50 p-4 sm:p-5"
      >
        <h3 id="backup-import" className="font-display text-xl font-semibold">
          Възстановяване от JSON
        </h3>
        <p className="mt-2 text-sm leading-6 text-ink/60">
          Импортът <strong>заменя</strong> всички текущи потребителски данни с тези от копието.
          Вградените храни от USDA и Open Food Facts остават. Ако нещо се обърка, промените се
          отменят изцяло.
        </p>
        <Field
          label="JSON файл с резервно копие"
          hint="Приема се файл, изтеглен с „Изтегли JSON backup“."
          className="mt-4"
        >
          <input
            type="file"
            accept=".json,application/json"
            onChange={(event) => void handleFileChange(event)}
            disabled={busy !== null}
            className="block min-h-11 w-full min-w-0 cursor-pointer rounded-2xl border border-ink/15 bg-white/70 text-sm text-ink file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-full file:border-0 file:bg-ink file:px-4 file:text-sm file:font-bold file:text-paper hover:file:bg-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral disabled:opacity-50"
          />
        </Field>

        {importError ? (
          <div className="mt-4">
            <Alert tone="danger">{importError}</Alert>
          </div>
        ) : null}

        {importPreview ? (
          <div className="mt-5 space-y-4 rounded-2xl border border-sun/60 bg-sun/10 p-4">
            <div>
              <p className="text-sm font-bold">
                Преглед на резервното копие
                {importFileName ? `: ${importFileName}` : ""}
              </p>
              <p className="mt-1 text-xs leading-5 text-ink/60">
                Експорт: {formatBackupTimestamp(importPreview.exportedAt)} · версия на приложението{" "}
                {importPreview.appVersion} · схема {importPreview.schemaVersion}
              </p>
            </div>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-3">
              {summary.map((item) => (
                <li
                  key={item.key}
                  className="flex items-baseline justify-between gap-2 border-b border-ink/8 pb-1"
                >
                  <span className="min-w-0 text-ink/60">
                    {item.label}
                    {item.detail ? (
                      <span className="block text-[0.68rem] text-ink/40">{item.detail}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-semibold">{formatNutrient(item.count)}</span>
                </li>
              ))}
            </ul>
            <Alert tone="danger">
              Внимание: всички текущи данни в приложението — профил, цели, дневник, храни, рецепти,
              ястия, мерки, вода, планове, списъци и настройки — ще бъдат заменени с тези от файла.
              Това не може да бъде отменено без друго резервно копие.
            </Alert>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-6">
              <input
                type="checkbox"
                checked={confirmChecked}
                onChange={(event) => setConfirmChecked(event.target.checked)}
                disabled={busy !== null}
                className="mt-1 size-5 shrink-0 accent-forest"
              />
              <span>
                Разбирам, че текущите данни ще бъдат заменени и не могат да бъдат възстановени без
                друго резервно копие.
              </span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                onClick={() => void handleImport()}
                disabled={!confirmChecked || busy !== null}
              >
                <FileUp className="size-4" aria-hidden="true" />
                {busy === "import" ? "Възстановявам…" : "Възстанови от копието"}
              </Button>
              <Button variant="secondary" onClick={closePreview} disabled={busy !== null}>
                Отказ
              </Button>
            </div>
          </div>
        ) : null}
      </section>
    </Panel>
  );
}
