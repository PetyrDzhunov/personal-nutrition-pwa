#!/usr/bin/env node
/**
 * Идемпотентен bootstrap на GitHub labels, milestones и issues от issues.json.
 *
 * Изисквания: Node.js 22+ (вграден fetch и AbortSignal.timeout), без външни зависимости.
 * Променливи: GITHUB_TOKEN (или GH_TOKEN), GITHUB_REPOSITORY=owner/repo.
 * По избор: GITHUB_API_URL (по подразбиране https://api.github.com).
 *
 * Скриптът само създава липсващи labels/milestones/issues. Съществуващи issues
 * се разпознават по маркера <!-- bootstrap:T-xxx --> и не се дублират; съдържанието
 * им не се пренаписва. Единственото изключение е желаното състояние closed/completed
 * (T-000), което се налага и при вече съществуващ отворен issue.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const DATA_FILE = fileURLToPath(new URL('./issues.json', import.meta.url));
const API_VERSION = '2022-11-28';
const USER_AGENT = 'personal-nutrition-pwa-issue-bootstrap';
const PER_PAGE = 100;
const MAX_PAGES = 1000;
const MAX_ATTEMPTS = 5;
const MAX_RETRY_WAIT_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30 * 1000;
const RETRY_BASE_MS = 1000;
const MIN_NODE_MAJOR = 22;

class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

class DataError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DataError';
  }
}

class GitHubError extends Error {
  constructor(method, url, status, apiMessage, apiErrors) {
    super(`${method} ${url} → HTTP ${status}: ${apiMessage}`);
    this.name = 'GitHubError';
    this.method = method;
    this.url = url;
    this.status = status;
    this.apiMessage = apiMessage;
    this.apiErrors = apiErrors;
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issueMarker(id) {
  return `<!-- bootstrap:${id} -->`;
}

function validateDataset(data) {
  if (!isRecord(data)) {
    throw new DataError('Коренът на issues.json трябва да е JSON обект.');
  }
  for (const key of ['labels', 'milestones', 'issues']) {
    if (!Array.isArray(data[key])) {
      throw new DataError(`Полето "${key}" в issues.json трябва да е масив.`);
    }
  }
  if (data.labels.length === 0) throw new DataError('Списъкът с labels в issues.json е празен.');
  if (data.milestones.length === 0) throw new DataError('Списъкът с milestones в issues.json е празен.');

  const labelNames = new Set();
  const labels = data.labels.map((label, index) => {
    const where = `labels[${index}]`;
    if (!isRecord(label)) throw new DataError(`${where} трябва да е обект.`);
    const { name, color, description } = label;
    if (typeof name !== 'string' || !/^(type|area|priority|status):[a-z0-9][a-z0-9-]*$/.test(name)) {
      throw new DataError(`${where}.name е невалидно име на label: очаква се type:*, area:*, priority:* или status:blocked.`);
    }
    if (labelNames.has(name)) throw new DataError(`Дублиран label: "${name}".`);
    if (typeof color !== 'string' || !/^[0-9a-fA-F]{6}$/.test(color)) {
      throw new DataError(`${where}.color трябва да е 6-знаков hex код без "#".`);
    }
    if (typeof description !== 'string' || description.trim().length === 0) {
      throw new DataError(`${where}.description трябва да е непразен текст.`);
    }
    if ([...description].length > 100) {
      throw new DataError(`${where}.description надвишава 100 знака.`);
    }
    labelNames.add(name);
    return { name, color, description };
  });

  const milestoneTitles = new Set();
  const milestones = data.milestones.map((milestone, index) => {
    const where = `milestones[${index}]`;
    if (!isRecord(milestone)) throw new DataError(`${where} трябва да е обект.`);
    if (typeof milestone.title !== 'string' || milestone.title.trim().length === 0) {
      throw new DataError(`${where}.title трябва да е непразен текст.`);
    }
    if (milestoneTitles.has(milestone.title)) {
      throw new DataError(`Дублиран milestone: "${milestone.title}".`);
    }
    if (milestone.description !== undefined && typeof milestone.description !== 'string') {
      throw new DataError(`${where}.description трябва да е текст.`);
    }
    milestoneTitles.add(milestone.title);
    return {
      title: milestone.title,
      description: typeof milestone.description === 'string' ? milestone.description : '',
    };
  });

  const issueIds = new Set();
  const issues = data.issues.map((issue, index) => {
    const where = `issues[${index}]`;
    if (!isRecord(issue)) throw new DataError(`${where} трябва да е обект.`);

    const { id, title, body, labels: issueLabels, milestone, state } = issue;
    if (typeof id !== 'string' || !/^T-\d{3}$/.test(id)) {
      throw new DataError(`${where}.id трябва да е във формат T-000.`);
    }
    if (issueIds.has(id)) throw new DataError(`Дублиран issue ID: "${id}".`);
    if (typeof title !== 'string' || !title.startsWith(`${id} — `)) {
      throw new DataError(`${where}.title трябва да започва с "${id} — ".`);
    }
    if (typeof body !== 'string' || body.trim().length === 0) {
      throw new DataError(`${where}.body трябва да е непразен Markdown текст.`);
    }
    const marker = issueMarker(id);
    const markerCount = body.split(marker).length - 1;
    if (markerCount !== 1) {
      throw new DataError(`${where}.body трябва да съдържа точно веднъж маркера ${marker}.`);
    }
    if (!Array.isArray(issueLabels) || issueLabels.length === 0) {
      throw new DataError(`${where}.labels трябва да е непразен масив.`);
    }
    const seenLabels = new Set();
    for (const labelName of issueLabels) {
      if (typeof labelName !== 'string' || !labelNames.has(labelName)) {
        throw new DataError(`${where}.labels съдържа недефиниран label: ${JSON.stringify(labelName)}.`);
      }
      if (seenLabels.has(labelName)) throw new DataError(`${where}.labels съдържа дублиран label: "${labelName}".`);
      seenLabels.add(labelName);
    }
    for (const prefix of ['type:', 'area:', 'priority:']) {
      if (![...seenLabels].some((labelName) => labelName.startsWith(prefix))) {
        throw new DataError(`${where}.labels трябва да съдържа поне един label от "${prefix}*".`);
      }
    }
    if (typeof milestone !== 'string' || !milestoneTitles.has(milestone)) {
      throw new DataError(`${where}.milestone трябва да сочи към дефиниран milestone.`);
    }
    if (state !== 'open' && state !== 'closed') {
      throw new DataError(`${where}.state трябва да е "open" или "closed".`);
    }
    const stateReason = issue.state_reason ?? null;
    if (state === 'open' && stateReason !== null) {
      throw new DataError(`${where}.state_reason трябва да е null за отворен issue.`);
    }
    if (state === 'closed' && stateReason !== 'completed' && stateReason !== 'not_planned') {
      throw new DataError(`${where}.state_reason трябва да е "completed" или "not_planned" за затворен issue.`);
    }

    issueIds.add(id);
    return {
      id,
      title,
      body,
      labels: [...issueLabels],
      milestone,
      state,
      state_reason: stateReason,
    };
  });

  return { labels, milestones, issues };
}

async function loadDataset() {
  let raw;
  try {
    raw = await readFile(DATA_FILE, 'utf8');
  } catch (error) {
    throw new DataError(`Не може да се прочете ${DATA_FILE}: ${error.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new DataError(`Невалиден JSON в ${DATA_FILE}: ${error.message}`);
  }
  return validateDataset(parsed);
}

function readConfig(env) {
  const token = (env.GITHUB_TOKEN || env.GH_TOKEN || '').trim();
  if (!token) {
    throw new ConfigError('Липсва GITHUB_TOKEN или GH_TOKEN. Задайте токен с достъп до Issues и Metadata за целевото repository.');
  }

  const repository = (env.GITHUB_REPOSITORY || '').trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new ConfigError('Липсва или е невалидна GITHUB_REPOSITORY. Очаква се формат owner/repo.');
  }

  const apiBaseRaw = (env.GITHUB_API_URL || 'https://api.github.com').trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(apiBaseRaw);
  } catch {
    throw new ConfigError('GITHUB_API_URL не е валиден URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ConfigError('GITHUB_API_URL трябва да използва http или https.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new ConfigError('GITHUB_API_URL не трябва да съдържа потребител, парола, query или fragment.');
  }

  return { token, repository, apiBase: apiBaseRaw };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempt) {
  return RETRY_BASE_MS * 2 ** (attempt - 1);
}

function formatDuration(ms) {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

function parseErrorResponse(text) {
  const trimmed = text.trim();
  if (!trimmed) return { message: 'празен отговор', errors: undefined };
  try {
    const parsed = JSON.parse(trimmed);
    if (isRecord(parsed)) {
      const message = typeof parsed.message === 'string' && parsed.message.trim().length > 0
        ? parsed.message
        : trimmed.slice(0, 500);
      return { message, errors: parsed.errors };
    }
  } catch {
    // Отговорът не е JSON; връщаме текста по-долу.
  }
  return { message: trimmed.slice(0, 500), errors: undefined };
}

function parseJsonResponse(text, context) {
  if (!text.trim()) throw new Error(`Празен отговор от GitHub при ${context}.`);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`GitHub върна невалиден JSON при ${context}: ${error.message}`);
  }
}

function retryInfo(response, errorText, attempt) {
  const status = response.status;
  const retryAfter = response.headers.get('retry-after');
  let retryAfterMs = null;
  if (retryAfter !== null) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      retryAfterMs = seconds * 1000;
    } else {
      const timestamp = Date.parse(retryAfter);
      if (Number.isFinite(timestamp)) retryAfterMs = Math.max(0, timestamp - Date.now());
    }
  }

  const remaining = response.headers.get('x-ratelimit-remaining');
  const reset = response.headers.get('x-ratelimit-reset');
  const rateLimited = status === 429
    || (status === 403 && (retryAfter !== null || remaining === '0' || /rate limit|secondary|abuse/i.test(errorText)));

  if (rateLimited) {
    if (retryAfterMs !== null) {
      return { kind: 'rate-limit', delayMs: retryAfterMs, reason: 'Retry-After' };
    }
    if (remaining === '0') {
      const resetSeconds = Number(reset);
      if (Number.isFinite(resetSeconds) && resetSeconds > 0) {
        const delay = Math.max(0, resetSeconds * 1000 - Date.now() + 1000);
        return { kind: 'rate-limit', delayMs: delay, reason: 'primary rate limit' };
      }
    }
    return { kind: 'rate-limit', delayMs: backoffMs(attempt), reason: 'secondary rate limit' };
  }

  if (status === 408 || status >= 500) {
    return { kind: 'transient', delayMs: backoffMs(attempt), reason: `HTTP ${status}` };
  }
  return null;
}

function isAlreadyExistsError(error) {
  if (!(error instanceof GitHubError) || error.status !== 422) return false;
  const haystack = `${error.apiMessage} ${JSON.stringify(error.apiErrors ?? null)}`.toLowerCase();
  return haystack.includes('already_exists') || haystack.includes('already exists');
}

function createGitHubClient({ token, apiBase }) {
  function resolveUrl(pathOrUrl) {
    if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
    return `${apiBase}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
  }

  async function request(method, pathOrUrl, { body } = {}) {
    const url = resolveUrl(pathOrUrl);
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': API_VERSION,
      'User-Agent': USER_AGENT,
    };
    const init = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      let response;
      try {
        response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (method === 'GET' && attempt < MAX_ATTEMPTS) {
          const delay = backoffMs(attempt);
          console.warn(`[bootstrap] Мрежова грешка при GET ${url} (${message}); нов опит ${attempt + 1}/${MAX_ATTEMPTS} след ${formatDuration(delay)}.`);
          await sleep(delay);
          continue;
        }
        throw new Error(`Мрежова грешка при ${method} ${url}: ${message}`);
      }

      if (response.ok) return response;

      const errorText = await response.text();
      const { message, errors } = parseErrorResponse(errorText);
      const retry = retryInfo(response, errorText, attempt);
      const canRetry = retry !== null
        && attempt < MAX_ATTEMPTS
        && (retry.kind === 'rate-limit' || method === 'GET');

      if (canRetry) {
        if (retry.delayMs > MAX_RETRY_WAIT_MS) {
          throw new GitHubError(
            method,
            url,
            response.status,
            `${message}; лимитът не се освобождава в разумен срок (${formatDuration(retry.delayMs)})`,
            errors,
          );
        }
        console.warn(`[bootstrap] ${method} ${url} → HTTP ${response.status} (${retry.reason}); нов опит ${attempt + 1}/${MAX_ATTEMPTS} след ${formatDuration(retry.delayMs)}.`);
        await sleep(retry.delayMs);
        continue;
      }

      throw new GitHubError(method, url, response.status, message, errors);
    }

    throw new Error(`Неуспешна заявка ${method} ${url} след ${MAX_ATTEMPTS} опита.`);
  }

  async function requestJson(method, pathOrUrl, { body } = {}) {
    const response = await request(method, pathOrUrl, { body });
    const text = await response.text();
    return parseJsonResponse(text, `${method} ${pathOrUrl}`);
  }

  async function listAll(path) {
    const items = [];
    let next = `${path}${path.includes('?') ? '&' : '?'}per_page=${PER_PAGE}`;
    let pages = 0;

    while (next !== null) {
      pages += 1;
      if (pages > MAX_PAGES) throw new Error(`Твърде много страници при GET ${path}.`);

      const response = await request('GET', next);
      const text = await response.text();
      const batch = parseJsonResponse(text, `GET ${next}`);
      if (!Array.isArray(batch)) throw new Error(`Очакваше се JSON масив при GET ${next}.`);
      items.push(...batch);

      const link = response.headers.get('link') ?? '';
      const match = /<([^>]+)>;\s*rel="next"/i.exec(link);
      next = match ? match[1] : null;
    }

    return items;
  }

  return { request, requestJson, listAll };
}

async function ensureLabels(client, repository, labels) {
  const existing = await client.listAll(`/repos/${repository}/labels`);
  const namesByLower = new Map();
  for (const label of existing) {
    if (isRecord(label) && typeof label.name === 'string') {
      namesByLower.set(label.name.toLowerCase(), label.name);
    }
  }

  const resolvedNames = new Map();
  let created = 0;

  for (const label of labels) {
    const existingName = namesByLower.get(label.name.toLowerCase());
    if (existingName !== undefined) {
      resolvedNames.set(label.name, existingName);
      console.log(`  = label ${label.name} вече съществува`);
      continue;
    }

    try {
      const result = await client.requestJson('POST', `/repos/${repository}/labels`, {
        body: { name: label.name, color: label.color, description: label.description },
      });
      const actualName = isRecord(result) && typeof result.name === 'string' ? result.name : label.name;
      namesByLower.set(label.name.toLowerCase(), actualName);
      resolvedNames.set(label.name, actualName);
      created += 1;
      console.log(`  + създаден label ${label.name}`);
    } catch (error) {
      if (!isAlreadyExistsError(error)) throw error;
      namesByLower.set(label.name.toLowerCase(), label.name);
      resolvedNames.set(label.name, label.name);
      console.log(`  = label ${label.name} вече съществува (създаден паралелно)`);
    }
  }

  return { created, resolvedNames };
}

async function ensureMilestones(client, repository, milestones) {
  const existing = await client.listAll(`/repos/${repository}/milestones?state=all`);
  const byTitle = new Map();
  const byLowerTitle = new Map();
  for (const milestone of existing) {
    if (isRecord(milestone) && typeof milestone.title === 'string' && Number.isInteger(milestone.number)) {
      byTitle.set(milestone.title, milestone);
      byLowerTitle.set(milestone.title.toLowerCase(), milestone);
    }
  }

  let created = 0;

  for (const milestone of milestones) {
    let found = byTitle.get(milestone.title) ?? byLowerTitle.get(milestone.title.toLowerCase());
    if (found !== undefined) {
      byTitle.set(milestone.title, found);
      console.log(`  = milestone ${milestone.title} вече съществува (#${found.number})`);
      if (found.state === 'closed') {
        console.warn(`  ! milestone ${milestone.title} е затворен; нови issues към него може да не могат да бъдат добавени.`);
      }
      continue;
    }

    try {
      const payload = { title: milestone.title, state: 'open' };
      if (milestone.description.length > 0) payload.description = milestone.description;
      const result = await client.requestJson('POST', `/repos/${repository}/milestones`, { body: payload });
      if (!isRecord(result) || !Number.isInteger(result.number)) {
        throw new Error(`GitHub не върна номер на създадения milestone "${milestone.title}".`);
      }
      byTitle.set(milestone.title, result);
      byLowerTitle.set(milestone.title.toLowerCase(), result);
      created += 1;
      console.log(`  + създаден milestone ${milestone.title} (#${result.number})`);
    } catch (error) {
      if (!isAlreadyExistsError(error)) throw error;
      const refreshed = await client.listAll(`/repos/${repository}/milestones?state=all`);
      const foundAgain = refreshed.find((item) => isRecord(item)
        && typeof item.title === 'string'
        && item.title.toLowerCase() === milestone.title.toLowerCase());
      if (foundAgain === undefined) throw error;
      byTitle.set(milestone.title, foundAgain);
      byLowerTitle.set(milestone.title.toLowerCase(), foundAgain);
      console.log(`  = milestone ${milestone.title} вече съществува (#${foundAgain.number}; създаден паралелно)`);
    }
  }

  const numbersByTitle = new Map();
  for (const milestone of milestones) {
    const found = byTitle.get(milestone.title);
    if (found === undefined || !Number.isInteger(found.number)) {
      throw new Error(`Липсва номер за milestone "${milestone.title}" след синхронизацията.`);
    }
    numbersByTitle.set(milestone.title, found.number);
  }

  return { created, numbersByTitle };
}

async function syncIssues(client, repository, issues, milestoneNumbersByTitle, resolvedLabelNames) {
  const existing = await client.listAll(`/repos/${repository}/issues?state=all&sort=created&direction=asc`);
  const markerEntries = issues.map((issue) => ({ id: issue.id, marker: issueMarker(issue.id) }));
  const existingById = new Map();

  for (const item of existing) {
    if (!isRecord(item) || item.pull_request !== undefined || typeof item.body !== 'string') continue;
    for (const { id, marker } of markerEntries) {
      if (!item.body.includes(marker)) continue;
      if (existingById.has(id)) {
        const first = existingById.get(id);
        console.warn(`[bootstrap] Внимание: ${id} има маркер в повече от едно issue (#${first.number} и #${item.number}); използва се първото.`);
        continue;
      }
      existingById.set(id, item);
    }
  }

  const stats = { created: 0, existing: 0, closed: 0 };

  for (const issue of issues) {
    const found = existingById.get(issue.id);
    if (found !== undefined) {
      stats.existing += 1;
      if (issue.state === 'closed') {
        const desiredReason = issue.state_reason ?? 'completed';
        const currentReason = found.state_reason ?? null;
        if (found.state === 'closed' && currentReason === desiredReason) {
          console.log(`  = ${issue.id}: #${found.number} вече съществува (closed/${desiredReason}); без промяна`);
        } else {
          await client.requestJson('PATCH', `/repos/${repository}/issues/${found.number}`, {
            body: { state: 'closed', state_reason: desiredReason },
          });
          stats.closed += 1;
          console.log(`  ~ ${issue.id}: #${found.number} → closed/${desiredReason}`);
        }
      } else {
        console.log(`  = ${issue.id}: #${found.number} вече съществува (${found.state}); без промяна`);
      }
      continue;
    }

    const milestoneNumber = milestoneNumbersByTitle.get(issue.milestone);
    if (!Number.isInteger(milestoneNumber)) {
      throw new Error(`Не е намерен номер за milestone "${issue.milestone}" (${issue.id}).`);
    }
    const labels = issue.labels.map((labelName) => resolvedLabelNames.get(labelName) ?? labelName);
    const created = await client.requestJson('POST', `/repos/${repository}/issues`, {
      body: {
        title: issue.title,
        body: issue.body,
        labels,
        milestone: milestoneNumber,
      },
    });
    if (!isRecord(created) || !Number.isInteger(created.number)) {
      throw new Error(`GitHub не върна номер на създадения issue за ${issue.id}.`);
    }
    stats.created += 1;
    console.log(`  + ${issue.id}: създадено като #${created.number}`);

    if (issue.state === 'closed') {
      const desiredReason = issue.state_reason ?? 'completed';
      await client.requestJson('PATCH', `/repos/${repository}/issues/${created.number}`, {
        body: { state: 'closed', state_reason: desiredReason },
      });
      stats.closed += 1;
      console.log(`    → ${issue.id}: #${created.number} е затворено като ${desiredReason}`);
    }
  }

  return stats;
}

async function main() {
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
  if (!Number.isFinite(nodeMajor) || nodeMajor < MIN_NODE_MAJOR) {
    throw new Error(`Нужен е Node.js ${MIN_NODE_MAJOR}+; текущата версия е ${process.versions.node}.`);
  }

  const config = readConfig(process.env);
  const dataset = await loadDataset();
  console.log(`[bootstrap] Node.js ${process.versions.node}; repository: ${config.repository}`);
  console.log(`[bootstrap] Заредени: ${dataset.labels.length} labels, ${dataset.milestones.length} milestones, ${dataset.issues.length} issues.`);

  const client = createGitHubClient(config);

  console.log('[bootstrap] 1/3 — labels');
  const labelResult = await ensureLabels(client, config.repository, dataset.labels);

  console.log('[bootstrap] 2/3 — milestones');
  const milestoneResult = await ensureMilestones(client, config.repository, dataset.milestones);

  console.log('[bootstrap] 3/3 — issues');
  const issueResult = await syncIssues(
    client,
    config.repository,
    dataset.issues,
    milestoneResult.numbersByTitle,
    labelResult.resolvedNames,
  );

  console.log(
    `[bootstrap] Готово. Нови labels: ${labelResult.created}; нови milestones: ${milestoneResult.created}; `
    + `нови issues: ${issueResult.created}; затворени/коригирани issues: ${issueResult.closed}; вече съществуващи issues: ${issueResult.existing}.`,
  );
}

main().catch((error) => {
  console.error(`[bootstrap] ГРЕШКА: ${error instanceof Error ? error.message : String(error)}`);
  if (process.env.BOOTSTRAP_DEBUG === '1' && error instanceof Error && error.stack) {
    console.error(error.stack);
  }
  process.exitCode = 1;
});
