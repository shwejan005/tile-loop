import assert from "node:assert/strict";
import test from "node:test";
import { formatLength, mmToUnitText, parseLength } from "../lib/units.js";

test("parses plain numbers in the chosen unit", () => {
  assert.equal(parseLength("4870", "mm"), 4870);
  assert.equal(parseLength("487", "cm"), 4870);
  assert.equal(parseLength("4.87", "m"), 4870);
  assert.equal(parseLength("4,87", "m"), 4870, "comma decimal separator");
  assert.equal(parseLength("24", "in"), 609.6);
  assert.equal(parseLength("2", "ft"), 609.6);
});

test("an explicit unit suffix wins over the chosen unit", () => {
  assert.equal(parseLength("3.2 m", "mm"), 3200);
  assert.equal(parseLength("60cm", "m"), 600);
  assert.equal(parseLength('12"', "mm"), 304.8);
});

test("parses feet-and-inches the way installers write them", () => {
  assert.equal(parseLength("12' 6\"", "ft"), 3810);
  assert.equal(parseLength("12ft 6in", "mm"), 3810);
  assert.equal(parseLength("12'", "mm"), 3657.6);
  assert.equal(parseLength("10' 6-1/2\"", "ft"), 3213.1);
  assert.equal(parseLength("23 1/2", "in"), 596.9);
});

test("rounds to the planner's 0.01 mm precision", () => {
  assert.equal(parseLength("23 1/3", "in"), 592.67);
});

test("returns null for empty or unreadable input", () => {
  for (const text of ["", "  ", "abc", "12'x", "3 m m", "1/0 in", "-5"]) assert.equal(parseLength(text, "mm"), null, text);
});

test("converts millimetres back for display without float noise", () => {
  assert.equal(mmToUnitText(4870, "m"), "4.87");
  assert.equal(mmToUnitText(609.6, "in"), "24");
  assert.equal(mmToUnitText(3810, "ft"), "12.5");
  assert.equal(mmToUnitText("", "m"), "");
  assert.equal(formatLength(3810, "ft"), "12 ft 6 in");
  assert.equal(formatLength(600, "cm"), "60 cm");
});

test("every unit round-trips typical room sizes", () => {
  for (const unit of ["mm", "cm", "m", "in", "ft"]) {
    for (const mm of [300, 4870, 3810, 50000, 1234.56, 600.01]) assert.equal(parseLength(mmToUnitText(mm, unit), unit), mm, `${mm} mm in ${unit}`);
  }
});
