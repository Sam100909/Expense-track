# Expense Track

A personal expense-tracking PWA. Track income and expenses, set budgets, and see where your money goes.

Live app: https://sam100909.github.io/Expense-track/

## Features

- Google sign-in with Firestore sync across devices
- Guest mode that works fully offline on one device
- Income and expense transactions with categories, notes, and search/filter
- Monthly and category budgets with spending analysis charts
- Currency converter with reference rates
- English / 中文 interface, light and dark theme, custom accent colours
- Installable PWA with offline app-shell caching

## Your data

- Signed in: transactions are stored in Firestore under your own user account.
- Guest mode: transactions are stored only in your browser's local storage on that device.
- Updating the app code does not delete user data. Data is only affected if the storage format itself changes, which is treated as a separate, carefully reviewed change.

## Run locally

This is a static site with no build step.

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Google sign-in and sync need the Firebase project configured in `firebase-config.js`, with Firestore rules from `firestore.rules`. Guest mode works without signing in.

## Project structure

- `index.html` — app screens and settings
- `style.css` — all styling
- `script.js` — app logic, auth, Firestore sync, budgets
- `firebase-config.js` — Firebase project configuration
- `firestore.rules` — per-user Firestore access rules
- `sw.js` — service worker / offline cache
- `manifest.json` — PWA manifest
- `scripts/` — isolated regression checks (no storage, accounts, or network)

## Checks

```bash
node --check script.js
node scripts/verify-modal-navigation.cjs
node scripts/verify-month-navigation.cjs
```

## Versioning

Every update bumps the build version. When releasing, update all of these together:

1. `APP_BUILD` and the displayed build version in `index.html`
2. The `?v=` query on `style.css` and `script.js` in `index.html`
3. `CACHE_NAME` and the `?v=` entries in `sw.js`
4. A new entry in `CHANGELOG.md`

Current version: 1.21.10. See [CHANGELOG.md](CHANGELOG.md).
