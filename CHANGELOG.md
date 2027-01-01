# Changelog

Every update bumps the build version (see README → Versioning).

## 1.24.1 — 2027-01-01

- Left/right arrows removed from the date picker and both year pickers (Bryan: swipe replaces them); month/year label sits centred. Keyboard arrow keys still step the date picker on desktop.

## 1.24.0 — 2027-01-01

- Date picker swipes left/right to change month (Bryan's request), grid following the finger and the new month sliding in; arrows get the same slide. Same-kind sweep: the two year pickers (dashboard month, transactions month filter) swipe to change year the same way. Edge swipes still belong to system Back, and the click after a swipe cannot pick a day by accident.

## 1.23.3 — 2027-01-01

- No visible scrollbars anywhere in the app (Bryan's standing rule); every list and page still scrolls normally.

## 1.23.2 — 2027-01-01

- The visible scrollbar on the right edge of the keyboard-fit form is hidden (Bryan's screenshot); scrolling still works. Same for the budget card.

## 1.23.1 — 2027-01-01

- Keyboard no longer pushes the page up (Bryan's screenshot: writing a note shoved the whole form up and covered the Add button). The viewport now uses interactive-widget=resizes-visual so the layout stays fixed; the transaction card fits the visible area above the keyboard, fields scroll inside it, the submit button sticks to the card bottom, and the bottom nav hides while typing. Same fit applied to the budget form.

## 1.23.0 — 2027-01-01

- Food gains a fourth subcategory, Takeaway （打包， Bryan's request), with a shopping-bag icon in sky blue. The subcategory picker switches to a 2x2 grid so cards stay wide instead of squeezing four into one narrow row; the main category and filter grids keep three columns. Subcategory stays optional and existing Food data, totals and budgets are untouched.

## 1.22.2 — 2026-12-31

- Back always returns to the previous screen (Bryan's rule): the add menu and scan chooser are real history steps, so Back from Add Expense/Income/Budget returns to the chooser menu, Back from a scanned form returns to the scan choices, and Back again reaches the page. A completed save/delete still goes straight to the page. Regression case added to verify-modal-navigation.

## 1.22.1 — 2026-12-31

- Switch account and Log out are now exactly the same size (Bryan's screenshot): the legacy logout margin-top/width leaked into the new row and stretched its neighbour. Both buttons share margin 0, auto width and a 46px min-height.

## 1.22.0 — 2026-12-31

- Settings account card gains a Switch account button beside Log out (Bryan's request), arranged as two equal pills under the user row on the gradient card. Web opens the Google account picker and replaces the signed-in user in place (cancelling keeps the current account); native signs the plugin out first so its picker shows. In guest mode the same button reads Sign in with Google. Chinese strings added.

## 1.21.10 — 2026-12-31

- In-development scan row made presentable (Bryan's screenshot: badge pushed the chevron onto its own line): four-column grid when the badge shows, chevron removed while disabled, badge is a tinted pill, label muted instead of the whole row washed out.

## 1.21.9 — 2026-12-31

- Guest mode no longer inherits scan access from a key saved on the same device (Bryan caught it testing as guest): scan requires a signed-in account plus the key, and availability re-syncs on navigation and whenever the + menu opens, so auth resolving late cannot leave the badge wrong.

## 1.21.8 — 2026-12-31

- AI scan is owner-only for now (Bryan): users without a saved key see Scan Receipt greyed with an "In development" badge and a toast if tapped, and the Settings AI Scan entry is hidden from them, so nobody opens a feature they cannot use. A saved key unlocks it; ?scan=dev unlocks key entry on a new device.

## 1.21.7 — 2026-12-31

- Reverted 1.21.6's negative-amount rule at Bryan's correction: on his TNB bill the negative total is the deduction amount to record, not a reason to blank it. Watermark ignoring stays.

## 1.21.6 — 2026-12-31

- Scan prompt: ignore photo watermarks when naming the merchant, and a negative amount due (credit balance on a utility bill, nothing to pay) returns amount null with merchant/date/category still filled, instead of recording it as an expense.

## 1.21.5 — 2026-12-31

- Scan speed fixed (Bryan: scanning took so long typing was faster, then nothing happened). Cause: the flagship flash model thinking over a large photo on a roaming connection, and the 45s timeout aborting silently. Now the fast flash-lite model goes first, the photo is smaller (1280px), timeout is 25s and says so in a toast; only a user cancel stays silent.

## 1.21.4 — 2026-12-31

- Scan hardening after Bryan's second failure (model answered but no total was extracted): newest model gemini-3.8-flash first, prompt states the receipt may be in any language and rotated, photo kept larger/sharper (1600px, EXIF orientation honoured so sideways receipts read upright), amount accepted as a string, JSON recovered from surrounding text, and a partial read (merchant without total) still opens the form prefilled instead of failing. Remaining failures show the AI's actual reply in the toast for diagnosis.

## 1.21.3 — 2026-12-31

- Scan model fixed from Bryan's error screenshot: gemini-2.0-flash (and 2.5 for his new key) are retired. Now uses the gemini-flash-latest rolling alias first, with gemini-3.8-flash and gemini-3.5-flash-lite as fallbacks, so the next retirement does not break scanning.

## 1.21.2 — 2026-12-31

- Scan Receipt now opens with two clear choices (Bryan): Take Photo (opens the camera directly) or Choose from Gallery. First-time key entry lands on the same choice after saving.

## 1.21.1 — 2026-12-31

- Scan failure toast now appends Google's own error reason (truncated) or the HTTP status, so Bryan's first real-receipt test failure can be diagnosed from his screenshot instead of guessed at.

## 1.21.0 — 2026-12-31

- AI receipt scan trial (Bryan asked to try it): new Scan Receipt item in the + menu. It uses Google Gemini with the user's own free API key — the key is pasted once (in the scan dialog or Settings → AI Scan), stored only in that device's localStorage, and the photo goes straight from the phone to Google; no key is embedded in the public app. The photo is resized on-device, Gemini returns total/currency/date/merchant/category as JSON, and the expense form opens prefilled (foreign currency rides the existing converter chip) for the user to check and save — nothing is recorded automatically. Errors are plain: unreadable photo vs rejected key. Chinese strings added; scan dialog closes via X, backdrop, Escape and Back, and cancelling aborts the request.

## 1.20.2 — 2026-12-31

- Analysis day dialog rows now wear the category dialog's coloured-card design (Bryan: it looks better): each record is a category-tinted card whose stronger tint fills up to its share of that day's expenses (income shares counted against the day's income), with the share in a pill on the right — keyboard RM 53 reads 42.4% with the pink fill to match. Note + category two-line copy kept. Same-kind sweep: the category dialog's per-category transaction list now fills by share of the category total too (its pill stays the date). Recent stays plain chronological rows. Dark theme and narrow screens covered with the same values as the category dialog.

## 1.20.1 — 2026-12-31

- Analysis day dialog now lists that day's records largest amount first (expenses and income alike), so the biggest item is seen at a glance instead of in entry order (Bryan's screenshot: RM 53 keyboard sat at the bottom under RM 10 rows). Equal amounts stay newest first. Same-kind sweep: the category dialog's per-category transaction list also sorts largest first. Recent and Transactions stay chronological — their job is recency/history, not analysis.

## 1.20.0 — 2026-12-31

- Mascot code audited and cleaned end to end (Bryan, third seam report): paw layer removed entirely — the cat is one single artwork again, so no seam can crack. Paw wave is a tiny rotation around the shoulder pivot; the raised paw travels most, body barely moves. Deleted dead code: SVG expression system, spin/blink/arm/head animations, boy/girl and paw-layer remnants across HTML/CSS/JS (grep-verified zero references).

## 1.19.3 — 2026-12-31

- Mascot base rebuilt as a complete body underneath the paw layer (cream body, transparent outside), so the up-down paw wave reveals finished body instead of a cut edge; verified at wave extremes before pushing (Bryan: seam still visible, fix properly).

## 1.19.2 — 2026-12-31

- Paw waves up-down like a real maneki-neko, not left-right (Bryan's video). Paw layer recut with feathered edges and body-cream fill under it so the seam no longer cracks open while waving.

## 1.19.1 — 2026-12-31

- Lucky cat now waves only its raised paw like a real maneki-neko (paw cut as its own layer rotating at the shoulder, body still; Bryan rejected whole-body rocking). Tap spin removed as odd-looking; taps cycle fast paw wave + bell ding, jump + heart, coin shower + bell, sleepy. Bell sound via Web Audio on wave/coins/income.

## 1.19.0 — 2026-12-31

- Mascot redone as a QQ hand-drawn lucky cat (maneki-neko, mascot-cat.png, exact artwork Bryan approved), fully replacing the boy/girl characters; long-press gender switch removed. Actions: idle paw-wave rock, tap jump/spin/big wave/sleepy with cat lines, income jump + stars/coin, expense nod + coin. Collar colour follows the theme (red collar pixels recoloured on canvas, cat untouched). Fixed wave/nod animations which targeted old SVG parts and never moved on the image mascot.

## 1.18.3 — 2026-12-31

- Page-swipe neighbour now carries the same theme wash as the body (light and dark); its flat background made the incoming page top flash plain before the wash appeared on settle (Bryan's video).

## 1.18.2 — 2026-12-31

- Active bottom-nav icon stays its original black; theme colour is only the pale pill behind it (Bryan).

## 1.18.1 — 2026-12-31

- Bottom-nav active pill lightened to a pale theme tint with theme-coloured icon; the full-gradient pill swallowed the icon (Bryan's screenshot).

## 1.18.0 — 2026-12-31

- Light mode now carries a pale wash of the theme across the whole page (background glows, tinted cards/borders), matching what dark mode already had; bottom-nav active item is a theme-gradient pill. Bryan: theme colour only showed in spots and pages looked blank white. Category identity colours unchanged.

## 1.17.4 — 2026-12-31

- Theme preview sample buttons removed entirely (Bryan: they only confuse users). Preview is now the balance card plus trend bars; the only buttons in the modal are Reset and Save Theme.

## 1.17.3 — 2026-12-31

- Theme preview sample button renamed Save → + Add: it is only a colour preview, but sitting above the real Save Theme it read as a second save button (Bryan's screenshot question).

## 1.17.2 — 2026-12-31

- Theme modal Save/Reset is now a sticky footer, always visible while scrolling to the custom colour wheel; new users no longer have to discover the Save button below the fold (Bryan's report, sticky-footer option chosen). Theme preview compacted so the wheel peeks into the first screen.

## 1.17.1 — 2026-12-31

- Page swipe is circular: Settings swipes on to Home and Home swipes back to Settings (Bryan's request), so switching between the ends takes one swipe.

## 1.17.0 — 2026-12-31

- Girl mascot installed (mascot-girl.png, exact artwork). Long-press the mascot to switch boy/girl (Bryan's shortcut idea); choice is remembered. Outfit colours now follow the theme: only the teal outfit pixels are recoloured on a canvas toward the theme primary, face/hair/shoes untouched, so the character stays identical in every theme including custom colours.

## 1.16.4 — 2026-12-31

- Analysis page fixed to one screen (Bryan's request): its height was calc(100dvh - 118px), taller than the viewport, so the page scrolled. Now calc(100dvh - 142px), the same as Transactions; the trend card absorbs the difference.

## 1.16.3 — 2026-12-31

- Mascot is now the exact generated artwork (mascot-boy.png, background removed) instead of an SVG imitation — Bryan wants it identical to the picture. Reactions, speech bubble and idle bob kept; expression swapping dropped since it is a single image.

## 1.16.2 — 2026-12-31

- Mascot redrawn in the app's own modern language at Bryan's direction (the brown line-art version clashed with the gradient UI): clean geometric shapes, dark navy hair, hoodie in the theme gradient so he recolours with the chosen theme. Same expressions and reactions.

## 1.16.1 — 2026-12-31

- Mascot speech bubble moved below the mascot; above him it was clipped by the balance card's overflow (Bryan's screenshot).

## 1.16.0 — 2026-12-31

- Mascot trial (Bryan: keep if it works, delete if not): simple line-art chibi boy as layered SVG in a white circle on the balance card, idle bob + blink. Tap him for reactions — jump with a heart, spin, wave, and a sleepy "stop poking" every seventh tap — each with a speech bubble. Four expressions only (normal, happy, wow, sleepy). Adding income makes him jump with stars; adding an expense makes him nod as a coin drops. Girl version, outfits and more placements planned if Bryan approves.

## 1.15.0 — 2026-12-30

- Five small-button features Bryan asked for all at once, subtle placements: (1) Recurring — a Monthly toggle beside the amount when adding; the entry repeats automatically each month (deterministic IDs, never duplicates, past entries untouched), managed from a small Recurring button on Transactions; rules sync in Firestore, guest rules stay local. (2) Duplicate — copy icon in the transaction view opens the form prefilled with today's date. (3) Foreign currency — small currency chip beside the amount; enter in SGD/USD/etc., live converted preview, saved in the main currency with the original amount kept in the note; rate failure blocks the save instead of guessing. (4) Budget alert — a small pill under the dashboard month when a category reaches 80% of its budget (red when over), tapping opens the category dialog. (5) Analysis insight — one line naming the category with the biggest change vs last month when it moves 30% or more.

## 1.14.3 — 2026-12-30

- Removed the dark balance card's coloured glow shadow from Bryan's screenshot: it cast a teal band into the gap above the breakdown card, the same seam removed in 1.8.3. Balance card uses the soft neutral card shadow in dark too, so the two cards stay visually independent.

## 1.14.2 — 2026-12-30

- Dark theme now coordinates with the chosen theme instead of going all black (Bryan's report). Root cause: a legacy `body.dark` rule replaced `--primary`/`--secondary` with light grey, killing every accent surface in dark mode. Removed; dark surfaces are now tinted by the theme — ambient primary/secondary glows in the background, cards carry a whisper of primary with accent-tinted borders, the balance card keeps its full gradient with a coloured glow shadow, the active Light/Dark segment and bottom nav pick up the accent, and Analysis heat/trend colours follow the theme in dark too.

## 1.14.1 — 2026-12-30

- Theme presets redone as true gradients at Bryan's request, researched from widely loved published gradient pairs (uiGradients Purple Love, Sexy Blue, Roseanna; Pacific; Crimson Tide; Deep Space; Amber Glow; 50 Shades of Grey) and adapted with a deepened primary end so white text stays readable: Violet, Love, Ocean, Pacific, Crimson, Roseanna, Ember, Midnight, Amber, Graphite. Swatches now blend smoothly instead of a hard split, primary buttons carry the theme gradient, and the picker preview matches the real balance card's deepened gradient.

## 1.14.0 — 2026-12-30

- Appearance is now a Theme picker (Bryan asked for curated themes with the best colour judgement, coordinated with the doughnut chart and Analysis). Ten preset pairs (Violet, Scarlet, Sapphire, Ocean, Emerald, Sunset, Rose, Amber, Plum, Graphite) as gradient swatches with a live preview (mini balance card, button, chip, trend bars) that updates as you tap. Custom colour is one wheel plus tone; the partner colour is derived automatically so the pair always harmonises. A saved custom pair is preserved exactly: it shows as a "Your colour" row, opening/closing changes nothing, and storage keys are unchanged. Coordination: balance-card/+ gradients, primary buttons, Analysis calendar heat, trend bars (selected bar now carries the theme gradient) and converter tints all derive from the theme pair; category identity colours (doughnut ring, category icons) stay fixed so recognition survives a theme change, and preset pairs are chosen to sit well with that palette.

## 1.13.4 — 2026-12-30

- Preferences shows only three rows — Currency, Language, Theme — at Bryan's request from his screenshot. The native MYR/English dropdowns and the picker boxes under each row are gone; Currency and Language are tappable rows with the current value and a chevron on the right, opening the centred picker. Their hidden native selects are deleted (options and apply logic live in JS), and the remaining hidden form selects (transaction category, budget category) got inline `display:none` so they can never surface.

## 1.13.3 — 2026-12-30

- Pressing Enter in the converter amount now dismisses the keyboard to reveal the live result (Bryan pressed Enter and nothing happened; the input is not in a form, so Enter had no action). Same for transaction search. Converter boxes use short currency names (Ringgit, Aussie Dollar) so nothing ellipsises in the narrow side-by-side cards; the picker keeps full names.

## 1.13.2 — 2026-12-30

- Deleted the hidden native "All types" / "All categories" selects (and the hidden month input) that surfaced on Bryan's Transactions page — he never asked for those controls; the Filters dialog is the only filter UI. Transaction filter state now lives in a JS object instead of hidden DOM selects, and the remaining hidden picker selects are hardened with `display:none !important` so they can never surface.
- Converter currency boxes restyled at Bryan's request: tinted framed cards with an accent-tinted border and soft shadow, flag in a rounded tile, dotted FROM/TO labels, chevron in a small circle.
- Fixed the converter side-by-side layout from Bryan's screenshot: the old mobile media query still forced the swap button into grid row 2, leaving the third column empty so both currency cards shrank to the left and the swap button dropped below them. From, swap, and To now have explicit grid columns in one row, and long currency names ellipsis instead of clipping at the card edge.

## 1.13.1 — 2026-12-30

- Converter dialog compacted at Bryan's suggestion from his screenshot: From and To now sit side by side in one row with the swap button overlapping the seam (left-right arrows), instead of two stacked cards, so the converted amount sits higher and the dialog is much shorter. The status line is plain text beside the updated date instead of a full-width pill bar, and the swap icon is explicitly centred and white (it was invisible in his screenshot).

## 1.13.0 — 2026-12-30

- Currency Converter moved from Settings > Tools to the dashboard balance card (Bryan's choice): the redundant "Available balance" footer text is now a Converter pill button opening a centred dialog in the same style as the other pickers, prefilled with the visible balance, From defaulting to the user's own currency. The old converter page, its sidebar entry and the whole Settings Tools section are removed; Settings is now account, Nickname, Preferences and Appearance. Currencies are the same eight mainstream ones as Preferences (MYR, USD, SGD, CNY, EUR, GBP, JPY, AUD) — no fetched currency list, no search; choosing the other side's currency swaps instead of duplicating. Rates still come from Frankfurter with cache, fetched only when the dialog opens. Dialog closes via X, backdrop, Escape and Back, with the currency picker layering above it.

## 1.12.5 — 2026-12-30

- Analysis month swipe still triggered the page swipe on Bryan's phone in 1.12.4. Frame-by-frame, the calendar moved first and the whole page joined in afterwards, so zone exclusion was not the (only) problem: starting the month drag re-rendered the real calendar card, destroying the date cell under the finger mid-gesture, after which the rest of the gesture could be handed to whatever was under the finger by then — outside the card, where the page swipe claims it. Fixed two ways: the month drag now slides two clones (current month out, neighbouring month in, filled by a new analyzeCalendarPreview helper shared with renderAnalyzePage) and leaves the real card untouched until commit, so the touched element is never destroyed; and both swipes now share a gesture lock — whichever claims a touch locks the other out until the gesture and its settle animation end (longer after a touchcancel), so no touch sequence starting outside the card mid-drag can become a page swipe. The calendar touchstart no longer stops propagation, so document handlers always reset their state. Regression checks added to scripts/verify-month-navigation.cjs.

## 1.12.4 — 2026-12-30

- Analysis swipe zones fixed (Bryan's video): swiping the calendar also triggered the page swipe, so the month changed and the page switched to Dashboard at the same time. The whole calendar card (heading, weekdays, grid, day summary) is now month-swipe territory only — it carries data-no-page-swipe, the page-swipe handler excludes it explicitly, and its touchstart stops propagation. Everywhere else on the page still switches pages.

## 1.12.3 — 2026-12-30

- Analysis month swipe scoped to the calendar card only (Bryan's clarification: only the month box should move): the calendar card slides out under the finger while the neighbouring month's calendar slides in beside it; the title, summary and trend cards stay still, keep the old month's values during the drag, and update when the swipe commits. Also fixed the swipe sticking mid-drag with the clone left on screen (found by Bryan on his phone): re-rendering the calendar at drag start destroys the touched day cell, so touchmove/touchend stopped bubbling to the calendar and the finish handler never ran. Move/end/cancel now listen on the document, like the page swipe, and any leftover clone is cleared when a new calendar touch starts.

## 1.12.2 — 2026-12-30

- Analysis calendar month swipe reworked to match the page swipe (Bryan's request): the current month slides out under the finger while the neighbouring month slides in beside it, continuously, with no fade-out/fade-in flash. Implemented as a fixed clone of the outgoing month plus the real page re-rendered as the neighbouring month; commit threshold and velocity match the page swipe, and cancelling restores the original month and selected day.

## 1.12.1 — 2026-12-30

- Transactions date-group headers now label yesterday "Yesterday · <date>", matching the existing Today label (the date picker already had both, and the Chinese 昨天 string already existed).

## 1.12.0 — 2026-12-30

- Transactions page simplified (Bryan chose scheme 1): the filter panel card is gone; only the search bar and a filter button remain on top. Type / Category / Month moved into a centred Filters dialog (category and month pickers layer above it; Back/Escape close the top layer first) with Clear all and Done. Active filters show a dot on the filter button plus removable chips (now including a non-current month). The meta line always shows scope: month · result count · net total. The list is flat rows with dividers inside one card instead of card-in-card, rows are shorter so more records fit, and the scrollbar is hidden. Chinese strings added for Filters/Month/Clear all/Done.

## 1.11.1 — 2026-12-30

- "Analyze" renamed to "Analysis" (noun, consistent with Transactions/Settings) in the page title, bottom nav, sidebar nav and aria label. Chinese translation added (分析), which the old label lacked. Internal ids and code names unchanged.

## 1.11.0 — 2026-12-30

- Analyze Category ranking replaced with a Spending trend chart (Bryan's choice; the ranking duplicated the dashboard doughnut). One bar per day of the month with a dashed average line labelled with the daily average; bars above average are deeper, the selected day is solid accent, future days are faint ticks, and the heading shows the highest day and amount. Tapping a bar selects that day in sync with the calendar and day summary. Empty months show "No expenses this month." Dead ranking CSS removed.

## 1.10.0 — 2026-12-30

- Analyze page rearranged (scheme 1, Bryan's choice): the "Analyze" title is back at the top. The selected day no longer lists records inline between the calendar and the category ranking; under the calendar there is one summary line (date · record count · day total ›) that opens a centred dialog with that day's records, where tapping a record opens it for editing. Days with no records show "No transactions" and the line is disabled. The ranking card now fills the remaining screen height instead of being cut off by the bottom nav. Dialog closes via X, backdrop, Escape and the Back gesture, and is cleared on navigation like other overlays. Dead day-detail CSS removed.

## 1.9.0 — 2026-12-30

- Cha-ching money sound after adding an Expense or Income, at Bryan's request. Synthesised live with Web Audio (register click, low thunk, bell and coin sparkle) — no audio file, works offline and in guest mode. Plays only on a successful new transaction (including offline-queued saves); editing, deleting, budget saves and failed saves stay silent. The audio context is primed inside the save tap so playback after the async save is not blocked.
- Doughnut ring back to full size: Bryan wanted the ring as big as before the 1.8.4 label fix. Side padding is fixed at 70px again; labels are 12px (was 13px) with a tighter 9px gap, and a label too wide for the space beside the ring shrinks just enough to fit (floor 9.5px) instead of clipping or shrinking the ring. Shorter labels stay at 12px, both sides covered.

## 1.8.4 — 2026-12-30

- Doughnut external labels no longer clip (Maintenance lost its M at the card edge). Two causes: the label clamp's min/max order always picked the unclamped position so it never applied, on either side; and the fixed 70px side padding was narrower than long labels. The clamp now keeps labels inside the canvas on both sides, and side padding is sized symmetrically to the longest shown label (64–104px), so the ring shrinks just enough for labels to fit and stays centred under the centre total. Padding updates when the month's categories change.

## 1.8.3 — 2026-12-30

- Removed the grey seam between the balance card and the breakdown card (Bryan circled it). It was the balance card's long coloured shadow (0 22px 48px at 28% accent) cast into the gap; the card now uses the same soft shadow as the other cards. Checked the other large shadows: splash logo, dialogs and the floating + button cast theirs over a backdrop/floating layer on purpose, so they stay.

## 1.8.2 — 2026-12-30

- Icon centring swept app-wide (Bryan's rule: a fix applies to every place the same thing is involved). The fixed 1.25em centre-aligned glyph box from 1.8.1 now covers all icon tiles — transaction rows, Recent, Analyze rows, category picker, category field, Settings rows/menu, add menu, and empty states — not just the category dialog. Checked and left as-is: icon buttons, bottom-nav icons and chevrons (already flex/grid centred with no fixed small box), and the colour-preview dots (actual dots, not glyphs).

## 1.8.1 — 2026-12-30

- Category list dialog icons centred. A legacy rule sized icon elements in the list to a 10×10 dot box, so each glyph drew from that small box's corner and sat off-centre by an amount that varied with glyph width (Bryan spotted it). Icons now sit in a fixed 1.25em centre-aligned box inside the tile, so wide and narrow glyphs are all centred. The close button was already centred and is unchanged.

## 1.8.0 — 2026-12-30

- Category list dialog (tap the doughnut) redesigned at Bryan's request; nothing else changed. Rows are now soft category-tinted cards with a larger icon tile, darker semibold name and amount, and the percentage in a tinted pill. Each row's stronger tint fills up to that category's share of the month, so the biggest category reads at a glance like the ring. The budget progress line stays under its row with a visible track. The transaction sub-list inside the same dialog uses the same row design (date in the pill). Light and dark themes both covered; narrow screens shrink the icon and text so long names still fit.

## 1.7.3 — 2026-12-30

- Analyze calendar readability: date numbers are darker/bolder. The spending heat tint is capped at 55% so the highest-spending day no longer becomes a solid block hiding its number when another day is selected; the selected day is now a filled accent cell with white number/amount, and today keeps an accent outline.

## 1.7.2 — 2026-12-30

- Page swipe works from any area of every page, including on the dashboard ring and buttons (the click after a drag is still suppressed). Only text inputs, the bottom nav, the Analyze date grid (month swipe), and screen edges (system Back) are excluded.

## 1.7.1 — 2026-12-30

- Analyze month swipe is limited to the date grid (1–31) only. Swiping anywhere else on Analyze, including the rest of the calendar card, switches pages as usual.

## 1.7.0 — 2026-12-30

- Analyze has its own month now: swiping months on Analyze no longer changes the Dashboard ring month. Dashboard month changes only from the Dashboard month picker.
- Analyze month swipe is finger-following with a buffered slide/fade, like page switching, instead of an instant jump.
- Page-swipe flicker: swipe navigation rewritten. Pages are no longer moved into a temporary overlay (which shifted layout twice per swipe) and entrance fade-in animations are no longer replayed on swipe arrival (removing the suppression class used to restart them). The current page slides in place and the neighbour slides in as a fixed layer sized exactly like it.

## 1.6.2 — 2026-12-30

- Transaction form flow: pressing Enter after typing the amount opens the category picker directly instead of submitting. Picking a category returns to the form, where date and note remain the user's choice.

## 1.6.1 — 2026-12-30

- Budgets are visible again after the Budget page removal: in the tap-the-ring category dialog, any category with a budget shows a progress bar with spent / budget / % used under its row (red when over budget). Categories with a budget but no spending yet that month are included in the list too.

## 1.6.0 — 2026-12-30

- Budget redesigned at Bryan's request: the old Budget page is deleted. Tapping Budget in the + menu now opens a form like Add Expense/Income — cents-style Amount, Category picker, full-width Save Budget, Delete underneath when that category already has a budget. Picking a category loads its existing budget amount (unless an amount was already typed) and shows spent / budget / % used for the selected month. Budget data and storage are unchanged.

## 1.5.0 — 2026-12-30

- Transaction amount entry is now cents-style at Bryan's request: the decimal point is always shown and digits shift left as you type, so RM 53.00 is entered as 5300 (5 → 0.05, 53 → 0.53, 530 → 5.30, 5300 → 53.00). No need to type the decimal point. Stored amounts are unchanged.

## 1.4.1 — 2026-12-30

- Tapping a category row no longer jumps to Transactions. It opens the transaction form directly (the same interface as the + button, prefilled for editing); if the category has several transactions that month, the dialog first lists them to pick one. The edit form now also has a Delete button under Save Changes (with the usual undo toast), shown only when editing.

## 1.4.0 — 2026-12-30

- Category rows in the tap-the-ring dialog are now tappable: tapping one jumps to Transactions filtered to that category, expense type and the dashboard's selected month, so its transactions can be opened to edit or delete. Filter chips there can clear the filter as usual.

## 1.3.1 — 2026-12-30

- Ring centred again: its width was `96vw`, wider than the card's inner width, so it overflowed right and clipped the Shopping label. Now capped at the card's inner width.
- Category dialog header text (title, month, total) removed — only the close button, category icons, names, amounts and percentages remain.
- "Tap to view categories" hint under the ring removed.

## 1.3.0 — 2026-12-30

- Dashboard breakdown simplified at Bryan's request: the category list under the doughnut is removed, the ring fills the card, and tapping the ring opens a centred "Expense categories" dialog (month · total subtitle, icon rows with amount and percentage, largest first). Closes via X, backdrop, Escape and the Back gesture like other overlays. A small "Tap to view categories" hint sits under the ring.

## 1.2.18 — 2026-12-30

- Dashboard category list: first (largest) row was clipped above the scroll area, so Bills appeared first even though Shopping is largest. Root cause was `justify-content: center` on the column-flex legend: when the rows overflow the card, centring pushes the top rows out of reach and `scrollTop = 0` cannot recover them. Changed to `justify-content: safe center` (centred when it fits, top-aligned when it overflows), with a regression check in `scripts/verify-month-navigation.cjs`.

## 1.2.17 — 2026-12-30

- Full code cleanup, no feature or visual change intended: removed unreachable legacy implementations and the remnants of the removed Expense Analysis popup (script.js 6,277 → 4,984 lines, every remaining function reachable); removed dead CSS selectors and declarations that later rules already override (style.css 4,159 → 2,717 lines, verified that every live selector keeps identical winning declarations); budget card and budget modal markup now lives in index.html instead of being moved/rewritten by JavaScript at startup; Chinese translations merged into one dictionary with identical entries; debug console logging and development-only instrumentation removed; service worker reformatted.
- Fixed a bug introduced in 1.2.15: the swipe click-suppression handler referenced a removed `month` variable and threw on touch. Renamed to `setupSwipeClickSuppression`; swiping still switches pages and does not change the month.
- Updated `scripts/verify-modal-navigation.cjs` and `scripts/verify-month-navigation.cjs` to current behaviour; both pass.

## 1.2.16 — 2026-12-30

- Category legend always starts at the top (largest first) after render; scroll position no longer hides the top rows.

## 1.2.15 — 2026-12-30

- Doughnut centred with equal label padding (Shopping label no longer clipped). Expense Analysis modal removed. Breakdown month-swipe removed; horizontal swipe switches pages everywhere on dashboard.

## 1.2.14 — 2026-12-30

- Dashboard fixed one screen again; category legend scrolls inside the card (no scrollbar), ring kept large.

## 1.2.13 — 2026-12-30

- Dashboard month picker is now the custom centred year + month grid (no native Set month dialog).

## 1.2.12 — 2026-12-30

- Doughnut ring enlarged (wider wrap, tighter label padding).

## 1.2.11 — 2026-12-30

- Dashboard page scrolls vertically again, ring back to full size, legend scrollbar hidden, bottom padding so last rows clear the nav.

## 1.2.10 — 2026-12-30

- Breakdown card rebalanced: ring smaller, legend rows visible inside card above nav, long label shortened so it does not clip.

## 1.2.9 — 2026-12-30

- Restored thin-ring doughnut with outside labels; only the breakdown card frame height changed (ends above the + button).

## 1.2.8 — 2026-12-30

- Doughnut reverted to previous style (no outside labels, they clipped); dashboard height shortened further so legend ends above bottom nav.

## 1.2.7 — 2026-12-30

- Dashboard page height fixed so the breakdown card ends above the bottom navigation; legend scrolls inside, last rows no longer hidden under the + button.

## 1.2.6 — 2026-12-30

- Doughnut outside labels align with their arcs (hidden tiny-slice labels no longer push visible labels out of place).

## 1.2.5 — 2026-12-30

- Doughnut ring centred in the breakdown card.

## 1.2.4 — 2026-12-30

- Dashboard breakdown card fits above the bottom nav: smaller ring, legend scrolls inside the card instead of running under the + button, tiny slices (<4%) get no outside label to avoid crowding.

## 1.2.3 — 2026-12-30

- Doughnut chart sized up so the ring and outside labels have room (was rendered tiny inside label padding).

## 1.2.2 — 2026-12-30

- App icon reverted to the previous black-and-white minimal coin-stack icon everywhere (PWA/maskable, favicon, splash, login, sidebar); splash/manifest colours back to #46474d. Dashboard doughnut restyled like Digital Wellbeing: thin ring, category colours, category names labelled outside the ring. Analyze Highlights card removed; selected calendar day number readable on filled cell; adding a transaction from Analyze defaults to the selected calendar date.

## 1.2.1 — 2026-12-30

- Swipe settle flash: dashboard card rise/fade animation no longer replays when arriving by swipe; card animations are also frozen inside the swipe track.

## 1.2.0 — 2026-12-30

- Page swipe rebuilt: both pages move into a full-screen opaque track that follows the finger, then return to place. No more ghosting/overlap from layered transparent pages.

## 1.1.13 — 2026-12-30

- Page swipe: incoming page background/layer/opacity set inline so no stylesheet rule or cache can make it transparent.

## 1.1.12 — 2026-12-30

- Page swipe ghosting root cause: current page was layered above the incoming page with a transparent background. Incoming page now sits above during the drag.

## 1.1.11 — 2026-12-30

- Page swipe: incoming page now covers the full viewport with an opaque background (content padded to its natural position), so the two pages no longer ghost through each other mid-drag.

## 1.1.10 — 2026-12-30

- Page swipe settle: dragged page stays in place for two frames after navigation so cleanup cannot flash.

## 1.1.9 — 2026-12-30

- Removed the "Expense Breakdown" title from the dashboard card; month label and Recent button remain, header strip still swipes to change month.

## 1.1.8 — 2026-12-30

- Page swipe: incoming page is opaque, full-height and aligned to its natural position, so pages no longer ghost through each other or jump on settle.

## 1.1.7 — 2026-12-30

- Page swipe no longer flashes on settle (navigation happens under the dragged page, enter animation suppressed). Dashboard: month swipe zone is the Expense Breakdown header strip only, so swiping anywhere else on the card changes page instead of fighting the month gesture.

## 1.1.6 — 2026-12-30

- Dashboard Expense Breakdown: month arrows removed; swipe the card left/right to change month with finger-following drag and slide transition; Recent button sits at the top-right where the arrows were. Analyze Highlights values split into two lines so they no longer collide.

## 1.1.5 — 2026-12-30

- Page swipe order fixed to Home → Analyze → Transactions → Settings (old hardcoded order skipped Analyze), and swiping now follows the finger: the next page slides in with the drag and settles or springs back on release.

## 1.1.4 — 2026-12-30

- Swapped Transactions and Analyze positions in the navigation (Home, Analyze, +, Transactions, Settings).

## 1.1.3 — 2026-12-30

- Analyze layout redo: smaller calendar cells, tighter cards, Highlights as three centred columns (icon/label/value) so nothing is cramped or cut off on one screen.

## 1.1.2 — 2026-12-30

- Analyze: removed INSIGHTS/Analyze header and month arrow bar; month+year now the calendar card title, swipe the calendar left/right to change month; calendar and cards compacted so category ranking and highlights fit on the same fixed screen.

## 1.1.1 — 2026-12-30

- Analyze page is now one fixed screen (no page scrolling): removed the top Budget button, compact header/month bar/cards/calendar, top 4 categories, day detail capped at 2 rows. Budget stays in the + add menu.

## 1.1.0 — 2026-12-30

- New Analyze page replaces Budget in the navigation: income vs expenses with savings rate, comparison with last month, daily-spending calendar heatmap (tap a day for its transactions), category ranking bars, and highlights (biggest day/expense, no-spend days). Budget moved into the + add menu (Add Expense / Add Income / Budget) and a Budget button on Analyze.

## 1.0.3 — 2026-12-30

- Currency Converter currency picker now matches the Preferences currency picker: centred dialog (no longer a bottom sheet on mobile), bordered rounded items, selected currency highlighted with a check. Search, flags and symbols kept.

## 1.0.2 — 2026-12-30

- App icon coin enlarged slightly for better presence at small sizes.

## 1.0.1 — 2026-12-30

- New app icon everywhere: gold coin on deep charcoal. Replaced PWA/maskable icons, favicon, Apple touch icon, entrance splash, login screen logo (was a wallet glyph), sidebar brand icon; splash/manifest/theme colours matched to the new icon background.

## 1.0.0 — 2026-12-30

- Version numbering switched to semantic versioning (MAJOR.MINOR.PATCH), restarting at 1.0.0 as the first stable release. Previously v113. From now on: bug fixes bump PATCH (1.0.1), new features bump MINOR (1.1.0), major changes bump MAJOR (2.0.0).

## v113 — 2026-12-30

- Fixed Currency/Language picker opening behind the Preferences modal: pickers now layer above section modals.

## v112 — 2026-12-30

- Fixed icon glyphs rendering grey inside coloured tiles (Preferences Currency/Language/Theme and similar rows): icons now keep their bright category colour. Theme Light/Dark selected state is clearer.

## v111 — 2026-12-30

- Icon refresh across the app in the Settings menu style: Expense Breakdown legend rows now show bright category icon tiles instead of plain dots, the breakdown title has a chart icon, and category icon tiles everywhere use a clearer coloured background (stronger in dark mode).

## v110 — 2026-12-30

- Dark theme redesigned: charcoal gradient background with a subtle glow from the user's own accent colours, lifted card surfaces with soft borders and shadows, accent gradient buttons and active nav. No longer flat all-black, and custom colours are kept in dark mode.

## v109 — 2026-12-30

- Settings section rows are compact: icon on the left, title and subtitle on the right, full-width control below, with tighter spacing so the modal is not mostly empty space.

## v108 — 2026-12-30

- Fixed Settings menu card laying Tools/Preferences/Appearance out horizontally: the three buttons now stack vertically, one per row.

## v107 — 2026-12-30

- Settings section options now stack vertically: each option's title sits above its full-width control instead of side by side.

## v106 — 2026-12-30

- Fixed APP_BUILD stuck at v83 since v83: the displayed version and service-worker registration now use the real build number, so updates are detected and shown correctly.

## v105 — 2026-12-30

- Fixed Settings menu buttons showing the previous section as well: opening a section now clears the modal first, and the Back gesture returns the section properly. Tools shows only Currency Converter; Preferences shows Currency, Language and Theme; Appearance shows Accent colours.

## v104 — 2026-12-30

- Custom accent colours are kept in a readable range: lightness and saturation are clamped so colours cannot become too pale or too dark for card text, including colours saved before this update. The tone slider and colour wheel ranges are narrowed to match.

## v103 — 2026-12-30

- Settings is now a clean menu: Tools, Preferences and Appearance are buttons that open their options in a centred modal, so the page no longer scrolls up and down.

## v102 — 2026-12-30

- Removed the ACCOUNT heading on Settings. Fixed row icons being hidden on narrow screens and restored the Currency Converter icon tile for consistency.

## v101 — 2026-12-30

- Settings spacing tightened: smaller gaps between sections, cards and rows; nickname Save button no longer overflows the card.

## v100 — 2026-12-30

- Settings rows are compact single rows: icon on the left, title and subtitle in the middle, control on the right. Nickname input aligns under the title.

## v99 — 2026-12-30

- Fixed Settings row layout: icon, title and subtitle sit on one row with the control on the right; fixed duplicated subtitle text appearing inside the nickname icon.

## v98 — 2026-12-30

- Settings page unified with the other pages: account card uses the user's deepened accent gradient like the balance card, every row has a category-style icon tile, Currency and Language use custom centred pickers instead of native dropdowns, section headings and cards match, page fixed to one screen with internal scrolling.

## v97 — 2026-12-30

- Budget page restyled to match: category in the budget form uses the custom centred icon picker instead of the system dropdown, budget rows show category icons, page is fixed to one screen with the card filling down to the bottom navigation and the list scrolling inside.

## v96 — 2026-12-30

- Transactions page is now fixed to exactly one screen like the dashboard; the page itself no longer scrolls, only the transaction list inside the card does.

## v95 — 2026-12-30

- Transactions list card now extends down to the bottom navigation with no gap, and the empty state fills the card instead of sitting in its own inner box. Month filter label shortened to fit.

## v94 — 2026-12-30

- Transactions page redesigned: always-visible search with clear button, All/Expense/Income segment, custom category and month pickers (no native dropdowns), active-filter chips with result count, date groups with day totals and category icons, list card fills down to the bottom navigation.

## v93 — 2026-12-30

- Recent button moved under the month arrows on the right of Expense Breakdown so it no longer covers the greeting name. Breakdown card now extends down to the bottom navigation, filling the remaining space.

## v92 — 2026-12-30

- Recent transactions moved off the dashboard into a Recent button in the top bar that opens a centred modal (latest 10), keeping the dashboard to one screen. Expense Breakdown now fills the remaining dashboard space.

## v91 — 2026-12-30

- Dashboard polish: balance card keeps each user's custom accent colours but deepens them for readable white text; smaller doughnut with amount-and-percent legend rows; new Recent transactions card (latest 3, tap to view); staggered card entrance.

## v90 — 2026-12-30

- Entrance splash tagline is now "Track every expense" instead of mentioning ringgit.

## v89 — 2026-12-30

- System launch splash now uses the app icon's charcoal background instead of white, so it blends into the entrance animation.

## v88 — 2026-12-30

- Entrance splash now uses the current app icon on a matching charcoal gradient instead of the old wallet glyph on purple.

## v87 — 2026-12-30

- Added an entrance splash animation: logo pops in and floats over a gradient with a loading bar, then fades out. Tap to skip; respects reduced-motion settings.

## v86 — 2026-12-30

- Fixed dark theme resetting to light on refresh: the theme choice is now saved, and the saved theme is applied before first paint so there is no white flash.

## v85 — 2026-12-30

- Replaced the system date input in the expense/income form with a custom centred calendar in the same style as the category picker, with month navigation and Today/Yesterday shortcuts. Stored date format is unchanged.

## v84 — 2026-12-30

- Category picker (expense and income) is now a centred dialog instead of a bottom sheet.

## v83 — 2026-12-30

- Back gesture/button now closes the top overlay first everywhere (category picker, currency picker, guest import, sidebar) and stays on the current page/form instead of switching the page behind it.
- Added left/right swipe to switch between Dashboard, Transactions, Budget, and Settings. Swipes starting at the screen edge are ignored so the system Back gesture still works, and swiping is disabled while a dialog is open.

## v82 — 2026-12-30

- Fixed the category picker sheet being covered by the mobile bottom navigation (raised its stacking order above the nav).

## v81 — 2026-12-30

- Food now has three subcategories in the category picker: Delivery, Dine-in, and Home Cooking. It is stored as an optional subcategory, so older Food transactions without one still work and Food totals/budgets stay combined.

## v80 — 2026-12-30

- Replaced the native category dropdown with a custom bottom-sheet picker: category icons, colours, and a clear selected state. Added a Rent expense category (also available in category budgets). Existing stored category values are unchanged, so existing data is unaffected.

## v79 — 2026-12-30

- Removed the CSV/JSON export feature; it was not needed. No user data was changed.

## v78 — 2026-12-30

- Clarified export labels: CSV is for Excel / Google Sheets, JSON is a backup file for restoring later.

## v77 — 2026-12-30

- Fixed the Export CSV/JSON rows in Settings showing a grey button background; they now match the Currency Converter row.

## v76 — 2026-12-30

- Added CSV and JSON export in Settings → Tools. Export is a read-only backup download; it does not change or delete any user data.
- Added README.md and this changelog.

## v75 — 2026-12-30

- Fixed the dashboard greeting showing "Good afternoon" after midnight; it now shows "Good night".
- Unified the build version to v75 everywhere.
