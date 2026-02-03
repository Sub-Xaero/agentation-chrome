// src/background/background.ts

import { DEFAULT_SETTINGS } from "../shared/types";
import type { ToolbarSettings } from "../shared/types";

// Handle installation
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "install") {
    // Set default settings
    const result = await chrome.storage.local.get("agentation-settings");
    if (!result["agentation-settings"]) {
      await chrome.storage.local.set({ "agentation-settings": DEFAULT_SETTINGS });
    }
    console.log("Agentation installed");
  }
});

// Handle keyboard shortcut command
chrome.commands?.onCommand?.addListener(async (command) => {
  if (command === "toggle-agentation") {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      try {
        await chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_ACTIVE" });
      } catch {
        // Content script not loaded yet
      }
    }
  }
});

// Handle messages from popup or content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "ANNOTATIONS_UPDATED") {
    // Update badge when annotations change
    const tabId = sender.tab?.id;
    if (tabId) {
      const count = message.annotations?.length || 0;
      chrome.action.setBadgeText({
        text: count > 0 ? String(count) : "",
        tabId,
      });
      // Load settings for badge color
      chrome.storage.local.get("agentation-settings").then((result) => {
        const settings =
          (result["agentation-settings"] as ToolbarSettings) || DEFAULT_SETTINGS;
        chrome.action.setBadgeBackgroundColor({
          color: settings.annotationColor,
          tabId,
        });
      });
    }
  }

  if (message.type === "GET_ANNOTATIONS") {
    // Forward to content script in active tab
    chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
      if (tab?.id) {
        try {
          const response = await chrome.tabs.sendMessage(tab.id, { type: "GET_STATE" });
          sendResponse(response);
        } catch {
          sendResponse({ active: false, annotations: [], url: "" });
        }
      } else {
        sendResponse({ active: false, annotations: [], url: "" });
      }
    });
    return true; // Keep channel open for async response
  }

  return false;
});

// Update badge when tab changes
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const response = await chrome.tabs.sendMessage(activeInfo.tabId, {
      type: "GET_STATE",
    });
    const count = response?.annotations?.length || 0;
    chrome.action.setBadgeText({
      text: count > 0 ? String(count) : "",
      tabId: activeInfo.tabId,
    });
  } catch {
    // Content script not loaded
    chrome.action.setBadgeText({ text: "", tabId: activeInfo.tabId });
  }
});

// Update badge when tab URL changes (e.g. navigation)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status === "complete") {
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: "GET_STATE" });
      const count = response?.annotations?.length || 0;
      chrome.action.setBadgeText({
        text: count > 0 ? String(count) : "",
        tabId,
      });
    } catch {
      chrome.action.setBadgeText({ text: "", tabId });
    }
  }
});
