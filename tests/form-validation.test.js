import assert from "node:assert/strict";
import test from "node:test";
import { fieldErrors } from "../lib/form-validation.js";
import { calculatePlan, DEFAULT_FORM } from "../lib/planner.js";

test("a valid default form has no field errors", () => {
  assert.deepEqual(fieldErrors(DEFAULT_FORM), {});
});

test("each bad field gets its own message, all at once", () => {
  const errors = fieldErrors({ ...DEFAULT_FORM, roomWidth: "", tileLength: 10, kerf: 12, tilesPerCarton: "2.5", planId: " " });
  assert.deepEqual(Object.keys(errors).sort(), ["kerf", "planId", "roomWidth", "tileLength", "tilesPerCarton"]);
  assert.match(errors.roomWidth, /Enter the room width/);
  assert.match(errors.tileLength, /between 50 mm and 3000 mm\. You entered 10 mm/);
  assert.match(errors.kerf, /between 0 mm and 10 mm/);
});

test("range messages use the person's display unit for room and tile sizes", () => {
  const errors = fieldErrors({ ...DEFAULT_FORM, roomWidth: 60000 }, "m");
  assert.match(errors.roomWidth, /between 0\.3 m and 50 m\. You entered 60 m/);
  assert.match(fieldErrors({ ...DEFAULT_FORM, roomLength: 100 }, "ft").roomLength, /0 ft 11\.81 in/);
});

test("text that could not be read as a length is named, not silently dropped", () => {
  assert.match(fieldErrors({ ...DEFAULT_FORM, tileWidth: "12'x" }).tileWidth, /must be a number/);
});

test("room width and length are not checked when an outline sets them", () => {
  assert.equal(fieldErrors({ ...DEFAULT_FORM, roomWidth: "", roomGeometry: {} }).roomWidth, undefined);
});

test("whenever field validation passes for numeric inputs, the planner agrees", () => {
  const samples = [
    { roomWidth: 300, roomLength: 300 }, { roomWidth: 50000, roomLength: 1200 }, { tileWidth: 50, tileLength: 3000 },
    { grout: 0, kerf: 0 }, { reserve: 20 }, { tilesPerCarton: 1000 }, { roomWidth: 299.99 }, { kerf: 10.01 },
    { tileWidth: 3, grout: 3 }, { reserve: 21 }, { roomWidth: 1234.567 },
  ];
  for (const change of samples) {
    const form = { ...DEFAULT_FORM, ...change };
    const fieldsOk = Object.keys(fieldErrors(form)).length === 0;
    const plan = calculatePlan(form);
    if (!fieldsOk) assert.ok(plan.error, `planner should reject ${JSON.stringify(change)}`);
    else assert.ok(!plan.error || /kerf|cut/i.test(plan.error), `planner rejected ${JSON.stringify(change)}: ${plan.error}`);
  }
});
