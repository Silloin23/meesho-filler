# Meesho Catalog Auto-Fill — Chrome Extension

> Save time filling repetitive Meesho Supplier Panel catalog forms.  
> Create named templates, autofill with one click, manage size-wise inventory — all stored locally, never sent anywhere.

---

## Features

| Feature | Details |
|---|---|
| **Named templates** | Save unlimited named templates (e.g., "Kids T-Shirt", "Girls Dress") |
| **Multi-catalog support** | Detects multiple catalogs/products (tabs or cards) for targeted or bulk autofill & batch capture |
| **Automatic draft recording** | Field values are quietly remembered as you type, as a draft |
| **Save Current Catalog** | Capture all supported fields from a live form into a template |
| **Autofill** | Fill the active form from a selected template with one click |
| **Size-wise inventory** | Per-size inventory and Kids Weight (kg) matched by label text |
| **Multi-product tabs** | Iterates through all product tabs on a Meesho catalog page |
| **Template management** | Edit, rename, duplicate, delete templates |
| **Export / Import** | Back up and restore templates as validated JSON |
| **React-compatible filling** | Dispatches native input/change events React can detect |
| **Custom dropdown support** | Opens custom Meesho dropdowns, finds matching option, clicks it |
| **Safe autofill** | Never clicks submit/publish — always review before submitting |
| **Fill report** | Shows filled, skipped, missing, ambiguous, and failed fields |
| **Local-only storage** | All data lives in `chrome.storage.local` — no server, no tracking |

---

## Supported Fields

| Field | Type |
|---|---|
| GST | Custom dropdown |
| Net Weight | Number input |
| HSN Code | Text input |
| Net Quantity (N) | Number input |
| Generic Name | Custom dropdown |
| Country of Origin | Custom dropdown / select |
| Manufacturer Address | Textarea |
| Manufacturer Pincode | Text input |
| Length | Custom dropdown |
| Pattern | Custom dropdown |
| Neck | Custom dropdown |
| Sleeve Length | Custom dropdown |
| **Per size:** Inventory | Number input (in size table) |
| **Per size:** Kids Weight (In Kgs) | Number input (in size table) |

---

## Installation

### 1. Get the extension files

Clone or download this repository so the `meesho-catalog-autofill/` folder is on your computer.

### 2. Open Chrome Extensions

1. Open Chrome and navigate to: **`chrome://extensions`**
2. Enable **Developer mode** (toggle in the top-right corner)

### 3. Load the extension

1. Click **"Load unpacked"**
2. Navigate to and select the **`meesho-catalog-autofill`** folder
3. The extension icon will appear in your toolbar

---

## Usage Guide

### Autofill a catalog

