import type { Annotation, ToolbarSettings } from "./types";

const STORAGE_PREFIX = "agentation-annotations-";
const SETTINGS_KEY = "agentation-settings";

function getStorageKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${STORAGE_PREFIX}${parsed.hostname}${parsed.pathname}`;
  } catch {
    return `${STORAGE_PREFIX}${url}`;
  }
}

export async function loadAnnotations(url: string): Promise<Annotation[]> {
  const key = getStorageKey(url);
  const result = await chrome.storage.local.get(key);
  const data = result[key];
  if (!data) return [];
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  return (data as Annotation[]).filter(a => !a.timestamp || a.timestamp > cutoff);
}

export async function saveAnnotations(url: string, annotations: Annotation[]): Promise<void> {
  const key = getStorageKey(url);
  await chrome.storage.local.set({ [key]: annotations });
}

export async function clearAnnotations(url: string): Promise<void> {
  const key = getStorageKey(url);
  await chrome.storage.local.remove(key);
}

export async function loadSettings(): Promise<ToolbarSettings> {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  return result[SETTINGS_KEY] || { outputDetail: "standard", autoClearAfterCopy: false, annotationColor: "#3c82f7", blockInteractions: false };
}

export async function saveSettings(settings: ToolbarSettings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}
