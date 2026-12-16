import assert from "node:assert/strict";
import test from "node:test";
import { clearDraft, deleteLocalPlan, draftScope, listLocalPlans, loadDraft, loadLocalPlan, saveDraft, saveLocalPlan } from "../lib/local-store.js";
import { DEFAULT_FORM } from "../lib/planner.js";

class MemoryStorage {
  constructor({ quota = Infinity } = {}) { this.map = new Map(); this.quota = quota; }
  get length() { return this.map.size; }
  key(index) { return [...this.map.keys()][index] ?? null; }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) {
    if (String(value).length > this.quota) throw new DOMException("full", "QuotaExceededError");
    this.map.set(key, String(value));
  }
  removeItem(key) { this.map.delete(key); }
}

test("draft scopes separate saved plans, new plans and device plans", () => {
  assert.equal(draftScope({ roomPlanId: "r1", projectId: "p1" }), "room:r1");
  assert.equal(draftScope({ projectId: "p1" }), "project:p1:new");
  assert.equal(draftScope({ localPlanId: "l1", roomPlanId: "r1" }), "local:l1");
  assert.equal(draftScope({}), null);
});

test("drafts save, load and clear", () => {
  const storage = new MemoryStorage();
  const form = { ...DEFAULT_FORM, roomWidth: 5100 };
  assert.deepEqual(saveDraft("room:r1", { form, installerEstimate: "40" }, storage, 1234), { ok: true });
  const draft = loadDraft("room:r1", storage);
  assert.equal(draft.form.roomWidth, 5100);
  assert.equal(draft.installerEstimate, "40");
  assert.equal(draft.savedAt, 1234);
  clearDraft("room:r1", storage);
  assert.equal(loadDraft("room:r1", storage), null);
});

test("corrupt or foreign data is ignored instead of crashing the editor", () => {
  const storage = new MemoryStorage();
  storage.setItem("tileloop:draft:room:r1", "{not json");
  storage.setItem("tileloop:draft:room:r2", JSON.stringify({ v: 999, form: {} }));
  storage.setItem("tileloop:plan:x", JSON.stringify({ v: 1, id: "x", form: "nope" }));
  storage.setItem("other-app", "1");
  assert.equal(loadDraft("room:r1", storage), null);
  assert.equal(loadDraft("room:r2", storage), null);
  assert.deepEqual(listLocalPlans(storage), []);
});

test("device plans keep their creation time and list newest first", () => {
  const storage = new MemoryStorage();
  saveLocalPlan({ id: "a", form: DEFAULT_FORM }, storage, 100);
  saveLocalPlan({ id: "b", form: DEFAULT_FORM }, storage, 200);
  const updated = saveLocalPlan({ id: "a", form: { ...DEFAULT_FORM, planId: "A2" } }, storage, 300);
  assert.equal(updated.plan.createdAt, 100);
  assert.deepEqual(listLocalPlans(storage).map((plan) => plan.id), ["a", "b"]);
  assert.equal(loadLocalPlan("a", storage).form.planId, "A2");
});

test("deleting a device plan also removes its draft", () => {
  const storage = new MemoryStorage();
  saveLocalPlan({ id: "a", form: DEFAULT_FORM }, storage);
  saveDraft("local:a", { form: DEFAULT_FORM }, storage);
  deleteLocalPlan("a", storage);
  assert.equal(loadLocalPlan("a", storage), null);
  assert.equal(loadDraft("local:a", storage), null);
});

test("a full device reports a clear error instead of throwing", () => {
  const storage = new MemoryStorage({ quota: 10 });
  assert.match(saveLocalPlan({ id: "a", form: DEFAULT_FORM }, storage).error, /out of storage/);
  assert.match(saveDraft("room:r", { form: DEFAULT_FORM }, null).error, /not allowing TileLoop/);
});
