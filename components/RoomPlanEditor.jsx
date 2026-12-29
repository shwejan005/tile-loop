"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { calculatePlan, DEFAULT_FORM, formatArea, formatLocation, formatNumber, formatMm, areaBufferEstimate, minimumTilesByArea, SEARCH_MIN_CUT_MM } from "../lib/planner.js";
import { buildPrintableCutListHtml, cutListToCsv } from "../lib/cut-list-export.js";
import { buildOrderSheet, orderSheetToCsv, orderSheetToText, whatsappShareUrl } from "../lib/order-sheet.js";
import { roomGeometryBounds, validateRoomGeometry } from "../lib/geometry/room.js";
import { saveRoomPlanAction } from "../app/actions/rooms.js";
import RoomGeometryEditor from "./RoomGeometryEditor.jsx";
import { errorProps, FieldError, LengthInput, UnitPicker } from "./FieldInputs.jsx";
import { createHistory, historyReducer } from "../lib/edit-history.js";
import { FIELD_LABELS, fieldErrors } from "../lib/form-validation.js";
import { DEFAULT_LENGTH_UNIT, isLengthUnit } from "../lib/units.js";
import { clearDraft, draftScope, loadDraft, loadUnitPreference, saveDraft, saveLocalPlan, saveUnitPreference } from "../lib/local-store.js";
import { installationPackPdf } from "../lib/installation-pack-pdf.js";
import PlannerTour, { usePlannerTour } from "./PlannerTour.jsx";

// The input panel is split into steps that follow the order an installer works in.
const PLAN_STEPS = [
  { id: "room", title: "Room", hint: "Size and shape", heading: "Measure the room", fields: ["planId", "roomWidth", "roomLength"] },
  { id: "tile", title: "Tile", hint: "Size, grout, kerf", heading: "Choose the tile", fields: ["tileWidth", "tileLength", "grout", "kerf"] },
  { id: "layout", title: "Layout", hint: "Pattern and start", heading: "Set the layout", fields: [] },
  { id: "order", title: "Order", hint: "Buffer and save", heading: "Finish the order", fields: ["reserve", "tilesPerCarton"] },
];
const stepOfField = (field) => Math.max(0, PLAN_STEPS.findIndex((item) => item.fields.includes(field)));

const RoomScene = dynamic(() => import("./RoomScene"), { ssr: false, loading: () => <div className="scene-loading">Building your room model…</div> });
const RoomPlan2D = dynamic(() => import("./RoomPlan2D.jsx"), { ssr: false });

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[char]));
}

