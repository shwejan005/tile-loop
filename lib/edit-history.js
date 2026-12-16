// Undo/redo for the plan form. Typing in one field coalesces into a single
// step, so one undo reverts a whole edit rather than one keystroke.

export const HISTORY_LIMIT = 100;
export const COALESCE_MS = 1000;

export function createHistory(present) {
  return { past: [], present, future: [], lastKey: null, lastAt: 0 };
}

/**
 * Record a new present value. `key` names the field being edited; edits to
 * the same key within COALESCE_MS replace the last step instead of adding one.
 */
export function commit(history, next, { key = null, at = Date.now() } = {}) {
  if (Object.is(next, history.present)) return history;
  const coalesce = key != null && key === history.lastKey && at - history.lastAt < COALESCE_MS && history.past.length > 0;
  const past = coalesce ? history.past : [...history.past, history.present].slice(-HISTORY_LIMIT);
  return { past, present: next, future: [], lastKey: key, lastAt: at };
}

export function undo(history) {
  if (!history.past.length) return history;
  const previous = history.past[history.past.length - 1];
  return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future], lastKey: null, lastAt: 0 };
}

export function redo(history) {
  if (!history.future.length) return history;
  const [next, ...future] = history.future;
  return { past: [...history.past, history.present], present: next, future, lastKey: null, lastAt: 0 };
}

/** Replace the value and drop all steps, e.g. after loading a saved plan. */
export function reset(present) {
  return createHistory(present);
}

export function historyReducer(history, action) {
  switch (action.type) {
    case "commit": {
      const next = typeof action.update === "function" ? action.update(history.present) : action.update;
      return commit(history, next, { key: action.key, at: action.at });
    }
    case "undo": return undo(history);
    case "redo": return redo(history);
    case "reset": return reset(action.present);
    default: return history;
  }
}
