---
name: IRIS Management System
description: A ledger-statement back office for a robotics club's money, stock and projects. Cool paper workspace, ruled white sheets, navy sidebar, one ink-blue accent.
colors:
  ink-blue: "#1d4ed8"
  ink-blue-wash: "#e6edfd"
  on-ink-blue: "#ffffff"
  navy-sidebar: "#0f2540"
  navy-rule: "#1d3858"
  navy-hover: "#183253"
  navy-text: "#b9c8dc"
  paper-grey: "#f2f4f8"
  sheet-white: "#ffffff"
  sheet-head: "#f7f8fb"
  hover-wash: "#eef1f6"
  rule: "#dde2ea"
  rule-strong: "#c3cbd7"
  ink: "#121c2b"
  ink-muted: "#566376"
  ok: "#0f7a4a"
  ok-wash: "#e3f4ea"
  warn: "#a15c00"
  warn-wash: "#fdf0d9"
  bad: "#b42318"
  bad-wash: "#fce8e6"
  idle-wash: "#eceff4"
typography:
  title:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  auth-title:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  figure:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.375
  panel-title:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'cv11', 'ss01', 'tnum'"
  label:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.5
  control:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: 1.5
rounded:
  chip: "4px"
  control: "5px"
  panel: "6px"
  dialog: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  page: "24px"
components:
  button:
    backgroundColor: "{colors.sheet-white}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  button-primary:
    backgroundColor: "{colors.ink-blue}"
    textColor: "{colors.on-ink-blue}"
  button-small:
    height: "24px"
    padding: "0 8px"
  input:
    backgroundColor: "{colors.sheet-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 10px"
    height: "32px"
  panel:
    backgroundColor: "{colors.sheet-white}"
    rounded: "{rounded.panel}"
  panel-head:
    backgroundColor: "{colors.sheet-head}"
    textColor: "{colors.ink}"
    typography: "{typography.panel-title}"
    padding: "8px 12px"
  table-head:
    backgroundColor: "{colors.sheet-head}"
    textColor: "{colors.ink-muted}"
    typography: "{typography.label}"
    padding: "8px 12px"
  chip-ok:
    backgroundColor: "{colors.ok-wash}"
    textColor: "{colors.ok}"
    typography: "{typography.label}"
    rounded: "{rounded.chip}"
    padding: "1px 6px"
  chip-warn:
    backgroundColor: "{colors.warn-wash}"
    textColor: "{colors.warn}"
  chip-bad:
    backgroundColor: "{colors.bad-wash}"
    textColor: "{colors.bad}"
  chip-info:
    backgroundColor: "{colors.ink-blue-wash}"
    textColor: "{colors.ink-blue}"
  chip-idle:
    backgroundColor: "{colors.idle-wash}"
    textColor: "{colors.ink-muted}"
  sidebar:
    backgroundColor: "{colors.navy-sidebar}"
    textColor: "{colors.navy-text}"
    width: "224px"
  sidebar-item-active:
    backgroundColor: "{colors.navy-hover}"
    textColor: "{colors.on-ink-blue}"
    height: "30px"
    rounded: "{rounded.control}"
  dialog:
    backgroundColor: "{colors.sheet-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
    width: "560px"
---

# Design System: IRIS Management System

## Overview

**Creative North Star: "The Ledger Statement"**

The product is a record, so the screen reads like a printed account statement: a cool paper-grey workspace, white sheets ruled with hairlines, figures in aligned columns, and a single ink-blue used for the one thing to act on. It is the register of an ERP or finance office, modern in its type and spacing but serious in tone. Density is high and deliberate: 13px body text, 32px controls, 30px nav rows, so a treasurer can check many rows in one sitting on a desktop while a member can still read their own balance on a phone.

Structure comes from rules and tint, not from decoration. Sheets are separated by 1px lines, headers sit on a faintly grey band, status is carried by tinted chips, and the navy sidebar is the only large dark mass in light mode. Light and dark themes are both first-class; dark swaps the same roles rather than inventing new ones.

**Key Characteristics:**
- Cool paper-grey page, white ruled sheets, navy grouped sidebar.
- One accent, ink-blue, for primary action, focus, selection and the current tab.
- Status always legible as a tinted chip (green, amber, red, blue, grey), never colour alone on bare text for state.
- Tabular figures everywhere; money and counts are right-aligned.
- Read-only is a normal state: a quiet "Read-only access" chip, not a broken screen.

## Colors

A restrained cool palette: navy and blue-grey neutrals, one blue accent, four status hues used only in tinted pairs.

