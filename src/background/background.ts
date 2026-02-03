// src/background/background.ts

import { DEFAULT_SETTINGS } from "../shared/types";
import type { ToolbarSettings } from "../shared/types";

// Track the last known content tab ID so we can relay messages even
// when the popup tab steals focus.
let lastContentTabId: number | null = null;

// Handle installation
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "install") {
    const result = await chrome.storage.local.get("agentation-settings");
    if (!result["agentation-settings"]) {
      await chrome.storage.local.set({ "agentation-settings": DEFAULT_SETTINGS });
    }
  }
});

// Handle keyboard shortcut command
chrome.commands?.onCommand?.addListener(async (command) => {
  if (command === "toggle-agentation") {
    const tab = await getContentTab();
    if (tab?.id) {
      try {
        await chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_ACTIVE" });
      } catch {
        // Content script not loaded yet
      }
    }
  }
});

// Find the best content tab to send messages to
async function getContentTab(): Promise<chrome.tabs.Tab | null> {
  // First, try the last known content tab (fastest path)
  if (lastContentTabId !== null) {
    try {
      const tab = await chrome.tabs.get(lastContentTabId);
      if (tab?.url && !tab.url.startsWith("chrome://") && !tab.url.startsWith("chrome-extension://")) {
        return tab;
      }
    } catch {
      lastContentTabId = null;
    }
  }

  // Query all tabs and find content pages (http/https)
  const allTabs = await chrome.tabs.query({});
  const contentTabs = allTabs.filter(
    (t) => t.url && (t.url.startsWith("http://") || t.url.startsWith("https://")),
  );

  if (contentTabs.length === 0) return null;

  // Prefer the active one, otherwise use the most recently accessed
  const active = contentTabs.find((t) => t.active);
  const best = active ?? contentTabs[contentTabs.length - 1];
  lastContentTabId = best.id ?? null;
  return best;
}

// Forward a message to the content tab and return the response
async function relayToContentScript(message: Record<string, unknown>): Promise<unknown> {
  const tab = await getContentTab();
  if (!tab?.id) {
    return { active: false, annotations: [], url: "" };
  }
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    return { active: false, annotations: [], url: "" };
  }
}

// Messages the popup can relay through the background
const POPUP_RELAY_TYPES = new Set([
  "TOGGLE_ACTIVE",
  "GET_STATE",
  "CLEAR_ANNOTATIONS",
  "COPY_OUTPUT",
  "SET_SETTINGS",
  "GET_SETTINGS",
  "SET_ANNOTATIONS",
]);

// Handle messages from popup or content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const fromExtensionPage = sender.url?.startsWith(`chrome-extension://${chrome.runtime.id}`);

  // Content script badge updates
  if (!fromExtensionPage && message.type === "ANNOTATIONS_UPDATED" && sender.tab?.id) {
    const tabId = sender.tab.id;
    lastContentTabId = tabId;
    const count = message.annotations?.length || 0;
    chrome.action.setBadgeText({ text: count > 0 ? String(count) : "", tabId });
    chrome.storage.local.get("agentation-settings").then((result) => {
      const settings =
        (result["agentation-settings"] as ToolbarSettings) || DEFAULT_SETTINGS;
      chrome.action.setBadgeBackgroundColor({ color: settings.annotationColor, tabId });
    });
    return false;
  }

  // Content script active state change — track the tab
  if (!fromExtensionPage && message.type === "ACTIVE_STATE_CHANGED" && sender.tab?.id) {
    lastContentTabId = sender.tab.id;
    return false;
  }

  // Popup relay — forward to content script
  if (fromExtensionPage && POPUP_RELAY_TYPES.has(message.type)) {
    relayToContentScript(message).then(sendResponse);
    return true; // Keep channel open for async sendResponse
  }

  return false;
});

// Track active content tab on tab switch
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab.url && !tab.url.startsWith("chrome")) {
      lastContentTabId = activeInfo.tabId;
    }
    const response = await chrome.tabs.sendMessage(activeInfo.tabId, { type: "GET_STATE" });
    const count = response?.annotations?.length || 0;
    chrome.action.setBadgeText({ text: count > 0 ? String(count) : "", tabId: activeInfo.tabId });
  } catch {
    chrome.action.setBadgeText({ text: "", tabId: activeInfo.tabId });
  }
});

// Update badge when tab URL changes (e.g. navigation)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete") {
    if (tab.url && !tab.url.startsWith("chrome")) {
      lastContentTabId = tabId;
    }
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: "GET_STATE" });
      const count = response?.annotations?.length || 0;
      chrome.action.setBadgeText({ text: count > 0 ? String(count) : "", tabId });
    } catch {
      chrome.action.setBadgeText({ text: "", tabId });
    }
  }
});
