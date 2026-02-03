// =============================================================================
// Agentation Content Script
// =============================================================================
//
// Injected into web pages to provide element annotation functionality.
// Communicates with the popup and background script via chrome.runtime messaging.
// All UI renders inside a shadow DOM to prevent style conflicts with the host page.
//

import type {
  Annotation,
  ToolbarSettings,
  MessageType,
} from "../shared/types";
import { DEFAULT_SETTINGS } from "../shared/types";
import {
  identifyElement,
  getNearbyText,
  getElementClasses,
  getForensicComputedStyles,
  getFullElementPath,
  getAccessibilityInfo,
  getNearbyElements,
} from "../shared/element-identification";
import {
  loadAnnotations,
  saveAnnotations,
  clearAnnotations as clearStoredAnnotations,
  loadSettings,
} from "../shared/storage";
import { generateOutput } from "../shared/output";

// =============================================================================
// State
// =============================================================================

let isActive = false;
let annotations: Annotation[] = [];
let settings: ToolbarSettings = { ...DEFAULT_SETTINGS };

// DOM references (inside shadow DOM)
let shadowHost: HTMLDivElement | null = null;
let shadowRoot: ShadowRoot | null = null;
let hoverOverlay: HTMLDivElement | null = null;
let hoverTooltip: HTMLDivElement | null = null;
let markersContainer: HTMLDivElement | null = null;
let indicatorEl: HTMLDivElement | null = null;
let popupContainer: HTMLDivElement | null = null;
let blockingOverlay: HTMLDivElement | null = null;

// Popup state
let activePopup: {
  type: "new" | "edit";
  annotationId?: string;
  element: HTMLDivElement;
} | null = null;

// =============================================================================
// Shadow DOM Setup
// =============================================================================