function downloadText(name, contents, type) {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFileName(plan) {
  return plan.planId.replace(/[^a-z0-9_-]/gi, "-");
}

function downloadPdf(plan, unit) {
  const blob = new Blob([installationPackPdf(plan, { unit })], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${safeFileName(plan)}-installation-plan.pdf`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const isTextEditingTarget = (target) => target?.tagName === "TEXTAREA" || (target?.tagName === "INPUT" && ["search", "email", "url"].includes(target.type)) || target?.id === "plan-id";
const formatTime = (time) => new Date(time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

function printCutList(plan, unit) {
  const html = buildPrintableCutListHtml(plan, { unit });
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    downloadText(`${plan.planId.replace(/[^a-z0-9_-]/gi, "-")}-cut-list.html`, html, "text/html;charset=utf-8");
    return;
  }
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}

function catalogLabel(item) {
  return `${item.brand} · ${item.collection_name} · ${item.color} · ${item.format_label}`;
}

function geometryPath(geometry, mapX, mapY) {
  return (geometry || []).flatMap((polygon) => polygon.map((ring) => {
    const points = ring.map(([x, y], index) => `${index ? "L" : "M"}${mapX(x)},${mapY(y)}`).join(" ");
    return `${points} Z`;
  })).join(" ");
}

function OffcutShape({ entry, plan }) {
  if (!entry.geometry?.length) {
    return <div className="offcut-shape" style={{ "--shape-w": `${Math.max(34, Math.min(100, entry.w / Math.max(plan.tileWidth, plan.tileLength) * 100))}%`, "--shape-h": `${Math.max(26, Math.min(100, entry.h / Math.max(plan.tileWidth, plan.tileLength) * 100))}%` }}><span /></div>;
  }
  const points = entry.geometry.flat(2);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const path = geometryPath(entry.geometry, (x) => x - minX, (y) => y - minY);
  return <svg className="offcut-shape offcut-shape-svg" viewBox={`0 0 ${entry.w} ${entry.h}`} role="img" aria-label={`${entry.shape || "polygon"} offcut ${formatNumber(entry.w)} by ${formatNumber(entry.h)} millimeters`}><path d={path} fillRule="evenodd" /></svg>;
}

function exportPlanSvg(plan) {
  if (!plan) return;
  const left = 360;
  const top = 220;
  const footer = 390;
  const right = 180;
  const viewWidth = plan.roomWidth + left + right;
  const viewHeight = plan.roomLength + top + footer;
  const roomRight = left + plan.roomWidth;
  const roomBottom = top + plan.roomLength;
  const roomBounds = plan.bounds || { minX: 0, minY: 0 };
  const mapX = (x) => left + x - roomBounds.minX;
  const mapY = (y) => top + y - roomBounds.minY;
  const tileRects = plan.pieces.map((piece) => {
    const fill = piece.full ? "#e6eef0" : "#67e5f1";
    const label = Math.min(piece.w, piece.h) > 180 ? `<text class="number" x="${mapX(piece.x + piece.w / 2)}" y="${mapY(piece.y + piece.h / 2)}">${escapeXml(piece.id || piece.number)}</text>` : "";
    const shape = piece.geometry?.length
      ? `<path d="${geometryPath(piece.geometry, mapX, mapY)}" fill="${fill}" fill-rule="evenodd" stroke="#a7b6ba" stroke-width="2"/>`
      : `<rect x="${mapX(piece.x)}" y="${mapY(piece.y)}" width="${piece.w}" height="${piece.h}" fill="${fill}" stroke="#a7b6ba" stroke-width="2" rx="5"/>`;
    return `<g><title>${escapeXml(piece.id || `Piece ${piece.number}`)}: ${formatNumber(piece.w)} × ${formatNumber(piece.h)} mm · ${escapeXml(piece.shape || "rectangle")}</title>${shape}${label}</g>`;
  }).join("");
  const roomOutline = plan.footprint?.length
    ? `<path d="${geometryPath(plan.footprint, mapX, mapY)}" fill="none" stroke="#00d3e5" stroke-width="12" fill-rule="evenodd"/>`
    : `<rect x="${left}" y="${top}" width="${plan.roomWidth}" height="${plan.roomLength}" fill="none" stroke="#00d3e5" stroke-width="12"/>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewWidth} ${viewHeight}">
  <style>text{font-family:Arial,sans-serif;fill:#172226}.number{text-anchor:middle;dominant-baseline:central;font-size:120px;font-weight:600}.dimension{fill:#e9f4f5;text-anchor:middle;font-size:135px;font-weight:bold}</style>
  <rect width="100%" height="100%" fill="#10181b"/>
  <text x="${left}" y="130" style="fill:#00d3e5" font-size="65" font-family="Arial" font-weight="bold">TILELOOP · ${escapeXml(plan.planId)}</text>
  <g>${tileRects}${roomOutline}</g>
  <text class="dimension" x="${left + plan.roomWidth / 2}" y="${roomBottom + 240}" fill="#e9f4f5">${formatNumber(plan.roomWidth)} mm</text>
  <text class="dimension" x="${roomRight + 100}" y="${top + plan.roomLength / 2}" fill="#e9f4f5" transform="rotate(90 ${roomRight + 100} ${top + plan.roomLength / 2})">${formatNumber(plan.roomLength)} mm</text>
  <text x="${left}" y="${viewHeight - 85}" fill="#8d9da0" font-size="55" font-family="Arial">${plan.tilesToOrder || plan.orderQuantity} TILES SUGGESTED · ${plan.pieces.length} NUMBERED PIECES · ${escapeXml(plan.pattern || "straight")}</text>
</svg>`;
  const safeId = plan.planId.replace(/[^a-z0-9_-]/gi, "-");
  downloadText(`${safeId}-tileloop-plan.svg`, xml, "image/svg+xml;charset=utf-8");
}

export default function RoomPlanEditor({ projectId, roomPlanId = null, initialForm = DEFAULT_FORM, initialInstallerEstimate = "", initialCatalogItemId = null, catalogItems = [], history = [], demoMode = false, localPlan = null }) {
  // localPlan: a plan kept only on this device (the offline field planner). It
  // saves itself as you type; there is no server save in that mode.
  const localMode = Boolean(localPlan);
  const startingForm = useMemo(() => ({ ...DEFAULT_FORM, ...initialForm }), [initialForm]);
  const [formHistory, dispatchForm] = useReducer(historyReducer, startingForm, createHistory);
  const form = formHistory.present;
  // Every form change goes through here so it can be undone. `key` groups
  // consecutive edits of one field into a single undo step.
  const setForm = useCallback((update, key = null) => dispatchForm({ type: "commit", update, key, at: Date.now() }), []);
  const [unit, setUnit] = useState(DEFAULT_LENGTH_UNIT);
  const [pendingDraft, setPendingDraft] = useState(null);
  const [deviceSavedAt, setDeviceSavedAt] = useState(localPlan?.updatedAt ?? null);
  const [storageError, setStorageError] = useState("");
  const scope = demoMode ? null : draftScope({ roomPlanId, projectId, localPlanId: localPlan?.id });
  const startingFormJson = useMemo(() => JSON.stringify(startingForm), [startingForm]);
  const dirty = JSON.stringify(form) !== startingFormJson;
  const savedToServer = useRef(false);
  const lastPersisted = useRef(null);
  const [selectedPiece, setSelectedPiece] = useState(null);
  const [modelView, setModelView] = useState("2d");
  const [catalogItemId, setCatalogItemId] = useState(initialCatalogItemId || "");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [installerEstimate, setInstallerEstimate] = useState(initialInstallerEstimate);
  const [installerNote, setInstallerNote] = useState(localPlan?.installerNote ?? "");
  const [saveMessage, setSaveMessage] = useState("");
  const [isSaving, startSaving] = useTransition();
  const router = useRouter();
  // The optimized starting point runs a layout search, so let typing stay responsive.
  const deferredForm = useDeferredValue(form);
  const plan = useMemo(() => calculatePlan(deferredForm), [deferredForm]);
  const validPlan = plan && !plan.error ? plan : null;
  const activePiece = selectedPiece && validPlan?.pieces.find((piece) => piece.number === selectedPiece.number);
  const selectedCatalogItem = catalogItems.find((item) => item.id === catalogItemId) || null;
  const orderSheet = validPlan ? buildOrderSheet(validPlan, { product: selectedCatalogItem ? catalogLabel(selectedCatalogItem) : "" }) : null;
  const filteredCatalogItems = useMemo(() => {
    const query = catalogSearch.trim().toLowerCase();
    if (query.length < 2) return [];
    return catalogItems.filter((item) => [
      item.brand, item.collection_name, item.product_name, item.color, item.supplier_code,
      item.format_label,
    ].some((value) => String(value || "").toLowerCase().includes(query))).slice(0, 12);
  }, [catalogItems, catalogSearch]);
  const installerEstimateNumber = Number(installerEstimate);
  const installerEstimateInvalid = installerEstimate !== ""
    && (!Number.isInteger(installerEstimateNumber) || installerEstimateNumber < 1 || installerEstimateNumber > 100000);
  const installerEstimateBelowFloor = installerEstimate !== "" && validPlan
    && Number.isInteger(installerEstimateNumber)
    && installerEstimateNumber < minimumTilesByArea(validPlan);
  const onPieceSelect = useCallback((piece) => setSelectedPiece(piece), []);
  const errors = useMemo(() => fieldErrors(form, unit), [form, unit]);
  const errorFields = Object.keys(errors);
  const [step, setStep] = useState(0);
  const pendingFocus = useRef(null);
  const tour = usePlannerTour();

  // Jump to the step that holds a field, then focus it once that step renders.
  function goToField(field) {
    const target = stepOfField(field);
    if (target === step) return document.getElementById(field === "planId" ? "plan-id" : field)?.focus();
    pendingFocus.current = field;
    setStep(target);
  }
  useEffect(() => {
    if (!pendingFocus.current) return;
    document.getElementById(pendingFocus.current === "planId" ? "plan-id" : pendingFocus.current)?.focus();
    pendingFocus.current = null;
  }, [step]);

  useEffect(() => {
    const saved = loadUnitPreference();
    if (isLengthUnit(saved)) setUnit(saved);
  }, []);

  // Offer to bring back edits that were never saved (closed tab, lost signal, flat battery).
  useEffect(() => {
    if (!scope || localMode) return;
    const draft = loadDraft(scope);
    if (draft && JSON.stringify(draft.form) !== startingFormJson) setPendingDraft(draft);
  }, [scope, localMode, startingFormJson]);

  // Autosave. Device plans save the plan itself; server plans keep a draft
  // on the device until the next successful save to the project.
  useEffect(() => {
    if (!scope || pendingDraft) return undefined;
    const snapshot = JSON.stringify({ form, catalogItemId, installerEstimate, installerNote });
    if (lastPersisted.current === null) lastPersisted.current = snapshot; // first render: nothing changed yet
    if (snapshot === lastPersisted.current) return undefined;
    const timer = window.setTimeout(() => {
      let result;
      if (localMode) result = saveLocalPlan({ ...localPlan, form, installerNote });
      else if (!dirty) result = (clearDraft(scope), { ok: true }); // back to the saved version: nothing to restore
      else result = saveDraft(scope, { form, catalogItemId, installerEstimate, installerNote });
      setStorageError(result.error || "");
      if (result.error) return;
      lastPersisted.current = snapshot;
      if (result.plan) setDeviceSavedAt(result.plan.updatedAt);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [scope, pendingDraft, localMode, localPlan, dirty, form, catalogItemId, installerEstimate, installerNote]);

  useEffect(() => {
    if (demoMode || localMode || !dirty) return undefined;
    const warn = (event) => {
      if (savedToServer.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [demoMode, localMode, dirty]);

  useEffect(() => {
    const onKey = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isTextEditingTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      event.preventDefault();
      dispatchForm({ type: key === "y" || event.shiftKey ? "redo" : "undo" });
      setSelectedPiece(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function changeUnit(next) {
    setUnit(next);
    saveUnitPreference(next);
  }

  function restoreDraft() {
    setForm({ ...DEFAULT_FORM, ...pendingDraft.form });
    setCatalogItemId(pendingDraft.catalogItemId || "");
    setInstallerEstimate(pendingDraft.installerEstimate ?? "");
    setInstallerNote(pendingDraft.installerNote ?? "");
    setPendingDraft(null);
  }

  function discardDraft() {
    clearDraft(scope);
    setPendingDraft(null);
  }

  function updateField(name, value) {
    setForm((current) => {
      const next = { ...current, [name]: value };
      if (name === "pattern" && value === "herringbone") next.orientation = "standard";
      if (["tileWidth", "tileLength"].includes(name)) next.tilesPerCarton = "";
      if (name === "roomGeometry") {
        if (value && !validateRoomGeometry(value)) {
          const bounds = roomGeometryBounds(value);
          next.roomWidth = bounds.widthMm;
          next.roomLength = bounds.lengthMm;
        }
        return next;
      }
      // In geometry mode the outline is the source of truth; width and length are
      // derived from its bounds and never rescale measured obstacles.
      if (current.roomGeometry && ["roomWidth", "roomLength"].includes(name)) return current;
      return next;
    }, name);
    setSelectedPiece(null);
    if (["roomWidth", "roomLength", "tileWidth", "tileLength", "grout", "kerf", "orientation", "pattern", "layoutStart", "allowCutRotation"].includes(name)) setInstallerEstimate("");
    if (["tileWidth", "tileLength"].includes(name)) setCatalogItemId("");
    setSaveMessage("");
  }

  function chooseCatalogItem(item) {
    setCatalogItemId(item.id);
    setCatalogSearch(`${item.brand} · ${item.collection_name} · ${item.color} · ${item.format_label}`);
    setForm((current) => ({
      ...current,
      tileWidth: Number(item.width_mm),
      tileLength: Number(item.height_mm),
      tilesPerCarton: item.tiles_per_carton == null ? "" : String(item.tiles_per_carton),
    }), "catalog");
    setInstallerEstimate("");
    setSelectedPiece(null);
    setSaveMessage("");
  }

  function clearCatalogItem() {
    setCatalogItemId("");
    setCatalogSearch("");
    setForm((current) => ({ ...current, tilesPerCarton: "" }));
    setInstallerEstimate("");
    setSaveMessage("");
  }

  function savePlan() {
    if (!validPlan || !projectId) return;
    setSaveMessage("");
    const offlineMessage = "No connection. Your changes are kept on this device; save again when you have signal.";
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setSaveMessage(offlineMessage);
      return;
    }
    startSaving(async () => {
      let result;
      try {
        result = await saveRoomPlanAction({
          projectId,
          roomPlanId,
          catalogItemId: catalogItemId || null,
          form,
          installerEstimate,
          installerNote,
        });
      } catch {
        setSaveMessage(offlineMessage);
        return;
      }
      if (result.error) {
        setSaveMessage(result.error);
        return;
      }
      savedToServer.current = true;
      clearDraft(scope);
      router.replace(`/projects/${projectId}/rooms/${result.roomPlanId}`);
      router.refresh();
    });
  }

  return (
    <main id="main-content" className="room-planner-page">
        <div className="planner-breadcrumb">{localMode ? <a href="/field">Back to device plans</a> : <Link href={demoMode ? "/" : `/projects/${projectId}`}>Back to {demoMode ? "home" : "project"}</Link>}<span>{localMode ? "Works offline" : demoMode ? "Interactive demo" : roomPlanId ? "Saved plan" : "New plan"}</span></div>
        <header className="planner-header">
          <div>
            <h1>{localMode ? "Device plan" : demoMode ? "Plan a sample room" : roomPlanId ? "Edit room plan" : "New room plan"}</h1>
            <p>{localMode ? "This plan is stored only on this device and saves as you type. It works without a connection. Export the PDF to keep a copy." : demoMode ? "Try the four planning steps on a sample room. The plan and estimate update as you change any value." : "Work through the four steps on the left. The plan and estimate on the right update as you type."}</p>
          </div>
          <button type="button" className="tour-button" data-tour="tour" onClick={tour.start}>Take the tour</button>
        </header>

        <section id="planner" className="planner-grid">
          <aside className="control-panel">
            <div className="editor-toolbar" aria-label="Plan tools">
              <div className="history-buttons" role="group" aria-label="Edit history"><button type="button" onClick={() => { dispatchForm({ type: "undo" }); setSelectedPiece(null); }} disabled={!formHistory.past.length} aria-keyshortcuts="Control+Z Meta+Z">Undo</button><button type="button" onClick={() => { dispatchForm({ type: "redo" }); setSelectedPiece(null); }} disabled={!formHistory.future.length} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y">Redo</button></div>
              <button className="text-button reset-button" type="button" onClick={() => { const originalProduct = catalogItems.find((item) => item.id === initialCatalogItemId); setForm(startingForm); setInstallerEstimate(initialInstallerEstimate); setInstallerNote(""); setSelectedPiece(null); setCatalogItemId(initialCatalogItemId || ""); setCatalogSearch(originalProduct ? catalogLabel(originalProduct) : ""); setSaveMessage(""); }}>Reset inputs</button>
              <UnitPicker unit={unit} onChange={changeUnit} />
            </div>
            {pendingDraft && <div className="draft-banner" role="status"><p><strong>Unsaved changes found on this device</strong> from {formatTime(pendingDraft.savedAt)}.</p><div><button type="button" className="save-plan-button" onClick={restoreDraft}>Restore them</button><button type="button" className="text-button" onClick={discardDraft}>Discard</button></div></div>}
            {storageError && <p className="field-error" role="alert">{storageError}</p>}


            <ol className="step-nav" aria-label="Planning steps" data-tour="steps">
              {PLAN_STEPS.map((item, index) => {
                const stepErrors = item.fields.filter((field) => errors[field]).length;
                return <li key={item.id}><button type="button" className={stepErrors ? "has-error" : undefined} aria-current={step === index ? "step" : undefined} onClick={() => setStep(index)}><span className="step-number" aria-hidden="true">{stepErrors ? "!" : index + 1}</span><span className="step-text"><strong>{item.title}</strong><small>{stepErrors ? `${stepErrors} to fix` : item.hint}</small></span></button></li>;
              })}
            </ol>

            <div className="step-body" data-tour="inputs">
            <div className="step-heading"><p>Step {step + 1} of {PLAN_STEPS.length}</p><h3>{PLAN_STEPS[step].heading}</h3></div>
            {step === 0 && <>
            <p className="microcopy step-intro">Sizes use the unit chosen at the top of this panel. Feet and inches can be typed as 12' 6". Grout and kerf are always in millimetres.</p>
            <label className="input-label" htmlFor="plan-id">Room plan ID <span>Up to 24 characters</span></label>
            <input id="plan-id" className="text-control" value={form.planId} maxLength={24} onChange={(event) => updateField("planId", event.target.value)} placeholder="UAE-01" {...errorProps(errors, "planId")} />
            <FieldError id="planId-error" message={errors.planId} />

            <div className="control-section-heading"><span>Room dimensions</span><span>{form.roomGeometry ? "Set by room outline" : unit}</span></div>
            <div className="input-row">
              <label className="input-unit"><span>Width</span><div><LengthInput id="roomWidth" aria-label={`Room width in ${unit}`} unit={unit} readOnly={Boolean(form.roomGeometry)} valueMm={form.roomWidth} onChange={(value) => updateField("roomWidth", value)} {...errorProps(errors, "roomWidth")} /><b>{unit}</b></div></label>
              <label className="input-unit"><span>Length</span><div><LengthInput id="roomLength" aria-label={`Room length in ${unit}`} unit={unit} readOnly={Boolean(form.roomGeometry)} valueMm={form.roomLength} onChange={(value) => updateField("roomLength", value)} {...errorProps(errors, "roomLength")} /><b>{unit}</b></div></label>
            </div>
            <FieldError id="roomWidth-error" message={errors.roomWidth} />
            <FieldError id="roomLength-error" message={errors.roomLength} />
            {form.roomGeometry && <p className="microcopy">Width and length come from the room outline. Edit the outline, obstacles, and openings under Room geometry so columns and openings keep their measured sizes.</p>}

            <RoomGeometryEditor
              geometry={form.roomGeometry}
              widthMm={form.roomWidth}
              lengthMm={form.roomLength}
              onChange={(geometry) => updateField("roomGeometry", geometry)}
            />

            </>}

            {step === 1 && <>
            <div className="control-section-heading tile-size-heading"><span>Supplier catalog</span><span>{catalogItems.length} published formats</span></div>
            <div className="catalog-picker">
              <label className="visually-hidden" htmlFor="catalog-search">Search supplier catalog</label>
              <input id="catalog-search" className="text-control" type="search" value={catalogSearch} onChange={(event) => { setCatalogSearch(event.target.value); setCatalogItemId(""); setForm((current) => ({ ...current, tilesPerCarton: "" })); setInstallerEstimate(""); }} placeholder="Search brand, collection, color, or code" />
              {catalogItemId && selectedCatalogItem && <div className="catalog-selected"><strong>{catalogLabel(selectedCatalogItem)}</strong><span>{selectedCatalogItem.width_mm} × {selectedCatalogItem.height_mm} mm{selectedCatalogItem.thickness_mm ? ` · ${selectedCatalogItem.thickness_mm} mm thick` : ""} · {selectedCatalogItem.supplier_code}</span><span>{selectedCatalogItem.tiles_per_carton == null ? "Carton size unavailable" : `${selectedCatalogItem.tiles_per_carton} tiles/carton`} · {selectedCatalogItem.price_amount == null ? "Price unavailable" : `${formatNumber(Number(selectedCatalogItem.price_amount))} ${selectedCatalogItem.price_currency} / ${selectedCatalogItem.price_unit}`} · {selectedCatalogItem.stock_quantity == null ? "Stock unavailable" : `${selectedCatalogItem.stock_quantity} ${selectedCatalogItem.stock_unit} in stock`}</span>{selectedCatalogItem.ordering_status === "orderable" ? <small>Supplier facts verified {selectedCatalogItem.facts_verified_at ? new Date(selectedCatalogItem.facts_verified_at).toLocaleDateString() : ""}. Confirm current availability before purchase.</small> : <small>Planning only — supplier facts are not approved for ordering.</small>}<button className="text-inline-button" type="button" onClick={clearCatalogItem}>Use custom size</button></div>}
              {!catalogItemId && catalogSearch.trim().length >= 2 && <div className="catalog-search-results" role="listbox" aria-label="Catalog matches">
                {filteredCatalogItems.map((item) => <button className="catalog-option" key={item.id} type="button" role="option" aria-selected="false" onClick={() => chooseCatalogItem(item)}><strong>{catalogLabel(item)}</strong><span>{item.width_mm} × {item.height_mm} mm · {item.supplier_code}</span></button>)}
                {!filteredCatalogItems.length && <p className="catalog-empty">No published formats match that search.</p>}
              </div>}
              {!catalogItemId && catalogSearch.trim().length < 2 && <p className="microcopy">Search published supplier products, or enter a custom format below.</p>}
              {!catalogItems.length && <p className="catalog-empty">No supplier catalog is published yet. Custom tile dimensions are available.</p>}
            </div>

            <div className="control-section-heading tile-size-heading"><span>Tile dimensions</span><span>{selectedCatalogItem ? "From catalog" : `Custom size in ${unit}`}</span></div>
            <div className="input-row">
              <label className="input-unit"><span>Width</span><div><LengthInput id="tileWidth" aria-label={`Tile width in ${unit}`} unit={unit} readOnly={Boolean(selectedCatalogItem)} valueMm={form.tileWidth} onChange={(value) => updateField("tileWidth", value)} {...errorProps(errors, "tileWidth")} /><b>{unit}</b></div></label>
              <label className="input-unit"><span>Length</span><div><LengthInput id="tileLength" aria-label={`Tile length in ${unit}`} unit={unit} readOnly={Boolean(selectedCatalogItem)} valueMm={form.tileLength} onChange={(value) => updateField("tileLength", value)} {...errorProps(errors, "tileLength")} /><b>{unit}</b></div></label>
            </div>
            <FieldError id="tileWidth-error" message={errors.tileWidth} />
            <FieldError id="tileLength-error" message={errors.tileLength} />

            <label className="input-unit grout-unit"><span>Grout joint</span><div><input id="grout" type="number" inputMode="decimal" min="0" max="30" step="0.01" value={form.grout} onChange={(event) => updateField("grout", event.target.value)} {...errorProps(errors, "grout")} /><b>mm</b></div></label>
            <FieldError id="grout-error" message={errors.grout} />
            <label className="input-unit grout-unit"><span>Saw kerf</span><div><input id="kerf" type="number" inputMode="decimal" min="0" max="10" step="0.1" value={form.kerf} onChange={(event) => updateField("kerf", event.target.value)} {...errorProps(errors, "kerf")} /><b>mm</b></div></label>
            <FieldError id="kerf-error" message={errors.kerf} />
            <p className="microcopy">Use the measured blade kerf. The nesting estimate conservatively reserves it on each cut dimension.</p>

            </>}

            {step === 2 && <>
            <label className="input-label select-label" htmlFor="pattern">Installation pattern</label>
            <div className="select-shell"><select id="pattern" value={form.pattern || "straight"} onChange={(event) => updateField("pattern", event.target.value)}><option value="straight">Straight lay</option><option value="half-offset">Half-offset (50%)</option><option value="third-offset">One-third offset</option><option value="two-thirds-offset">Two-thirds offset</option><option value="quarter-offset">Quarter offset (25%)</option><option value="diagonal">Diagonal (45°)</option><option value="diagonal-half-offset">Diagonal half-offset (45°)</option><option value="herringbone">Herringbone 90° (2:1 tile)</option></select></div>

            <label className="input-label select-label" htmlFor="layout-start">Layout starting point</label>
            <div className="select-shell"><select id="layout-start" aria-label="Layout starting point" value={form.layoutStart || "centered"} onChange={(event) => updateField("layoutStart", event.target.value)}><option value="centered">Center the pattern</option><option value="top-left">Start at top-left of room bounds</option><option value="optimized">Fewest tiles, every cut ≥ {SEARCH_MIN_CUT_MM} mm</option></select></div>
            {form.layoutStart === "optimized" && <p className="microcopy">Searches grid starting points and keeps the one that needs the fewest stock tiles without cuts under {SEARCH_MIN_CUT_MM} mm. Edge pieces may be uneven; check the look with the client.</p>}

            <label className="cut-rotation-option"><input type="checkbox" checked={form.allowCutRotation === true} onChange={(event) => updateField("allowCutRotation", event.target.checked)} /><span><strong>Allow cut rotation on stock</strong><small>Rectangle cuts only. Turn on only for non-directional tile; grain, print, and finish may restrict rotation.</small></span></label>

            <label className="input-label select-label" htmlFor="orientation">Tile direction{form.pattern === "herringbone" && <span>Set by pattern</span>}</label>
            <div className="select-shell"><select id="orientation" disabled={form.pattern === "herringbone"} value={form.orientation} onChange={(event) => updateField("orientation", event.target.value)}><option value="standard">Tile width across room width</option><option value="rotated">Rotate tile 90°</option></select></div>

            <div className="assumption-card"><p><strong>{validPlan?.geometryMode ? "Polygon-clipped layout." : "Rectangular room layout."}</strong> {validPlan?.geometryMode ? `Each cut is assigned to one source: a new tile or a specific offcut${validPlan.offcutAllocation?.method === "shape-aware" ? ", matched by its true outline" : ", packed by its bounding box with kerf"}. Installers should confirm offcut use on site.` : `The pattern uses ${form.layoutStart === "top-left" ? "a top-left starting point" : "a centered grid"}; no perimeter grout is added. Tile dimensions are finished stock dimensions.`} {form.allowCutRotation ? "Rectangular cut pieces may rotate on stock; verify product direction before cutting." : "Cut pieces keep the entered stock direction."}</p></div>
            {validPlan?.layoutSearch && <div className="layout-warning layout-search-note" role="status"><span>Checked {validPlan.layoutSearch.evaluations} starting points. Chosen layout: {validPlan.layoutSearch.best.stockTiles} stock tiles, smallest cut {formatMm(validPlan.layoutSearch.best.smallestCutMm ?? 0)}.{validPlan.layoutSearch.baseline ? ` Centered layout: ${validPlan.layoutSearch.baseline.stockTiles} tiles, smallest cut ${formatMm(validPlan.layoutSearch.baseline.smallestCutMm ?? 0)}.` : ""}</span></div>}
            {validPlan?.layoutWarnings?.map((warning) => <div className="layout-warning" role="status" key={warning}><span>{warning}</span></div>)}
            </>}

            {step === 3 && <>
            <div className="control-section-heading buffer-heading"><span>Order buffer</span><span>Breakage and repairs</span></div>
            <div className="range-line"><input aria-label="Order buffer percent" type="range" min="0" max="20" step="1" value={form.reserve} onChange={(event) => updateField("reserve", Number(event.target.value))} style={{ "--range-fill": `${Number(form.reserve) * 5}%` }} /><strong>{formatNumber(Number(form.reserve) || 0)}<small>%</small></strong></div>
            <p className="microcopy">Added after tile nesting and rounded up to a whole tile.</p>

            <label className="input-unit carton-unit"><span>Tiles per carton <small>Optional, check the pack label</small></span><div><input id="tilesPerCarton" aria-label="Tiles per carton" type="number" inputMode="numeric" min="1" max="1000" step="1" value={form.tilesPerCarton} onChange={(event) => updateField("tilesPerCarton", event.target.value)} placeholder="Not provided" {...errorProps(errors, "tilesPerCarton")} /><b>tiles</b></div></label>
            <FieldError id="tilesPerCarton-error" message={errors.tilesPerCarton} />
            <p className="microcopy">Carton rounding uses this user-entered value only; catalog pack sizes are currently unverified.</p>

            {localMode ? <div className="save-plan-panel device-save-panel">
              <span className="field-kicker">Saved on this device</span>
              <p role="status">{deviceSavedAt ? `Saved automatically at ${formatTime(deviceSavedAt)}.` : "Saves automatically as you type."} Clearing this browser's site data deletes device plans, so download the PDF for anything you need to keep.</p>
              <label className="input-label" htmlFor="installer-note">Site notes <span>Optional</span></label>
              <textarea id="installer-note" className="text-control note-control" maxLength={1000} value={installerNote} onChange={(event) => setInstallerNote(event.target.value)} placeholder="Measurements to recheck, client choices, access" />
            </div> : demoMode ? <div className="save-plan-panel demo-save-panel"><span className="field-kicker">Demo, nothing is saved</span><p>Start a private project to save plans, compare installer estimates, and record actual installation outcomes.</p><Link className="save-plan-button" href="/signup">Create an account</Link></div> : <div className="save-plan-panel">
              <span className="field-kicker">Save to project</span>
              <label className="input-label" htmlFor="installer-estimate">Installer estimate <span>Optional, whole tiles</span></label>
              <input id="installer-estimate" className="text-control" type="number" min="1" max="100000" step="1" value={installerEstimate} onChange={(event) => { setInstallerEstimate(event.target.value); setSaveMessage(""); }} placeholder="Enter a comparable order count" />
              {installerEstimateInvalid && <p className="save-plan-message" role="alert">Enter a whole number from 1 to 100,000 tiles, or clear the optional field.</p>}
              {installerEstimateBelowFloor && <p className="save-plan-message" role="alert">This is below the {minimumTilesByArea(validPlan)}-tile floor-area minimum. Check units or clear the comparison.</p>}
              <label className="input-label" htmlFor="installer-note">Comparison note <span>Optional</span></label>
              <textarea id="installer-note" className="text-control note-control" maxLength={1000} value={installerNote} onChange={(event) => setInstallerNote(event.target.value)} placeholder="Same room, tile, units, and site assumptions" />
              {saveMessage && <p className="save-plan-message" role="status">{saveMessage}</p>}
              <button className="save-plan-button" type="button" onClick={savePlan} disabled={!validPlan || isSaving || installerEstimateInvalid || installerEstimateBelowFloor}>{isSaving ? "Saving calculation…" : roomPlanId ? "Save new calculation version" : "Save surface plan"}</button>
              <p className="microcopy">Each save records an immutable calculation snapshot and algorithm version. Estimates below the area-only minimum are rejected.</p>
            </div>}
            </>}
            </div>

            {plan.error && <div className="validation-error" role="alert">{errorFields.length ? <span>Fix {errorFields.length === 1 ? "this field" : `these ${errorFields.length} fields`} to build the plan: {errorFields.map((field, index) => <span key={field}>{index ? ", " : ""}<a href={`#${field}`} onClick={(event) => { event.preventDefault(); goToField(field); }}>{FIELD_LABELS[field]}</a></span>)}.</span> : <span>{plan.error}</span>}</div>}

            <div className="step-footer">
              {step > 0 ? <button type="button" className="step-back" onClick={() => setStep(step - 1)}>Back</button> : <span />}
              {step < PLAN_STEPS.length - 1 && <button type="button" className="step-next" onClick={() => setStep(step + 1)}>Next: {PLAN_STEPS[step + 1].title}</button>}
            </div>
          </aside>

          <div className="plan-output-column">
          <section id="plan-view" className="model-panel" data-tour="plan" aria-label={modelView === "3d" ? "Interactive three-dimensional tile layout" : "Interactive two-dimensional tile layout"}>
            <div className="model-topbar"><div><span className="field-kicker">{validPlan ? `Plan ${validPlan.planId}` : "Waiting for valid sizes"}</span><h2>Room in {modelView === "3d" ? "3D" : "2D"}</h2></div>
              <div className="model-actions"><div className="model-view-switch" role="group" aria-label="Choose plan view"><button type="button" aria-pressed={modelView === "2d"} onClick={() => setModelView("2d")}>2D</button><button type="button" aria-pressed={modelView === "3d"} onClick={() => setModelView("3d")}>3D</button></div></div>
            </div>
            <div className="model-viewport" data-lenis-prevent-wheel={modelView === "3d" ? "" : undefined}>
              {validPlan ? modelView === "3d"
                ? <RoomScene plan={validPlan} selectedPieceNumber={activePiece?.number ?? null} onPieceSelect={onPieceSelect} />
                : <RoomPlan2D plan={validPlan} selectedPieceNumber={activePiece?.number ?? null} onPieceSelect={onPieceSelect} />
                : <div className="model-error">{plan.error || "Fix the room and tile inputs to build the model."}</div>}
              {validPlan && <div className={`selection-overlay ${activePiece ? "piece-is-selected" : ""}`} aria-live="polite">
                {activePiece ? <><span className="selection-type">{activePiece.full ? "Full tile" : "Cut piece"} · {activePiece.id || `#${activePiece.number}`}</span><strong>{formatNumber(activePiece.w)} × {formatNumber(activePiece.h)} <small>mm max bounds</small></strong><button type="button" onClick={() => setSelectedPiece(null)}>Clear selection</button></> : <><span>Select a tile</span><small>to inspect piece size and ID</small></>}
              </div>}
            </div>
            <div className="model-caption">
              <div className="model-legend"><span><i className="legend-tile legend-full" /> Full tile</span><span><i className="legend-tile legend-cut" /> Cut piece</span>{validPlan?.pieces.some((piece) => piece.belowMinimumCut) && <span><i className="legend-tile legend-narrow" /> Narrow cut</span>}<span><i className="legend-gap" /> Grout</span></div>
              <div className="model-caption-right">{activePiece ? <><b>Piece {activePiece.number}</b><span>{formatNumber(activePiece.w)} × {formatNumber(activePiece.h)} mm</span></> : <><b>Room grid</b><span>{validPlan ? `${validPlan.columns.length} cols × ${validPlan.rows.length} rows` : "—"}</span></>}</div>
            </div>
            <div className="export-bar" data-tour="exports"><span>Export</span><button className="text-button" type="button" onClick={() => exportPlanSvg(validPlan)} disabled={!validPlan}>SVG plan</button><button className="text-button" type="button" onClick={() => downloadText(`${validPlan.planId.replace(/[^a-z0-9_-]/gi, "-")}-cut-list.csv`, cutListToCsv(validPlan), "text/csv;charset=utf-8")} disabled={!validPlan}>CSV cut list</button><button className="text-button" type="button" onClick={() => printCutList(validPlan, unit)} disabled={!validPlan}>Plan page</button><button className="text-button" type="button" onClick={() => downloadPdf(validPlan, unit)} disabled={!validPlan}>PDF</button><button className="text-button" type="button" onClick={() => downloadText(`${validPlan.planId.replace(/[^a-z0-9_-]/gi, "-")}-order-sheet.csv`, orderSheetToCsv(orderSheet), "text/csv;charset=utf-8")} disabled={!validPlan}>Order sheet</button>{orderSheet && <a className="text-button" href={whatsappShareUrl(orderSheetToText(orderSheet))} target="_blank" rel="noopener noreferrer">WhatsApp quote</a>}</div>
          </section>

        <section id="estimate" className="metrics-grid" data-tour="estimate" aria-label="Plan estimate">
          <article className="metric-card metric-primary"><div className="metric-top"><span>Suggested order</span></div><div className="metric-value">{validPlan ? (validPlan.cartonsToOrder || validPlan.orderQuantity) : "—"}<small>{validPlan?.cartonsToOrder ? "cartons" : "tiles"}</small></div><div className="metric-bottom"><span>{validPlan?.cartonsToOrder ? `${validPlan.tilesToOrder} tiles · ${validPlan.orderQuantity} after buffer` : `includes ${form.reserve}% buffer`}</span></div><div className="metric-accent-line" /></article>
          <article className="metric-card"><div className="metric-top"><span>Tiles before buffer</span></div><div className="metric-value">{validPlan ? validPlan.stockTiles : "—"}<small>tiles</small></div><div className="metric-bottom"><span>{validPlan ? `${validPlan.fullCount} full · ${validPlan.cutPieces.length} cut pieces` : "—"}</span><span>{validPlan ? `${validPlan.pieces.length} pieces` : ""}</span></div></article>
          <article className="metric-card"><div className="metric-top"><span>Quick estimate: area + buffer</span></div><div className="metric-value">{validPlan ? areaBufferEstimate(validPlan) : "—"}<small>tiles</small></div><div className="metric-bottom"><span>{validPlan ? `Area-only minimum ${minimumTilesByArea(validPlan)} plus your buffer. Ignores cuts and kerf, so the plan can order more.` : "—"}</span></div></article>
          <article className="metric-card"><div className="metric-top"><span>Share of stock area used</span></div><div className="metric-value">{validPlan?.utilization ? Math.round(validPlan.utilization.utilizationRatio * 1000) / 10 : "—"}<small>% planned, not measured</small></div><div className="metric-bottom"><span>{validPlan?.utilization ? `${formatArea(validPlan.utilization.reusableOffcutAreaMm2)} reusable offcut area is not taken off the order. Not measured on a real job.` : "—"}</span></div></article>
        </section>

        <section className="detail-grid">
          <article id="cut-list" className="detail-card cut-schedule-card">
            <div className="detail-heading"><div><span className="field-kicker">Cut list</span><h2>Every edge, accounted for.</h2></div><span className="table-count">{validPlan ? `${validPlan.schedule.length} piece types` : "—"}</span></div>
            <div className="schedule-table-wrap"><table className="schedule-table"><thead><tr><th>Type</th><th>Qty</th><th>Piece size <span>W × L</span></th><th>Location</th></tr></thead><tbody>
              {validPlan?.schedule.map((piece, index) => <tr key={`${piece.w}-${piece.h}-${piece.full}-${index}`}><td><span className={`piece-mark ${piece.full ? "piece-full" : "piece-cut"}`} />{piece.full ? "Full tile" : piece.shape === "polygon" ? "Shaped cut" : "Cut piece"}{piece.pieceIds?.length > 0 && <details className="piece-id-details"><summary>{piece.qty} piece IDs</summary><code>{piece.pieceIds.join(", ")}</code></details>}</td><td>{piece.qty}</td><td>{formatNumber(piece.w)} × {formatNumber(piece.h)} mm{piece.shape === "polygon" ? " max bounds" : ""}</td><td>{formatLocation(piece.locations)}</td></tr>)}
              {!validPlan && <tr><td className="empty-row" colSpan="4">Valid dimensions will generate a numbered cut schedule.</td></tr>}
            </tbody></table></div>
            <div className="table-foot"><span>{validPlan ? validPlan.geometryMode ? `${validPlan.cutPaths} polygon cut profiles` : `${validPlan.cutEdges} estimated cut edges` : "—"}</span><span>Select a piece in either view to inspect its ID and dimensions.</span></div>
          </article>

          <article className="detail-card offcut-card">
            <div className="detail-heading"><div><span className="field-kicker">Offcuts</span><h2>Remnants worth a look.</h2></div></div>
            <p className="detail-description">Stock left after every cut has its source. None of these is assigned to a piece in this plan; each fits a 150 × 150 mm square. Installer checks final suitability.</p>
            <div className="offcut-stack">
              {validPlan?.remnants.slice(0, 5).map((entry, index) => <div className="offcut-entry" key={entry.id || `${entry.w}-${entry.h}-${index}`}><OffcutShape entry={entry} plan={validPlan} /><span className="offcut-size">{formatNumber(entry.w)} × {formatNumber(entry.h)} <i>mm</i></span><span className="offcut-quantity">×{entry.qty}</span></div>)}
              {validPlan && validPlan.remnantCount === 0 && <div className="offcut-empty">No leftover piece fits a 150 × 150 mm square in this plan.</div>}
              {!validPlan && <div className="offcut-empty">Offcut candidates appear when the room dimensions are valid.</div>}
            </div>
            <div className="estimate-note"><span>{validPlan?.offcutAllocation?.cutsFromOffcuts ? `${validPlan.offcutAllocation.cutsFromOffcuts} cuts are planned from other cuts\u2019 offcuts. ` : ""}Planning estimate. Kerf is reserved on every cut; breakage and site cutting order can still change reuse.</span></div>
          </article>
        </section>
          </div>
        </section>

        {roomPlanId && <section className="snapshot-history">
          <div className="detail-heading"><div><span className="field-kicker">Audit trail</span><h2>Calculation history</h2></div><span className="table-count">{history.length} saved {history.length === 1 ? "version" : "versions"}</span></div>
          <div className="snapshot-list">{history.map((snapshot) => {
            const savedComparisons = snapshot.installer_comparisons;
            const comparison = Array.isArray(savedComparisons) ? savedComparisons[0] : savedComparisons;
            const delta = comparison ? comparison.installer_estimate_tiles - snapshot.result_summary.orderQuantity : null;
            return <article className="snapshot-row" key={snapshot.id}><div><strong>{snapshot.algorithm_version}</strong><span>{new Date(snapshot.created_at).toLocaleString()}</span></div><div><small>TileLoop order</small><b>{snapshot.result_summary.orderQuantity} tiles</b></div><div><small>Installer usual</small><b>{comparison ? `${comparison.installer_estimate_tiles} tiles` : "Not recorded"}</b></div><div><small>Difference</small><b className={delta == null ? "" : delta > 0 ? "diff-positive" : delta < 0 ? "diff-negative" : "diff-neutral"}>{delta == null ? "—" : `${delta > 0 ? "+" : ""}${delta}`}</b></div><code>{snapshot.input_hash.slice(0, 12)}…</code></article>;
          })}</div>
        </section>}
        <PlannerTour open={tour.open} onClose={tour.close} />
      </main>
  );
}