### Primary
- **Ink Blue** (`ink-blue`): primary button fill, focus ring and selection, active tab underline, links, and the "info/approved/ordered" chip text. Its washed pair, **Ink Blue Wash** (`ink-blue-wash`), backs info chips.

### Neutral
- **Paper Grey** (`paper-grey`): the page background behind every sheet.
- **Sheet White** (`sheet-white`): panels, inputs, buttons, dialogs, top bar.
- **Sheet Head** (`sheet-head`): panel headers, table header rows, pager bars.
- **Hover Wash** (`hover-wash`): row and secondary-button hover.
- **Rule / Strong Rule** (`rule`, `rule-strong`): hairlines between rows and panels; the stronger line under table headers and around controls.
- **Ink / Ink Muted** (`ink`, `ink-muted`): primary text; labels, sub-lines, table headings, empty states.
- **Navy Sidebar** (`navy-sidebar`) with `navy-rule`, `navy-hover`, `navy-text`: the navigation rail and the signed-out brand panel. The logo tile on it is white with navy lettering.

### Status (always text on its own wash)
- **ok** (verified, paid, delivered, active, completed) on `ok-wash`.
- **warn** (pending, partial, awaiting approval, low, on hold) on `warn-wash`; also the demo-data banner and under-allocated split totals.
- **bad** (rejected, cancelled, missing, reversed, unpaid) on `bad-wash`; also the destructive button text.
- **info** is ink-blue (approved, ordered, shipped, submitted, under review, ready).
- **idle** (requested, inactive, archived, planning, and any unknown value) is muted text on `idle-wash`.

### Named Rules
**The One Ink Rule.** Ink-blue is the only accent. Everything else that carries meaning is a status pair, and a status colour never decorates.
**The Wash Pair Rule.** Every status colour is used as text on its own wash, never as a solid fill.
**The Two-Theme Rule.** Every colour is a CSS variable with a dark counterpart (`.dark` on the root). New surfaces use the variables; hard-coded hex is only for the white logo tile's navy lettering.

## Typography

**Font:** Inter Variable (self-hosted via fontsource), falling back to the system UI sans. One family throughout; no display face.

**Character:** Neutral and exact. Weight and size, not a second typeface, create hierarchy, and the stylistic set `cv11`/`ss01` plus tabular numerals keep digits flat and aligned.

### Hierarchy
- **Page title** (600, 19px, tight, -0.025em): one `h1` per page in the page header; 22px on signed-out pages.
- **Figure** (600, 18px): the headline value in a stats cell.
- **Panel title** (600, 13px): sheet headers.
- **Body** (400, 13px, 1.5): all data, tables and forms.
- **Label** (500, 12px): field labels, table headings, chips, stats captions; muted ink colour. Notes drop to 11 to 11.5px.
- **Control** (500, 12.5px): button text; small buttons 11.5px.

### Named Rules
**The Tabular Rule.** Tabular numerals are set on `body`, so every figure aligns; money and count columns are right-aligned with `.num`.
**The Sentence-Case Rule.** Headings, labels, group names and headers are sentence case at their normal size. No letterspaced uppercase labels.

## Layout

A two-part shell: a 224px sticky navy sidebar (collapsible to 56px, remembered per browser; becomes a slide-in drawer under 768px) and a main column with a 56px sticky white top bar holding a breadcrumb on the left and read-only chip, theme toggle, user and roles, sign out on the right. Content sits in a 1440px max-width column with 12px padding on phones and 24px from 768px up.

The sidebar is grouped by function: Overview; Procurement; Finance; Inventory and projects; Organisation; Administration. Group names are small muted text, items are 30px rows with a 15px line icon. Pages follow one order: page header (title, sub-line, actions, ruled underneath), optional tabs, a stats strip, then stacked panels with 16px between them.

Spacing is a tight 4/8/12/16 rhythm inside sheets (12px horizontal cell padding, 8px vertical) and 24px page margin. Tables scroll inside their panel (70dvh max) with a sticky header. Stats are a hairline-gridded strip, 2 columns on phones, 3 at md, 5 at xl. Signed-out pages use a two-column frame (2fr navy brand panel, 3fr form with a 22rem column); the brand panel hides on phones and a compact mark takes its place.

## Elevation & Depth

Flat and tonal. Depth is conveyed by paper-grey behind white sheets, 1px rules, and grey header bands, not by shadow. The only shadow is on the modal dialog (`0 12px 32px -8px rgb(10 20 35 / .35)`) over a 55% navy-black backdrop. Interaction is shown by tint (hover wash) and a 2px ink-blue focus outline with 2px offset, plus a 2px ring at 45% on focused inputs.

