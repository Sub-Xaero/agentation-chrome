// ============================================================
// Agentation Chrome Extension – Popup Script
// ============================================================
// Manages the extension popup UI. Communicates with the active
// tab's content script via chrome.tabs.sendMessage and persists
// settings via chrome.storage.local.
// ============================================================

import type {
  Annotation,
  ToolbarSettings,
  OutputDetailLevel,
  MessageType,
} from "../shared/types";
import {
  DEFAULT_SETTINGS,
  OUTPUT_DETAIL_OPTIONS,
  COLOR_OPTIONS,
} from "../shared/types";

// ─── State ──────────────────────────────────────────────────

let isActive = false;
let annotations: Annotation[] = [];
let settings: ToolbarSettings = { ...DEFAULT_SETTINGS };
let settingsOpen = false;
let currentUrl = "";

// ─── SVG Icons ──────────────────────────────────────────────

const ICONS = {
  gear: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  copy: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  check: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  trash: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  x: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  cursor: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4l7.07 17 2.51-7.39L21 11.07z"/></svg>`,
  clear: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`,
};

// ─── Helpers ────────────────────────────────────────────────

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  children?: (Node | string)[],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "className") node.className = v;
      else if (k === "innerHTML") node.innerHTML = v;
      else node.setAttribute(k, v);
    }
  }
  if (children) {
    for (const child of children) {
      node.append(typeof child === "string" ? document.createTextNode(child) : child);
    }
  }
  return node;
}

async function sendToTab(message: MessageType): Promise<unknown> {
  // Route through the background service worker — it finds the correct
  // content tab regardless of how the popup was opened.
  try {
    return await chrome.runtime.sendMessage(message);
  } catch {
    // Background worker may not be ready
    return null;
  }
}

async function saveSettings(updated: Partial<ToolbarSettings>): Promise<void> {
  settings = { ...settings, ...updated };
  await chrome.storage.local.set({ "agentation-settings": settings });
  await sendToTab({ type: "SET_SETTINGS", settings });
}

// ─── Render ─────────────────────────────────────────────────

function render(): void {
  const app = document.getElementById("app");
  if (!app) return;
  app.innerHTML = "";
  app.append(renderHeader(), renderContent(), renderActionBar());
}

// ── Header ──

function renderHeader(): HTMLElement {
  const header = el("header", { className: "popup-header" });

  // Left side: title + badge
  const left = el("div", { className: "header-left" });
  left.append(el("span", { className: "header-title" }, ["Agentation"]));

  const badge = el("span", {
    className: `annotation-badge${annotations.length === 0 ? " empty" : ""}`,
  });
  badge.textContent = String(annotations.length);
  left.append(badge);

  // Right side: settings gear + toggle
  const right = el("div", { className: "header-right" });

  const gearBtn = el("button", {
    className: `settings-btn${settingsOpen ? " active" : ""}`,
    title: "Settings",
  });
  gearBtn.innerHTML = ICONS.gear;
  gearBtn.addEventListener("click", () => {
    settingsOpen = !settingsOpen;
    render();
  });
  right.append(gearBtn);

  const toggle = el("button", {
    className: `toggle-switch${isActive ? " active" : ""}`,
    title: isActive ? "Disable annotation mode" : "Enable annotation mode",
  });
  toggle.addEventListener("click", async () => {
    const desired = !isActive;
    const response = (await sendToTab({ type: "TOGGLE_ACTIVE", active: desired })) as {
      success?: boolean;
      active?: boolean;
    } | null;

    // Use the content script's actual state if available, otherwise use desired
    isActive = response?.active ?? desired;
    render();
  });
  right.append(toggle);

  header.append(left, right);
  return header;
}

// ── Content (annotations list OR empty state, plus settings panel) ──

function renderContent(): HTMLElement {
  const content = el("div", {
    className: `popup-content${!isActive ? " inactive" : ""}`,
  });

  if (annotations.length === 0) {
    content.append(renderEmptyState());
  } else {
    content.append(renderAnnotationList());
  }

  content.append(renderSettingsPanel());
  return content;
}

function renderEmptyState(): HTMLElement {
  const wrap = el("div", { className: "empty-state" });
  const icon = el("div", { className: "empty-state-icon", innerHTML: ICONS.cursor });
  const title = el("div", { className: "empty-state-title" }, ["No annotations yet"]);
  const text = el("div", { className: "empty-state-text" }, [
    "Click elements on the page to annotate them",
  ]);
  wrap.append(icon, title, text);
  return wrap;
}

function renderAnnotationList(): HTMLElement {
  const list = el("div", { className: "annotation-list" });
  annotations.forEach((ann, i) => {
    const item = el("div", { className: "annotation-item" });

    // Number circle
    const num = el("span", { className: "annotation-number" });
    num.style.backgroundColor = settings.annotationColor;
    num.textContent = String(i + 1);

    // Info
    const info = el("div", { className: "annotation-info" });
    const elemName = el("div", { className: "annotation-element" });
    elemName.textContent = ann.element || ann.elementPath || "Unknown element";
    info.append(elemName);

    if (ann.comment) {
      const comment = el("div", { className: "annotation-comment" });
      comment.textContent = ann.comment;
      info.append(comment);
    } else {
      const comment = el("div", { className: "annotation-comment empty" });
      comment.textContent = "No comment";
      info.append(comment);
    }

    // Delete button
    const del = el("button", {
      className: "annotation-delete",
      title: "Delete annotation",
    });
    del.innerHTML = ICONS.x;
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      annotations = annotations.filter((a) => a.id !== ann.id);
      await sendToTab({
        type: "SET_ANNOTATIONS",
        annotations,
        url: currentUrl,
      });
      render();
    });

    item.append(num, info, del);
    list.append(item);
  });
  return list;
}

// ── Settings Panel ──

function renderSettingsPanel(): HTMLElement {
  const panel = el("div", {
    className: `settings-panel${settingsOpen ? " open" : ""}`,
  });
  const inner = el("div", { className: "settings-inner" });

  // Output detail level
  const detailGroup = el("div", { className: "setting-group" });
  detailGroup.append(el("label", { className: "setting-label" }, ["Output Detail"]));

  const select = el("select", { className: "setting-select" });
  for (const opt of OUTPUT_DETAIL_OPTIONS) {
    const option = el("option", { value: opt.value });
    option.textContent = opt.label;
    if (opt.value === settings.outputDetail) option.selected = true;
    select.append(option);
  }
  select.addEventListener("change", () => {
    saveSettings({ outputDetail: select.value as OutputDetailLevel });
  });
  detailGroup.append(select);
  inner.append(detailGroup);

  // Auto-clear after copy
  const autoClearRow = el("div", { className: "setting-row" });
  autoClearRow.append(
    el("span", { className: "setting-row-label" }, ["Auto-clear after copy"]),
  );
  const autoClearToggle = el("button", {
    className: `checkbox-toggle${settings.autoClearAfterCopy ? " active" : ""}`,
  });
  autoClearToggle.addEventListener("click", () => {
    saveSettings({ autoClearAfterCopy: !settings.autoClearAfterCopy });
    render();
  });
  autoClearRow.append(autoClearToggle);
  inner.append(autoClearRow);

  // Block interactions toggle
  const blockRow = el("div", { className: "setting-row" });
  blockRow.append(
    el("span", { className: "setting-row-label" }, ["Block page interactions"]),
  );
  const blockToggle = el("button", {
    className: `checkbox-toggle${settings.blockInteractions ? " active" : ""}`,
  });
  blockToggle.addEventListener("click", () => {
    saveSettings({ blockInteractions: !settings.blockInteractions });
    render();
  });
  blockRow.append(blockToggle);
  inner.append(blockRow);

  // Annotation color
  const colorGroup = el("div", { className: "setting-group" });
  colorGroup.append(
    el("label", { className: "setting-label" }, ["Annotation Color"]),
  );
  const swatches = el("div", { className: "color-swatches" });
  for (const color of COLOR_OPTIONS) {
    const swatch = el("button", {
      className: `color-swatch${settings.annotationColor === color.value ? " selected" : ""}`,
      title: color.label,
    });
    swatch.style.backgroundColor = color.value;
    swatch.addEventListener("click", () => {
      saveSettings({ annotationColor: color.value });
      render();
    });
    swatches.append(swatch);
  }
  colorGroup.append(swatches);
  inner.append(colorGroup);

  panel.append(inner);
  return panel;
}

// ── Action Bar ──

function renderActionBar(): HTMLElement {
  const bar = el("div", { className: "action-bar" });
  const hasAnnotations = annotations.length > 0;

  // Copy button
  const copyBtn = el("button", {
    className: "btn btn-primary",
    ...(hasAnnotations ? {} : { disabled: "true" }),
  });
  copyBtn.innerHTML = `${ICONS.copy} <span>Copy Output</span>`;
  copyBtn.addEventListener("click", async () => {
    if (!hasAnnotations) return;
    const resp = (await sendToTab({
      type: "COPY_OUTPUT",
      detailLevel: settings.outputDetail,
    })) as { success?: boolean; output?: string } | null;

    if (resp?.output) {
      await navigator.clipboard.writeText(resp.output);
    }

    // Visual feedback
    copyBtn.classList.add("copied");
    copyBtn.innerHTML = `${ICONS.check} <span>Copied!</span>`;

    setTimeout(async () => {
      if (settings.autoClearAfterCopy) {
        annotations = [];
        sendToTab({ type: "CLEAR_ANNOTATIONS", url: currentUrl });
      }
      if (isActive) {
        const response = (await sendToTab({ type: "TOGGLE_ACTIVE", active: false })) as {
          success?: boolean;
          active?: boolean;
        } | null;
        isActive = response?.active ?? false;
      }
      render();
    }, 1200);
  });
  bar.append(copyBtn);

  // Clear button
  const clearBtn = el("button", {
    className: "btn btn-secondary",
    ...(hasAnnotations ? {} : { disabled: "true" }),
  });
  clearBtn.innerHTML = `${ICONS.clear} <span>Clear All</span>`;
  clearBtn.addEventListener("click", async () => {
    if (!hasAnnotations) return;
    annotations = [];
    await sendToTab({ type: "CLEAR_ANNOTATIONS", url: currentUrl });
    render();
  });
  bar.append(clearBtn);

  return bar;
}

// ─── Initialization ─────────────────────────────────────────

async function init(): Promise<void> {
  // 1. Load settings from storage
  const stored = await chrome.storage.local.get("agentation-settings");
  if (stored["agentation-settings"]) {
    settings = { ...DEFAULT_SETTINGS, ...stored["agentation-settings"] };
  }

  // 2. Request state from the content script (relayed via background worker)
  try {
    const response = (await sendToTab({ type: "GET_STATE" })) as {
      active: boolean;
      annotations: Annotation[];
      url: string;
    } | null;
    if (response) {
      isActive = response.active;
      annotations = response.annotations ?? [];
      currentUrl = response.url ?? "";
    }
  } catch {
    // Content script not available on this page
  }

  // 3. Render
  render();
}

// ─── Listen for runtime messages (state updates from content script) ──

chrome.runtime.onMessage.addListener(
  (message: MessageType, _sender, _sendResponse) => {
    if (message.type === "ANNOTATIONS_UPDATED") {
      annotations = message.annotations;
      currentUrl = message.url;
      render();
    } else if (message.type === "ACTIVE_STATE_CHANGED") {
      isActive = message.active;
      render();
    }
  },
);

// ─── Listen for storage changes ─────────────────────────────

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes["agentation-settings"]?.newValue) {
    settings = { ...DEFAULT_SETTINGS, ...changes["agentation-settings"].newValue };
    render();
  }
});

// ─── Boot ───────────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", init);
