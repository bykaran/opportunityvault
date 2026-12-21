# Chrome Web Store submission kit

**Name:** OpportunityVault Saver
**Summary (132 chars max):** Save PhD, postdoc, fellowship and job pages to your personal OpportunityVault library in one click.
**Category:** Productivity
**Single purpose:** Save the web page the user is viewing, after they click the extension, as an opportunity in their own OpportunityVault account.

**Description:**
Found a PhD, postdoc, fellowship or job posting? Click the icon, review the title, institution, deadline and location the extension detects, pick a collection and tags, and save. Your library syncs to the OpportunityVault web app, where you track deadlines, notes and application status. It warns you if you already saved the page.

**Permission justifications (paste into the dashboard):**
- `activeTab`: read the page the user is currently viewing, only after they click the extension icon.
- `scripting`: run a one-off function on that active tab to read its HTML so details can be detected.
- `storage`: remember the user's sign-in session and settings on their own device.
- Host permission `https://*.supabase.co/*`: send the saved opportunity to the user's OpportunityVault account.
- Remote code: none. All code is in the package.

**Data disclosure (Privacy practices tab):** collects *authentication information* and *website content* (the page the user chooses to save). Used only to provide the single purpose. Not sold, not used for advertising or creditworthiness, not transferred except to the OpportunityVault backend.
**Privacy policy URL:** `https://<your-app-url>/#/privacy`

**Assets needed:** icon 128x128 (included), at least one 1280x800 or 640x400 screenshot of the popup (take it yourself), optional 440x280 promo tile.

## Steps
1. Create a developer account at https://chrome.google.com/webstore/devconsole (one-time registration fee, currently US$5).
2. Run `npm run pack:extension` (see the script header for the environment variables). Upload `dist-extension/opportunityvault-extension.zip`.
3. Fill in the listing from this file and submit for review. Reviews usually take a few days. Choose "Unlisted" if you only want people with the link to find it, or "Public".
4. After approval, anyone can install it from the store. Updates: bump `version` in manifest.json, repack, upload.
