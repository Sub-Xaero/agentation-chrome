export type Annotation = {
  id: string;
  x: number; // % of viewport width
  y: number; // px from top of document (absolute) OR viewport (if isFixed)
  comment: string;
  element: string;
  elementPath: string;
  timestamp: number;
  selectedText?: string;
  boundingBox?: { x: number; y: number; width: number; height: number };
  nearbyText?: string;
  cssClasses?: string;
  nearbyElements?: string;
  computedStyles?: string;
  fullPath?: string;
  accessibility?: string;
  isMultiSelect?: boolean;
  isFixed?: boolean;
};

export type OutputDetailLevel = "compact" | "standard" | "detailed" | "forensic";

export type ToolbarSettings = {
  outputDetail: OutputDetailLevel;
  autoClearAfterCopy: boolean;
  annotationColor: string;
  blockInteractions: boolean;
};

export const DEFAULT_SETTINGS: ToolbarSettings = {
  outputDetail: "standard",
  autoClearAfterCopy: false,
  annotationColor: "#3c82f7",
  blockInteractions: false,
};

export const OUTPUT_DETAIL_OPTIONS: { value: OutputDetailLevel; label: string }[] = [
  { value: "compact", label: "Compact" },
  { value: "standard", label: "Standard" },
  { value: "detailed", label: "Detailed" },
  { value: "forensic", label: "Forensic" },
];

export const COLOR_OPTIONS = [
  { value: "#AF52DE", label: "Purple" },
  { value: "#3c82f7", label: "Blue" },
  { value: "#5AC8FA", label: "Cyan" },
  { value: "#34C759", label: "Green" },
  { value: "#FFD60A", label: "Yellow" },
  { value: "#FF9500", label: "Orange" },
  { value: "#FF3B30", label: "Red" },
];

// Message types for communication between content script, popup, and background
export type MessageType =
  | { type: "GET_ANNOTATIONS"; tabId?: number }
  | { type: "SET_ANNOTATIONS"; annotations: Annotation[]; url: string }
  | { type: "CLEAR_ANNOTATIONS"; url: string }
  | { type: "GET_SETTINGS" }
  | { type: "SET_SETTINGS"; settings: ToolbarSettings }
  | { type: "TOGGLE_ACTIVE"; active?: boolean }
  | { type: "COPY_OUTPUT"; detailLevel: OutputDetailLevel }
  | { type: "ANNOTATIONS_UPDATED"; annotations: Annotation[]; url: string }
  | { type: "ACTIVE_STATE_CHANGED"; active: boolean }
  | { type: "GET_STATE" }
  | { type: "STATE_RESPONSE"; active: boolean; annotations: Annotation[]; url: string };
