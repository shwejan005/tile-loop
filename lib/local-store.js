// Device-only storage for plans and unsaved drafts. Everything here lives in
// the browser's localStorage on one device: it works without a network, but
// it is not a backup and is lost if the person clears site data.

const PREFIX = "tileloop:";
const DRAFT_PREFIX = `${PREFIX}draft:`;
const PLAN_PREFIX = `${PREFIX}plan:`;
const UNIT_KEY = `${PREFIX}unit`;
export const STORE_VERSION = 1;

function browserStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null; // storage disabled, e.g. some private-browsing modes
  }
}

function readJson(storage, key) {
  try {
    const raw = storage?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(storage, key, value) {
  if (!storage) return { error: "This browser is not allowing TileLoop to store data on the device." };
  try {
    storage.setItem(key, JSON.stringify(value));
    return { ok: true };
  } catch {
    return { error: "This device is out of storage space for TileLoop. Delete old device plans, then try again." };
  }
}

const isRecord = (value) => value != null && typeof value === "object" && !Array.isArray(value);

/* Drafts: the latest unsaved edits for one editor (a saved plan, a new plan, or a device plan). */

export function draftScope({ roomPlanId, projectId, localPlanId } = {}) {
  if (localPlanId) return `local:${localPlanId}`;
  if (roomPlanId) return `room:${roomPlanId}`;
  if (projectId) return `project:${projectId}:new`;
  return null;
}

export function saveDraft(scope, draft, storage = browserStorage(), now = Date.now()) {
  if (!scope || !isRecord(draft?.form)) return { error: "Nothing to save." };
  return writeJson(storage, DRAFT_PREFIX + scope, { v: STORE_VERSION, savedAt: now, ...draft });
}

export function loadDraft(scope, storage = browserStorage()) {
  if (!scope) return null;
  const draft = readJson(storage, DRAFT_PREFIX + scope);
  return draft?.v === STORE_VERSION && isRecord(draft.form) ? draft : null;
}

export function clearDraft(scope, storage = browserStorage()) {
  if (scope) storage?.removeItem(DRAFT_PREFIX + scope);
}

/* Device plans: whole plans kept on the device for offline site work. */

export function listLocalPlans(storage = browserStorage()) {
  if (!storage) return [];
  const plans = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key?.startsWith(PLAN_PREFIX)) continue;
    const plan = readJson(storage, key);
    if (plan?.v === STORE_VERSION && isRecord(plan.form) && typeof plan.id === "string") plans.push(plan);
  }
  return plans.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function loadLocalPlan(id, storage = browserStorage()) {
  const plan = readJson(storage, PLAN_PREFIX + id);
  return plan?.v === STORE_VERSION && isRecord(plan.form) ? plan : null;
}

export function saveLocalPlan(plan, storage = browserStorage(), now = Date.now()) {
  if (!plan?.id || !isRecord(plan.form)) return { error: "A plan needs an id and inputs." };
  const existing = loadLocalPlan(plan.id, storage);
  const record = { v: STORE_VERSION, createdAt: existing?.createdAt ?? now, ...plan, updatedAt: now };
  const result = writeJson(storage, PLAN_PREFIX + plan.id, record);
  return result.error ? result : { ok: true, plan: record };
}

export function deleteLocalPlan(id, storage = browserStorage()) {
  storage?.removeItem(PLAN_PREFIX + id);
  clearDraft(`local:${id}`, storage);
}

export function newLocalPlanId() {
  return globalThis.crypto?.randomUUID?.() ?? `plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/* Preferences */

export function loadUnitPreference(storage = browserStorage()) {
  try {
    return storage?.getItem(UNIT_KEY) || null;
  } catch {
    return null;
  }
}

export function saveUnitPreference(unit, storage = browserStorage()) {
  try {
    storage?.setItem(UNIT_KEY, unit);
  } catch { /* a preference is not worth an error message */ }
}
