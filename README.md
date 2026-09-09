# Freeboard

A minimal classroom whiteboard that runs entirely in the browser — no accounts,
no server, no saved data. Students open the page and draw.

## Tools

| Tool | Key | Notes |
| --- | --- | --- |
| Pen | `P` | Freehand |
| Line | `L` | Hold `Shift` to snap to 45° |
| Rectangle | `R` | Hold `Shift` for a square |
| Square | `S` | Always square |
| Circle | `C` | Click the **centre**, drag outwards |
| Text | `T` | Click, type, then `Esc` (or click away) to place it. Comfortaa only |
| Fill | `F` | Click inside a rectangle, circle, or closed pen loop to fill it with the current colour |
| Eraser | `E` | Click or drag over a shape to remove the whole shape |

Other shortcuts: `Ctrl/⌘+Z` undo, `Ctrl/⌘+Shift+Z` redo, `O` toggle the origin,
`N` toggle the notepad, `[` / `]` previous / next page, `Ctrl/⌘+S` download the
PNG.

## Notepad

A collapsible plain-text notepad (the note button in the toolbar, or `N`) for
typing lesson notes alongside the drawing — one note shared across every page.
On export the note text is rendered and appended as a final section beneath the
pages. An empty notepad adds nothing to the export. Like the board, the note is
not saved: reloading clears it.

## Pages

The strip at the top holds up to 12 pages, each a separate board with its own
drawing and its own undo/redo history. `+` adds a page, the numbered tabs (or
`[` / `]`) switch between them, and `−` deletes the current one. Tools, colour,
thickness, and the origin toggle are shared across every page.

## Colours and thickness

Five preset colours (black, red, blue, green, yellow) plus a collapsible custom
picker with R/G/B sliders, numeric fields, and a hex box. Four stroke
thicknesses; the same setting also scales text (16 / 24 / 36 / 56 px).

## The origin

A faint crosshair marks the centre of the board. It is visible when the page
loads, hides itself as soon as a student draws, and can be toggled back on with
the crosshair button or `O`. **It is never included in the exported PNG.**

## Download

The download button exports every page at 2× resolution on a solid white
background, centred on the origin, and stitches them top-to-bottom into a single
PNG with a hairline between pages. Each page keeps the window's dimensions, so a
student with the same number of pages produces an identically sized image. If
the notepad holds text, it is appended as a final section below the pages.

Nothing is stored: reloading the page clears the board.

## Hosting on GitHub Pages

1. Create an empty repository on GitHub.
2. Push this folder to it:
   ```
   git remote add origin git@github.com:<user>/<repo>.git
   git push -u origin main
   ```
3. In the repository, go to **Settings → Pages**, set **Source** to
   *Deploy from a branch*, branch `main`, folder `/ (root)`, and save.

The board will be live at `https://<user>.github.io/<repo>/` within a minute or
two. Comfortaa loads from Google Fonts; if a school network blocks that, the
page falls back to the system rounded sans-serif.

## Files

- `index.html` — markup and toolbar
- `styles.css` — theme
- `app.js` — canvas, tools, history, export
