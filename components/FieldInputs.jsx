"use client";

import { useState } from "react";
import { LENGTH_UNITS, mmToUnitText, parseLength } from "../lib/units.js";

/**
 * A length field that shows and accepts `unit` but reports millimetres.
 * It keeps the typed text while it is being edited ("3." stays "3."), and
 * passes unreadable text through unchanged so validation can name it.
 */
export function LengthInput({ valueMm, unit, onChange, ...inputProps }) {
  const display = (mm) => (typeof mm === "string" && mm.trim() && !Number.isFinite(Number(mm)) ? mm : mmToUnitText(mm, unit));
  const [text, setText] = useState(() => display(valueMm));
  const [shown, setShown] = useState({ valueMm, unit });

  // Follow outside changes (undo, restore, unit switch) during render, but
  // leave the text alone when it already means this value.
  if (shown.valueMm !== valueMm || shown.unit !== unit) {
    setShown({ valueMm, unit });
    const typed = text.trim() === "" ? "" : parseLength(text, unit) ?? text;
    const same = typed === valueMm || (typed !== "" && valueMm !== "" && Number(typed) === Number(valueMm));
    if (shown.unit !== unit || !same) setText(display(valueMm));
  }

  return (
    <input
      type="text"
      inputMode={unit === "ft" || unit === "in" ? "text" : "decimal"}
      autoComplete="off"
      spellCheck={false}
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        onChange(next.trim() === "" ? "" : parseLength(next, unit) ?? next);
      }}
      {...inputProps}
    />
  );
}

export function UnitPicker({ unit, onChange }) {
  return (
    <div className="unit-picker" role="group" aria-label="Units for room and tile sizes">
      {Object.keys(LENGTH_UNITS).map((key) => (
        <button key={key} type="button" aria-pressed={unit === key} onClick={() => onChange(key)}>{key}</button>
      ))}
    </div>
  );
}

export function FieldError({ id, message }) {
  if (!message) return null;
  return <p id={id} className="field-error">{message}</p>;
}

/** Props that tie an input to its error message for screen readers. */
export function errorProps(errors, field) {
  return errors[field] ? { "aria-invalid": true, "aria-describedby": `${field}-error` } : {};
}
