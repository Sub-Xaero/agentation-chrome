# Agentation Chrome Extension

Annotate web page elements and generate structured markdown feedback for AI coding agents. Based on [agentation.dev](https://agentation.dev/).

## Install

1. Clone the repo and install dependencies:
   ```bash
   git clone https://github.com/Sub-Xaero/agentation-chrome.git
   cd agentation-chrome
   npm install
   ```

2. Build the extension:
   ```bash
   npm run build
   ```

3. Load in Chrome:
   - Navigate to `chrome://extensions`
   - Enable **Developer mode** (top-right toggle)
   - Click **Load unpacked**
   - Select the `dist/` folder

## Usage

- Click the Agentation icon in the toolbar to open the popup
- Toggle annotation mode on with the switch
- Hover over elements to see highlights
- Click an element to annotate it — type your feedback and save
- Use **Copy Output** in the popup to copy structured markdown to your clipboard
- Keyboard shortcut: `Cmd+Shift+A` (Mac) / `Ctrl+Shift+A` (Windows/Linux)

## Output Detail Levels

- **Compact** — numbered list with element names and comments
- **Standard** — includes CSS selector paths
- **Detailed** — adds bounding boxes, classes, and nearby text context
- **Forensic** — full DOM paths, computed styles, accessibility info, environment data

## Development

```bash
npm run build    # Build to dist/
npm run clean    # Remove dist/
```

After rebuilding, go to `chrome://extensions` and click the reload button on the Agentation card.
