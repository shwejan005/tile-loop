import assert from "node:assert/strict";
import test from "node:test";
import { commit, createHistory, HISTORY_LIMIT, historyReducer, redo, undo } from "../lib/edit-history.js";

test("undo and redo walk back and forward through committed values", () => {
  let history = createHistory({ width: 1 });
  history = commit(history, { width: 2 }, { key: "width", at: 0 });
  history = commit(history, { width: 3 }, { key: "length", at: 5000 });
  history = undo(history);
  assert.deepEqual(history.present, { width: 2 });
  history = undo(history);
  assert.deepEqual(history.present, { width: 1 });
  assert.equal(undo(history), history, "nothing left to undo");
  history = redo(redo(history));
  assert.deepEqual(history.present, { width: 3 });
  assert.equal(redo(history), history, "nothing left to redo");
});

test("typing in one field becomes a single undo step", () => {
  let history = createHistory("4");
  for (const [index, value] of ["48", "487", "4870"].entries()) history = commit(history, value, { key: "roomWidth", at: 1000 + index * 200 });
  assert.equal(history.past.length, 1);
  assert.equal(undo(history).present, "4");
});

test("a pause or a different field starts a new step", () => {
  let history = createHistory(0);
  history = commit(history, 1, { key: "a", at: 0 });
  history = commit(history, 2, { key: "a", at: 5000 });
  history = commit(history, 3, { key: "b", at: 5100 });
  assert.equal(history.past.length, 3);
});

test("a new edit after undo clears the redo stack", () => {
  let history = commit(createHistory(0), 1, { at: 0 });
  history = undo(history);
  history = commit(history, 5, { at: 10 });
  assert.equal(history.future.length, 0);
  assert.equal(redo(history), history);
});

test("history keeps at most HISTORY_LIMIT steps", () => {
  let history = createHistory(0);
  for (let value = 1; value <= HISTORY_LIMIT + 20; value += 1) history = commit(history, value, { at: value * 10000 });
  assert.equal(history.past.length, HISTORY_LIMIT);
  assert.equal(history.past[0], 20);
});

test("the reducer accepts updater functions and ignores no-op commits", () => {
  const start = createHistory({ n: 1 });
  const next = historyReducer(start, { type: "commit", update: (current) => ({ ...current, n: 2 }), key: "n", at: 0 });
  assert.equal(next.present.n, 2);
  assert.equal(historyReducer(next, { type: "commit", update: (current) => current }), next);
  assert.equal(historyReducer(next, { type: "undo" }).present.n, 1);
});