function initShadowDOM(): void {
  if (shadowHost) return; // Already initialized

  shadowHost = document.createElement("div");
  shadowHost.id = "agentation-shadow-host";
  document.documentElement.appendChild(shadowHost);

  shadowRoot = shadowHost.attachShadow({ mode: "open" });

  // Inject shadow DOM styles
  const style = document.createElement("style");
  style.textContent = getShadowStyles();
  shadowRoot.appendChild(style);

  // Create containers
  hoverOverlay = document.createElement("div");
  hoverOverlay.className = "agentation-hover-overlay";
  shadowRoot.appendChild(hoverOverlay);

  hoverTooltip = document.createElement("div");
  hoverTooltip.className = "agentation-hover-tooltip";
  shadowRoot.appendChild(hoverTooltip);

  markersContainer = document.createElement("div");
  markersContainer.className = "agentation-markers";
  shadowRoot.appendChild(markersContainer);

  popupContainer = document.createElement("div");
  popupContainer.className = "agentation-popup-container";
  shadowRoot.appendChild(popupContainer);

  indicatorEl = document.createElement("div");
  indicatorEl.className = "agentation-indicator";
  indicatorEl.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <line x1="12" y1="8" x2="12" y2="12"/>
      <line x1="12" y1="16" x2="12.01" y2="16"/>
    </svg>
    <span>Agentation Active</span>
  `;
  shadowRoot.appendChild(indicatorEl);

  blockingOverlay = document.createElement("div");
  blockingOverlay.className = "agentation-blocking-overlay";
  shadowRoot.appendChild(blockingOverlay);
}

// =============================================================================
// Shadow DOM Styles
// =============================================================================

function getShadowStyles(): string {
  return `
    /* Reset within shadow DOM */
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    /* ---- Hover Overlay ---- */
    .agentation-hover-overlay {
      position: fixed;
      pointer-events: none;
      border: 2px solid #3c82f7;
      background: rgba(60, 130, 247, 0.08);
      border-radius: 3px;
      z-index: 2147483640;
      display: none;
      transition: top 0.07s ease, left 0.07s ease, width 0.07s ease, height 0.07s ease;
    }
    .agentation-hover-overlay.visible {
      display: block;
    }

    /* ---- Hover Tooltip ---- */
    .agentation-hover-tooltip {
      position: fixed;
      pointer-events: none;
      background: rgba(20, 20, 28, 0.95);
      color: #e8e8ec;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      line-height: 1.4;
      padding: 5px 9px;
      border-radius: 6px;
      z-index: 2147483641;
      display: none;
      max-width: 350px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
      backdrop-filter: blur(8px);
    }
    .agentation-hover-tooltip.visible {
      display: block;
    }
    .agentation-hover-tooltip .tooltip-name {
      font-weight: 600;
      color: #fff;
    }
    .agentation-hover-tooltip .tooltip-path {
      color: #999;
      margin-left: 6px;
      font-size: 11px;
    }

    /* ---- Active Indicator ---- */
    .agentation-indicator {
      position: fixed;
      bottom: 16px;
      right: 16px;
      background: rgba(20, 20, 28, 0.92);
      color: #e8e8ec;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      font-weight: 500;
      padding: 7px 12px;
      border-radius: 8px;
      display: none;
      align-items: center;
      gap: 7px;
      z-index: 2147483642;
      pointer-events: auto;
      box-shadow: 0 2px 12px rgba(0, 0, 0, 0.3);
      backdrop-filter: blur(8px);
      border: 1px solid rgba(255, 255, 255, 0.08);
      user-select: none;
      animation: agentation-fadein 0.2s ease;
    }
    .agentation-indicator.visible {
      display: flex;
    }
    .agentation-indicator svg {
      flex-shrink: 0;
      color: #34C759;
    }

    /* ---- Markers Container ---- */
    .agentation-markers {
      position: absolute;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      z-index: 2147483643;
    }

    /* ---- Annotation Marker ---- */
    .agentation-marker {
      position: absolute;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      color: #fff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      pointer-events: auto;
      z-index: 2147483643;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3), 0 0 0 2px rgba(255, 255, 255, 0.9);
      transition: transform 0.15s ease, box-shadow 0.15s ease;
      animation: agentation-marker-enter 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
      user-select: none;
      line-height: 1;
    }
    .agentation-marker:hover {
      transform: scale(1.15);
      box-shadow: 0 3px 12px rgba(0, 0, 0, 0.4), 0 0 0 2px rgba(255, 255, 255, 1);
    }
    .agentation-marker.fixed {
      position: fixed;
    }

    /* ---- Popup Container ---- */
    .agentation-popup-container {
      position: absolute;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      z-index: 2147483645;
    }

    /* ---- Comment Popup ---- */
    .agentation-popup {
      position: absolute;
      width: 300px;
      background: rgba(28, 28, 36, 0.97);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      padding: 0;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.05);
      backdrop-filter: blur(16px);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      pointer-events: auto;
      animation: agentation-popup-enter 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
      z-index: 2147483645;
      overflow: hidden;
    }
    .agentation-popup.fixed {
      position: fixed;
    }
    .agentation-popup.exiting {
      animation: agentation-popup-exit 0.15s ease forwards;
    }

    .agentation-popup-header {
      padding: 10px 14px 6px;
      font-size: 12px;
      font-weight: 600;
      color: #aaa;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }
    .agentation-popup-header .element-name {
      color: #ddd;
    }

    .agentation-popup-selected-text {
      padding: 6px 14px;
      font-size: 11px;
      color: #888;
      font-style: italic;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .agentation-popup-selected-text::before {
      content: "\\201C";
    }
    .agentation-popup-selected-text::after {
      content: "\\201D";
    }

    .agentation-popup-body {
      padding: 10px 14px;
    }

    .agentation-popup textarea {
      width: 100%;
      min-height: 60px;
      background: rgba(255, 255, 255, 0.06);
      border: 1.5px solid rgba(255, 255, 255, 0.1);
      border-radius: 8px;
      color: #e8e8ec;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.5;
      padding: 8px 10px;
      resize: vertical;
      outline: none;
      transition: border-color 0.15s ease;
    }
    .agentation-popup textarea:focus {
      border-color: #3c82f7;
    }
    .agentation-popup textarea::placeholder {
      color: #666;
    }

    .agentation-popup-actions {
      display: flex;
      gap: 8px;
      padding: 0 14px 12px;
      justify-content: flex-end;
    }

    .agentation-popup-btn {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      font-weight: 600;
      padding: 6px 14px;
      border-radius: 7px;
      border: none;
      cursor: pointer;
      transition: opacity 0.12s ease, transform 0.1s ease;
      line-height: 1.3;
    }
    .agentation-popup-btn:active {
      transform: scale(0.96);
    }

    .agentation-popup-btn.cancel {
      background: rgba(255, 255, 255, 0.08);
      color: #aaa;
    }
    .agentation-popup-btn.cancel:hover {
      background: rgba(255, 255, 255, 0.12);
      color: #ccc;
    }

    .agentation-popup-btn.save {
      background: #3c82f7;
      color: #fff;
    }
    .agentation-popup-btn.save:hover {
      opacity: 0.9;
    }
    .agentation-popup-btn.save:disabled {
      opacity: 0.4;
      cursor: default;
    }

    .agentation-popup-btn.delete {
      background: rgba(255, 59, 48, 0.15);
      color: #FF3B30;
      margin-right: auto;
    }
    .agentation-popup-btn.delete:hover {
      background: rgba(255, 59, 48, 0.25);
    }

    /* ---- Blocking Overlay ---- */
    .agentation-blocking-overlay {
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      z-index: 2147483630;
      pointer-events: none;
      display: none;
    }
    .agentation-blocking-overlay.active {
      display: block;
      pointer-events: auto;
    }

    /* ---- Animations ---- */
    @keyframes agentation-fadein {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes agentation-marker-enter {
      from { opacity: 0; transform: scale(0.3); }
      to { opacity: 1; transform: scale(1); }
    }
    @keyframes agentation-popup-enter {
      from { opacity: 0; transform: scale(0.92) translateY(4px); }
      to { opacity: 1; transform: scale(1) translateY(0); }
    }
    @keyframes agentation-popup-exit {
      from { opacity: 1; transform: scale(1); }
      to { opacity: 0; transform: scale(0.95) translateY(4px); }
    }
  `;
}

// =============================================================================
// Utility Helpers
// =============================================================================

function generateId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isElementFixed(element: HTMLElement): boolean {
  let current: HTMLElement | null = element;
  while (current && current !== document.body) {
    const style = window.getComputedStyle(current);
    if (style.position === "fixed" || style.position === "sticky") {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

function isOwnElement(el: Element): boolean {
  if (!shadowHost) return false;
  return shadowHost.contains(el) || el === shadowHost;
}

function getPageUrl(): string {
  return window.location.href;
}

function getPathname(): string {
  return window.location.pathname;
}

// =============================================================================
// Annotations Persistence
// =============================================================================

async function loadPageAnnotations(): Promise<void> {
  const url = getPageUrl();
  annotations = await loadAnnotations(url);
  renderMarkers();
}

async function savePageAnnotations(): Promise<void> {
  const url = getPageUrl();
  await saveAnnotations(url, annotations);
}

async function clearPageAnnotations(): Promise<void> {
  const url = getPageUrl();
  await clearStoredAnnotations(url);
  annotations = [];
  renderMarkers();
  closePopup();
}

// =============================================================================
// Settings
// =============================================================================

async function loadSettingsFromStorage(): Promise<void> {
  try {
    settings = await loadSettings();
  } catch {
    // Use defaults
  }
  applySettings();
}

function applySettings(): void {
  // Update marker colors
  renderMarkers();
  // Update blocking overlay
  updateBlockingOverlay();
  // Update hover overlay color
  if (hoverOverlay) {
    hoverOverlay.style.borderColor = settings.annotationColor;
    hoverOverlay.style.background = hexToRgba(settings.annotationColor, 0.08);
  }
}

function updateBlockingOverlay(): void {
  if (!blockingOverlay) return;
  if (isActive) {
    blockingOverlay.classList.add("active");
    blockingOverlay.style.cursor = settings.blockInteractions ? "crosshair" : "";
  } else {
    blockingOverlay.classList.remove("active");
    blockingOverlay.style.cursor = "";
  }
}

// =============================================================================
// Activation / Deactivation
// =============================================================================

function activate(): void {
  if (isActive) return;
  isActive = true;

  initShadowDOM();
  loadSettingsFromStorage();
  loadPageAnnotations();

  // Show indicator
  if (indicatorEl) {
    indicatorEl.classList.add("visible");
  }

  // Attach event listeners
  document.addEventListener("mousemove", handleMouseMove, true);
  document.addEventListener("click", handleClick, true);
  document.addEventListener("scroll", handleScroll, true);
  document.addEventListener("keydown", handleKeyDown, true);

  updateBlockingOverlay();
}

function deactivate(): void {
  if (!isActive) return;
  isActive = false;

  // Hide indicator
  if (indicatorEl) {
    indicatorEl.classList.remove("visible");
  }

  // Hide hover elements
  hideHover();

  // Close any open popup
  closePopup();

  // Remove event listeners
  document.removeEventListener("mousemove", handleMouseMove, true);
  document.removeEventListener("click", handleClick, true);
  document.removeEventListener("scroll", handleScroll, true);
  document.removeEventListener("keydown", handleKeyDown, true);

  // Hide blocking overlay
  if (blockingOverlay) {
    blockingOverlay.classList.remove("active");
  }
}

function toggleActive(forceState?: boolean): void {
  const newState = forceState !== undefined ? forceState : !isActive;
  if (newState) {
    activate();
  } else {
    deactivate();
  }
  // Notify background/popup of state change
  chrome.runtime.sendMessage({
    type: "ACTIVE_STATE_CHANGED",
    active: isActive,
  } satisfies MessageType).catch(() => {
    // Popup might be closed
  });
}

// =============================================================================
// Hover Highlight
// =============================================================================

function handleMouseMove(e: MouseEvent): void {
  if (!isActive || activePopup) return;

  // Temporarily disable overlay pointer-events so elementFromPoint
  // returns the real page element underneath, not the shadow host.
  if (blockingOverlay && blockingOverlay.classList.contains("active")) {
    blockingOverlay.style.pointerEvents = "none";
  }
  const target = document.elementFromPoint(e.clientX, e.clientY);
  if (blockingOverlay) {
    blockingOverlay.style.pointerEvents = "";
  }

  if (!target || !(target instanceof HTMLElement)) {
    hideHover();
    return;
  }

  // Skip our own shadow DOM elements
  if (isOwnElement(target)) {
    hideHover();
    return;
  }

  showHover(target, e.clientX, e.clientY);
}

function showHover(target: HTMLElement, mouseX: number, mouseY: number): void {
  if (!hoverOverlay || !hoverTooltip) return;

  const rect = target.getBoundingClientRect();
  const { name, path } = identifyElement(target);

  // Position overlay on element
  hoverOverlay.style.top = `${rect.top}px`;
  hoverOverlay.style.left = `${rect.left}px`;
  hoverOverlay.style.width = `${rect.width}px`;
  hoverOverlay.style.height = `${rect.height}px`;
  hoverOverlay.style.borderColor = settings.annotationColor;
  hoverOverlay.style.background = hexToRgba(settings.annotationColor, 0.08);
  hoverOverlay.classList.add("visible");

  // Position tooltip near cursor
  hoverTooltip.innerHTML = `<span class="tooltip-name">${escapeHtml(name)}</span><span class="tooltip-path">${escapeHtml(path)}</span>`;

  // Calculate tooltip position, keeping it on screen
  const tooltipX = Math.min(mouseX + 14, window.innerWidth - 360);
  const tooltipY = mouseY + 20;
  hoverTooltip.style.left = `${Math.max(4, tooltipX)}px`;
  hoverTooltip.style.top = `${tooltipY}px`;
  hoverTooltip.classList.add("visible");
}

function hideHover(): void {
  if (hoverOverlay) {
    hoverOverlay.classList.remove("visible");
  }
  if (hoverTooltip) {
    hoverTooltip.classList.remove("visible");
  }
}

function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// =============================================================================
// Click to Annotate
// =============================================================================

function handleClick(e: MouseEvent): void {
  if (!isActive) return;

  const target = e.target as HTMLElement;

  // Check if click was on a shadow DOM element (marker, popup, etc.)
  // The event target for shadow DOM clicks will be the shadow host
  const composedPath = e.composedPath();
  const actualTarget = composedPath[0] as HTMLElement;
  const clickedBlockingOverlay = actualTarget === blockingOverlay;
  const clickedShadowElement = composedPath.some((el) => {
    if (el instanceof HTMLElement) {
      return el === shadowHost;
    }
    return false;
  });

  // If the click is inside our shadow host (marker, popup, etc.), let it pass
  // through to shadow DOM handlers — unless it hit the blocking overlay,
  // which should be treated as a page click for annotation purposes.
  if (!clickedBlockingOverlay && (clickedShadowElement || isOwnElement(target))) {
    return;
  }

  // Prevent default page behavior
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();

  // If there's already a popup open, close it
  if (activePopup) {
    closePopup();
    return;
  }

  // Hide hover while popup is shown
  hideHover();

  // Get the real element under the click (overlay captures all clicks)
  let clickTarget = target;
  if (clickedBlockingOverlay && blockingOverlay) {
    blockingOverlay.style.pointerEvents = "none";
    const realTarget = document.elementFromPoint(e.clientX, e.clientY);
    blockingOverlay.style.pointerEvents = "";
    if (realTarget && realTarget instanceof HTMLElement && !isOwnElement(realTarget)) {
      clickTarget = realTarget;
    }
  }

  // Identify the element
  const { name, path } = identifyElement(clickTarget);
  const nearbyText = getNearbyText(clickTarget);
  const cssClasses = getElementClasses(clickTarget);
  const boundingBox = clickTarget.getBoundingClientRect();
  const fixed = isElementFixed(clickTarget);

  // Check for text selection
  const selection = window.getSelection();
  const selectedText = selection && selection.toString().trim() ? selection.toString().trim() : undefined;

  // Calculate annotation position
  const xPercent = (e.clientX / window.innerWidth) * 100;
  const yPos = fixed ? e.clientY : e.clientY + window.scrollY;

  // Gather extended element data (always collected; output level controls what's included)
  const forensicStyles = getForensicComputedStyles(clickTarget);
  const fullPath = getFullElementPath(clickTarget);
  const accessibility = getAccessibilityInfo(clickTarget);
  const nearbyElements = getNearbyElements(clickTarget);

  // Show comment popup
  showNewAnnotationPopup({
    x: xPercent,
    y: yPos,
    clientX: e.clientX,
    clientY: e.clientY,
    element: name,
    elementPath: path,
    selectedText,
    boundingBox: {
      x: boundingBox.x,
      y: boundingBox.y,
      width: boundingBox.width,
      height: boundingBox.height,
    },
    nearbyText,
    cssClasses,
    isFixed: fixed,
    computedStyles: forensicStyles,
    fullPath,
    accessibility,
    nearbyElements,
  });
}

// =============================================================================
// Popup Management
// =============================================================================

interface NewAnnotationData {
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  element: string;
  elementPath: string;
  selectedText?: string;
  boundingBox?: { x: number; y: number; width: number; height: number };
  nearbyText?: string;
  cssClasses?: string;
  isFixed?: boolean;
  computedStyles?: string;
  fullPath?: string;
  accessibility?: string;
  nearbyElements?: string;
}

function showNewAnnotationPopup(data: NewAnnotationData): void {
  if (!popupContainer || !shadowRoot) return;

  const popup = createPopupElement({
    headerText: data.element,
    selectedText: data.selectedText,
    placeholder: "What should change?",
    submitLabel: "Save",
    initialValue: "",
    isFixed: data.isFixed,
    onSubmit: (comment: string) => {
      const annotation: Annotation = {
        id: generateId(),
        x: data.x,
        y: data.y,
        comment,
        element: data.element,
        elementPath: data.elementPath,
        timestamp: Date.now(),
        selectedText: data.selectedText,
        boundingBox: data.boundingBox,
        nearbyText: data.nearbyText,
        cssClasses: data.cssClasses,
        isFixed: data.isFixed,
        computedStyles: data.computedStyles,
        fullPath: data.fullPath,
        accessibility: data.accessibility,
        nearbyElements: data.nearbyElements,
      };

      annotations.push(annotation);
      savePageAnnotations();
      renderMarkers();
      closePopup();

      // Notify popup/background
      notifyAnnotationsUpdated();
    },
    onCancel: () => {
      closePopup();
    },
  });

  // Position popup near the click point
  const popupX = clampPopupX(data.clientX);
  const popupY = data.isFixed ? data.clientY : data.clientY + window.scrollY;

  popup.style.left = `${popupX}px`;
  popup.style.top = `${popupY + 16}px`;
  if (data.isFixed) {
    popup.classList.add("fixed");
  }

  popupContainer.innerHTML = "";
  popupContainer.appendChild(popup);

  activePopup = { type: "new", element: popup };

  // Focus textarea
  const textarea = popup.querySelector("textarea");
  if (textarea) {
    setTimeout(() => textarea.focus(), 50);
  }
}

function showEditAnnotationPopup(annotation: Annotation, markerEl: HTMLElement): void {
  if (!popupContainer || !shadowRoot) return;

  const popup = createPopupElement({
    headerText: annotation.element,
    selectedText: annotation.selectedText,
    placeholder: "Update your comment...",
    submitLabel: "Update",
    initialValue: annotation.comment,
    showDelete: true,
    isFixed: annotation.isFixed,
    onSubmit: (comment: string) => {
      // Update annotation
      const idx = annotations.findIndex((a) => a.id === annotation.id);
      if (idx !== -1) {
        annotations[idx] = { ...annotations[idx], comment };
        savePageAnnotations();
        renderMarkers();
        notifyAnnotationsUpdated();
      }
      closePopup();
    },
    onCancel: () => {
      closePopup();
    },
    onDelete: () => {
      // Delete annotation
      annotations = annotations.filter((a) => a.id !== annotation.id);
      savePageAnnotations();
      renderMarkers();
      closePopup();
      notifyAnnotationsUpdated();
    },
  });

  // Position popup near the marker
  const markerRect = markerEl.getBoundingClientRect();
  const popupX = clampPopupX(markerRect.left + markerRect.width / 2);
  const popupY = annotation.isFixed ? markerRect.bottom : markerRect.bottom + window.scrollY;

  popup.style.left = `${popupX}px`;
  popup.style.top = `${popupY + 8}px`;
  if (annotation.isFixed) {
    popup.classList.add("fixed");
  }

  popupContainer.innerHTML = "";
  popupContainer.appendChild(popup);

  activePopup = { type: "edit", annotationId: annotation.id, element: popup };

  // Focus textarea
  const textarea = popup.querySelector("textarea");
  if (textarea) {
    setTimeout(() => {
      textarea.focus();
      textarea.selectionStart = textarea.selectionEnd = textarea.value.length;
    }, 50);
  }
}

interface PopupOptions {
  headerText: string;
  selectedText?: string;
  placeholder: string;
  submitLabel: string;
  initialValue: string;
  showDelete?: boolean;
  isFixed?: boolean;
  onSubmit: (text: string) => void;
  onCancel: () => void;
  onDelete?: () => void;
}

function createPopupElement(options: PopupOptions): HTMLDivElement {
  const popup = document.createElement("div");
  popup.className = "agentation-popup";

  // Header
  const header = document.createElement("div");
  header.className = "agentation-popup-header";
  header.innerHTML = `<span class="element-name">${escapeHtml(options.headerText)}</span>`;
  popup.appendChild(header);

  // Selected text
  if (options.selectedText) {
    const quote = document.createElement("div");
    quote.className = "agentation-popup-selected-text";
    const truncated = options.selectedText.length > 80
      ? options.selectedText.slice(0, 80) + "..."
      : options.selectedText;
    quote.textContent = truncated;
    popup.appendChild(quote);
  }

  // Body with textarea
  const body = document.createElement("div");
  body.className = "agentation-popup-body";

  const textarea = document.createElement("textarea");
  textarea.placeholder = options.placeholder;
  textarea.value = options.initialValue;
  textarea.rows = 2;

  // Handle keyboard events
  textarea.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const text = textarea.value.trim();
      if (text) {
        options.onSubmit(text);
      }
    }
    if (e.key === "Escape") {
      options.onCancel();
    }
    // Stop propagation so page hotkeys don't fire
    e.stopPropagation();
  });

  body.appendChild(textarea);
  popup.appendChild(body);

  // Actions
  const actions = document.createElement("div");
  actions.className = "agentation-popup-actions";

  if (options.showDelete && options.onDelete) {
    const deleteBtn = document.createElement("button");
    deleteBtn.className = "agentation-popup-btn delete";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      options.onDelete!();
    });
    actions.appendChild(deleteBtn);
  }

  const cancelBtn = document.createElement("button");
  cancelBtn.className = "agentation-popup-btn cancel";
  cancelBtn.textContent = "Cancel";
  cancelBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    options.onCancel();
  });
  actions.appendChild(cancelBtn);

  const saveBtn = document.createElement("button");
  saveBtn.className = "agentation-popup-btn save";
  saveBtn.textContent = options.submitLabel;
  saveBtn.style.backgroundColor = settings.annotationColor;
  saveBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const text = textarea.value.trim();
    if (text) {
      options.onSubmit(text);
    }
  });
  actions.appendChild(saveBtn);

  popup.appendChild(actions);

  // Prevent clicks inside popup from triggering page click handler
  popup.addEventListener("click", (e) => {
    e.stopPropagation();
  });
  popup.addEventListener("mousedown", (e) => {
    e.stopPropagation();
  });

  return popup;
}

function closePopup(): void {
  if (!activePopup || !popupContainer) {
    activePopup = null;
    return;
  }

  // Animate out
  activePopup.element.classList.add("exiting");
  const el = activePopup.element;
  activePopup = null;

  setTimeout(() => {
    if (el.parentElement) {
      el.parentElement.removeChild(el);
    }
  }, 150);
}

function clampPopupX(clientX: number): number {
  const popupWidth = 300;
  const margin = 12;
  const maxX = window.innerWidth - popupWidth - margin;
  return Math.max(margin, Math.min(clientX - popupWidth / 2, maxX));
}

// =============================================================================
// Annotation Markers
// =============================================================================

function renderMarkers(): void {
  if (!markersContainer) return;
  markersContainer.innerHTML = "";

  annotations.forEach((annotation, index) => {
    const marker = document.createElement("div");
    marker.className = "agentation-marker";
    if (annotation.isFixed) {
      marker.classList.add("fixed");
    }
    marker.textContent = `${index + 1}`;
    marker.style.backgroundColor = settings.annotationColor;

    // Position marker
    const leftPx = (annotation.x / 100) * window.innerWidth;
    marker.style.left = `${leftPx - 13}px`; // Center the 26px marker
    marker.style.top = `${annotation.y - 13}px`; // Center the 26px marker

    // Click handler to open edit popup
    marker.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();

      if (activePopup && activePopup.annotationId === annotation.id) {
        closePopup();
        return;
      }

      closePopup();
      showEditAnnotationPopup(annotation, marker);
    });

    marker.addEventListener("mousedown", (e) => {
      e.stopPropagation();
    });

    markersContainer!.appendChild(marker);
  });
}

// =============================================================================
// Scroll Handling
// =============================================================================

function handleScroll(): void {
  // Reposition markers on scroll (they are absolute positioned in the document)
  // Fixed markers handle their own positioning via CSS position: fixed
  // No action needed -- absolute markers follow the document, fixed markers stay put
}

// =============================================================================
// Keyboard Handling
// =============================================================================

function handleKeyDown(e: KeyboardEvent): void {
  if (!isActive) return;

  // Escape to close popup or deactivate
  if (e.key === "Escape") {
    if (activePopup) {
      closePopup();
      e.preventDefault();
      e.stopPropagation();
    }
  }
}

// =============================================================================
// Message Handling
// =============================================================================

chrome.runtime.onMessage.addListener(
  (
    message: MessageType,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ) => {
    switch (message.type) {
      case "TOGGLE_ACTIVE": {
        toggleActive(message.active);
        sendResponse({ success: true, active: isActive });
        break;
      }

      case "GET_STATE": {
        sendResponse({
          active: isActive,
          annotations: annotations,
          url: getPageUrl(),
        } satisfies {
          active: boolean;
          annotations: Annotation[];
          url: string;
        });
        break;
      }

      case "CLEAR_ANNOTATIONS": {
        clearPageAnnotations().then(() => {
          sendResponse({ success: true });
          notifyAnnotationsUpdated();
        });
        return true; // Will respond asynchronously
      }

      case "COPY_OUTPUT": {
        const output = generateOutput(
          annotations,
          getPathname(),
          message.detailLevel,
        );
        // Return the output to the caller (popup) so it can write to clipboard.
        // The popup has document focus, so clipboard.writeText works there.
        if (settings.autoClearAfterCopy) {
          clearPageAnnotations().then(() => {
            notifyAnnotationsUpdated();
          });
        }
        sendResponse({ success: true, output });
        return false;
      }

      case "SET_SETTINGS": {
        settings = { ...DEFAULT_SETTINGS, ...message.settings };
        chrome.storage.local.set({ "agentation-settings": settings });
        applySettings();
        sendResponse({ success: true });
        break;
      }

      case "GET_SETTINGS": {
        sendResponse({ settings });
        break;
      }

      case "SET_ANNOTATIONS": {
        annotations = message.annotations;
        savePageAnnotations();
        renderMarkers();
        sendResponse({ success: true });
        break;
      }

      default:
        break;
    }
  },
);

function notifyAnnotationsUpdated(): void {
  chrome.runtime.sendMessage({
    type: "ANNOTATIONS_UPDATED",
    annotations,
    url: getPageUrl(),
  } satisfies MessageType).catch(() => {
    // Popup might be closed
  });
}

// =============================================================================
// URL Change Detection (for SPAs)
// =============================================================================

let lastUrl = window.location.href;

function checkUrlChange(): void {
  const currentHref = window.location.href;
  if (currentHref !== lastUrl) {
    lastUrl = currentHref;
    if (isActive) {
      closePopup();
      loadPageAnnotations();
    }
  }
}

// Poll for URL changes (handles pushState/replaceState in SPAs)
setInterval(checkUrlChange, 1000);

// Also listen for popstate (back/forward navigation)
window.addEventListener("popstate", () => {
  checkUrlChange();
});

// =============================================================================
// Initialization
// =============================================================================

// Initialize shadow DOM eagerly so it is ready when messages arrive
initShadowDOM();

// Load annotations and settings on init (even if not active, so GET_STATE can respond)
loadSettingsFromStorage();
loadAnnotations(getPageUrl()).then((stored) => {
  annotations = stored;
});

// Listen for storage changes to sync settings across tabs
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes["agentation-settings"]) {
    const newSettings = changes["agentation-settings"].newValue;
    if (newSettings) {
      settings = { ...DEFAULT_SETTINGS, ...newSettings };
      applySettings();
    }
  }
});
