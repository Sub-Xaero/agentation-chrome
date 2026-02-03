# Agentation Chrome Extension

Chrome extension (Manifest v3) that lets users annotate web page elements and export structured markdown for AI coding agents. Built with pure TypeScript and vanilla DOM — no UI frameworks.

## Commands

- `npm run build` — Full production build (cleans dist/, builds all three entry points, copies static assets)
- `npm run dev` — Vite watch mode for development
- `npm run clean` — Remove dist/

After building, load `dist/` as an unpacked extension in `chrome://extensions`.

## Architecture

Four parts communicate via `chrome.runtime.onMessage`:

| Part | Entry | Role |
|------|-------|------|
| Content script | `src/content/content.ts` | Injected into every page. Renders annotation UI inside a **shadow DOM** to isolate styles. |
| Popup | `src/popup/popup.ts` | Extension popup for managing annotations, toggling mode, copying output. |
| Background | `src/background/background.ts` | Service worker. Handles keyboard shortcut, badge updates, tab events. |
| Shared | `src/shared/` | Types (`types.ts`), storage wrapper (`storage.ts`), element identification (`element-identification.ts`), markdown export (`output.ts`). |

Message types are defined in `src/shared/types.ts` (e.g. `GET_ANNOTATIONS`, `TOGGLE_ACTIVE`, `COPY_OUTPUT`).

## Build System

Vite builds each entry point (`content`, `background`, `popup`) as a separate **IIFE** bundle (not ES modules) for Chrome compatibility. The `scripts/build.mjs` orchestrator runs three sequential Vite builds using the `ENTRY` env var, then copies static files (manifest, HTML, CSS, SVG) into `dist/`.

Import alias: `@shared` maps to `src/shared/`.

## Conventions

- **No frameworks** — all DOM manipulation is vanilla TypeScript
- **Shadow DOM** — content script UI must render inside the shadow root to avoid style conflicts with the host page
- **Strict TypeScript** — `tsconfig.json` has `strict: true`, target ES2020
- **Naming** — `camelCase` for functions/variables, `SCREAMING_SNAKE_CASE` for constants
- **Section dividers** — large files use `// ===...===` comment blocks to separate logical sections
- **Storage keys** — per-URL annotations use `agentation-annotations-{hostname}{pathname}`, global settings use `agentation-settings`
- **No tests** — there is no test framework set up currently

## Key Types

- `Annotation` — a single annotation pinned to a page element (position, comment, element metadata)
- `ToolbarSettings` — user preferences (output detail level, color, auto-clear, block interactions)
- `OutputDetailLevel` — `"compact" | "standard" | "detailed" | "forensic"`
- `MessageType` — discriminated union for all inter-part messages