### Named Rules
**The Flat Sheet Rule.** Panels, stats and tables have no shadow at rest or on hover; only dialogs float.

## Shapes

Small, square-leaning radii that suit a ledger: 4px chips, 5px buttons, inputs and nav rows, 6px panels and stats strip, 8px dialogs. Everything is bounded by a 1px rule; strong rule on interactive controls, light rule on containers. Stats cells are divided by 1px gaps showing the rule colour rather than individual cards. No pills, no circles except the checkbox-like native controls, which take the accent colour.

## Components

### Buttons
- **Shape:** 5px radius, 32px high (24px small), 12px side padding, 12.5px medium text, 1px strong-rule border.
- **Default:** white sheet fill, ink text; hover Hover Wash. Disabled drops to 50% opacity.
- **Primary:** ink-blue fill and border, white text; hover brightens. One per view region.
- **Danger:** same as default with `bad` text, no red fill.
- Icon-only buttons (theme, menu, close) are the default button with an aria-label.

### Chips
- **Style:** 4px radius, 12px medium text, 1px vertical and 6px horizontal padding, tinted wash with matching text. A status string maps to a tone; unknown values fall back to idle grey. Label text is the humanised value.

### Panels / Sheets
- **Style:** white, 6px radius, 1px rule, no shadow. Optional header band in Sheet Head with a 13px semibold title on the left and small actions on the right.
- **Pager:** a Sheet Head footer band, record count on the left, Previous / Page n of N / Next on the right; 25 rows per page.

### Inputs / Fields
- **Style:** 32px high, 5px radius, white, 1px strong rule, 13px text. Labels sit above in 12px medium muted text, stacked with a 4px gap.
- **Focus:** border turns ink-blue with a 2px ink-blue ring at 45%.
- **Money inputs** are right-aligned with a rupee placeholder.

### Tables
- **Style:** full-width collapsed table, sticky header on Sheet Head with a strong bottom rule, 12px muted medium header text, 1px light row rules, hover wash on rows, last row unruled. Numeric columns are right-aligned and never wrap. Empty state is centred muted text.

### Navigation
- **Sidebar:** navy, grouped, 30px rows with icons; hover lifts to navy-hover with white text; the current page has navy-hover fill, white medium text and `aria-current`. Collapsed state shows icons only with title tooltips.
- **Top bar:** breadcrumb (org, section link, then "New", "Edit" or "Details"), muted with the current segment in ink.
- **Tabs:** underline tabs on a hairline, active has a 2px ink-blue underline and ink text, inactive muted.

### Dialogs
Native `<dialog>` with an 8px radius, 1px strong rule, 560px wide (900px for `wide`, both capped to viewport minus 24px), a ruled header with title and a small close button, content padded 16px.

### Stats and Details
- **Stats strip:** hairline-divided cells with a 12px muted caption, 18px semibold figure, optional 11px note; a warning figure takes `warn` text.
- **Details:** a definition grid, 12px muted term over the value, empty values show an em dash.

### Notice and demo banner
Inline status message in a 6px bordered box on an ok or warn wash; the demo-data banner is a full-width warn band under the top bar.

### Split Purchase (signature)
A wide dialog for recording who bears a group-bought item: buyer, date and method on one row, an "equal split" action, a ruled checklist of people each with a right-aligned share input, and a live line "Allocated X of Y" coloured ok when it matches, warn when short (stating the unassigned amount is not repaid to anyone), bad when over. This running reconciliation line is the model for any form that must sum to a total.

## Do's and Don'ts

### Do:
- **Do** use the variable colours (`--accent`, `--line`, `--panel`, status pairs) so both themes work.
- **Do** build pages from PageHeader, Panel, Stats, Table, Pager, Tabs and Details before inventing structure.
- **Do** right-align money and counts and show every figure with tabular numerals and Indian digit grouping.
- **Do** show status as a chip with the wash pair; show what remains owed next to what was paid.
- **Do** hide or disable actions a role cannot take and show the Read-only chip instead of an error.
- **Do** keep controls at 32px (24px small) and keep the 4/8/12/16 rhythm.
- **Do** keep a visible 2px focus outline and give icon-only buttons an aria-label.

### Don't:
- **Don't** add a second accent colour or use a status colour as decoration.
- **Don't** use solid saturated status fills, gradients, glass or decorative shadows on sheets.
- **Don't** put cards inside cards; panels stack, they do not nest.
- **Don't** use a second typeface or letterspaced uppercase section labels.
- **Don't** hard-code hex values in components when a variable exists.
- **Don't** record a state with colour alone; pair it with a word.