1. Open a catalog add/edit page on [Meesho Supplier Panel](https://supplier.meesho.com)
2. Click the extension icon in the Chrome toolbar
3. In the **Auto Fill** tab:
   - Select your saved template from the dropdown
   - Review the template preview
   - (Optional) Check "Overwrite existing field values" if the form already has some values
   - Click **"Auto Fill Catalog"**
4. Review the **Fill Report** — it shows which fields were filled, skipped, or missing
5. Manually check all values before clicking the Meesho publish/submit button

> **Important:** The extension will never click the Publish or Submit button. You must always review and submit manually.

### Multi-Catalog & Multi-Product Support

When a Meesho upload page contains multiple products or catalogs (either as navigation tabs like `Product 1`, `Product 2` or separate card containers on the page):
1. A **Catalog / Product** selector automatically appears at the top of the Auto Fill tab with a count badge (e.g. `2 detected`).
2. **Targeted or Bulk Autofill**:
   - Choose an individual catalog (e.g. `Product 1`) to autofill only that product.
   - Choose `All Products (Bulk Fill)` to autofill all detected catalogs/products simultaneously with your template.
   - The button text updates dynamically to **"Auto Fill Product 1"** or **"Auto Fill All (2) Products"**.
3. **Capture & Batch Save**:
   - Click **"Save Catalog / Product"** to capture field values.
   - In the Save Modal, preview individual product data with the source selector.
   - Check **"Save all detected products as templates"** to batch-save every detected catalog as a separate named template (e.g. `Summer Frock - Product 1`, `Summer Frock - Product 2`).

### Automatic draft recording

While you manually fill any supported field on a Meesho catalog page, the extension silently records the value as a draft. The status badge shows "Draft saved locally." This draft is separate from your saved templates — it is not a named template until you explicitly save it.

### Manage templates

Switch to the **Templates** tab to:
- **Search** templates by name
- **Edit** any field value including size rows
- **Rename** a template
- **Duplicate** a template (useful for similar products)
- **Delete** a template (asks for confirmation)

### Export & Import

Switch to the **Export / Import** tab:
- **Export** saves all your templates as a `.json` file
- **Import** loads templates from a `.json` file (merges by default; optionally overwrites all)

The extension validates imported JSON for size (max 500 KB) and structure before importing. Malformed files are rejected.

### Clear drafts

In the **Export / Import** tab, click **"Clear Draft"** to erase any temporary draft data without affecting your saved templates.

---

## Privacy & Security

- All catalog data is stored **locally** in your Chrome browser using `chrome.storage.local`.
- **Nothing is sent to any server**, API, or analytics service.
- The extension only runs on `https://supplier.meesho.com/*` pages.
- It only monitors the explicitly listed catalog fields — not passwords, session cookies, or unrelated page content.
- No remote code is ever loaded or executed.
- To permanently remove all data: go to `chrome://extensions`, click the extension's "Details", then click "Clear data". Or use the **Settings page** (right-click the extension icon → Options).

---

## Troubleshooting

| Problem | Solution |
|---|---|
| "Content script not ready" | Refresh the Meesho page and try again |
| Fields not detected | Ensure you are on a catalog add/edit page, not the catalog list |
| Custom dropdown not filling | The extension opens the dropdown and clicks — if Meesho updated their UI, open an issue |
| Size rows not matched | Make sure the size labels in your template exactly match those on the page (e.g., "2-3 Years") |
| Import rejected | Check that the file is a valid JSON export from this extension and under 500 KB |
| Autofill fills wrong product tab | Use the single-product view or check if all tabs are correctly detected |

---

## Running Tests

```bash
cd meesho-catalog-autofill
node tests/field-matcher.test.js
node tests/size-matcher.test.js
node tests/storage.test.js
node tests/validation.test.js
node tests/form-filler.test.js
node tests/integration.test.js
node tests/meesho-form-simulation.test.js
node tests/multi-catalog.test.js
```

All tests are pure Node.js — no browser or test framework needed.

### Manual Chrome Testing Checklist

- [ ] Extension icon appears after loading unpacked
- [ ] Status shows "Not a Meesho page" on non-Meesho tabs
- [ ] Status shows "Form Detected" on a catalog add page
- [ ] "Save Current Catalog" captures fields from the form
- [ ] Saved template appears in the template selector
- [ ] Template preview shows correct values
- [ ] Autofill fills text inputs, number inputs, textareas
- [ ] Autofill fills native `<select>` dropdowns correctly
- [ ] Autofill attempts custom dropdown click-and-select
- [ ] Size rows matched by label text, not row index
- [ ] Unmatched sizes shown in Fill Report
- [ ] "Overwrite" mode replaces existing values
- [ ] Without "Overwrite", non-empty fields are skipped
- [ ] Fill Report lists filled, skipped, missing, ambiguous, failed
- [ ] No submit/publish button is ever clicked
- [ ] Template rename works and shows immediately
- [ ] Template duplicate creates independent copy
- [ ] Template delete requires confirmation
- [ ] Export produces valid `.json` file
- [ ] Import loads templates from exported file
- [ ] Import rejects oversized files (>500 KB)
- [ ] Import rejects malformed JSON
- [ ] Draft status shows while typing on supported fields
- [ ] Clear Draft removes draft, templates unaffected
- [ ] Data persists after Chrome restart
- [ ] Extension does not inject code on non-Meesho pages

---

## Project Structure

```
meesho-catalog-autofill/
├── manifest.json              # Manifest V3 configuration
├── README.md
├── popup/
│   ├── popup.html             # Main popup UI
│   ├── popup.css              # Dark theme premium styles
│   └── popup.js               # Popup logic (tabs, autofill, template management)
├── options/
│   ├── options.html           # Extension settings page
│   ├── options.css
│   └── options.js
├── content/
│   ├── content.js             # Main content script (injected into Meesho pages)
│   ├── field-detector.js      # Form capture (reads current values)
│   ├── field-matcher.js       # Field detection & label matching
│   ├── form-filler.js         # React-compatible autofill engine
│   └── draft-recorder.js      # Automatic draft recording
├── background/
│   └── service-worker.js      # MV3 service worker (draft relay)
├── shared/
│   ├── constants.js           # Field registry & app constants
│   ├── schema.js              # Template schema & migration
│   ├── storage.js             # chrome.storage.local abstraction
│   ├── validation.js          # Import & name validation
│   └── size-matcher.js        # Size row label matching
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── tests/
    ├── fixtures/
    │   ├── catalog-form.html   # Mock catalog form for manual testing
    │   ├── size-table.html     # Mock size table
    │   └── ambiguous-form.html # Ambiguity detection fixture
    ├── field-matcher.test.js   # 22 tests — label normalization & lookup
    ├── size-matcher.test.js    # 12 tests — size row matching
    ├── storage.test.js         # 15 tests — schema migration & validation
    ├── validation.test.js      # 12 tests — import & URL validation
    └── form-filler.test.js     # 12 tests — size fill logic
```

---

## Disclaimer

This extension is an independent productivity tool. It is **not affiliated with, endorsed by, or connected to Meesho** in any way. Use it responsibly and in accordance with Meesho's terms of service.
# meesho-filler
