# Frontend (`public/js/app.js`)

One SPA file, vanilla ES modules, no build step.

## Routing and shell

- Hash routes: `''` home, `login`, `new` (map), `scan` (questions), `s/:id` (result),
  `street/:key` (team street group), `surveys`, `map`, `team[/members|surveys|shared]`,
  `profile`, `settings`, `about`.
- The burger drawer opens from the reading-start corner. Items: Home, Past surveys, Map, Team,
  Profile, Settings, About us.

## Helpers

- `api()` attaches `err.data`. `errText()` maps `err.<code>` strings, adds wait minutes for
  `too_many_attempts`, and adds "attempts left" warnings.
- `dialog({..., input, onOk})` runs the action inside the dialog. On error it shows it inline and
  stays open (e.g. a wrong password on account deletion).
- `codeForm()` - reusable 6-digit code box with a 60-second resend timer; optional `extra` fields
  (used by password reset).

## Screens

**Login** - login/register toggle, «نسيت كلمة المرور؟» link, then verify / forgot / reset modes,
and a language switch.

**Home**
- Greeting and a big «مسح جديد» card with a yellow road-dash motif.
- Unfinished-survey banner (draft in localStorage `masar.draft.<userId>`) with a trash button
  (confirms before discarding).
- The last survey.
- Footer: «تطوير Othman Saleh», then a 3-cell bar: Contact (mailto) · Send feedback (mailto
  template: type, message, version, current route) · About.

**New survey map**
- Layers: Esri World Imagery + Esri transportation and places labels; toggle to OSM.
- Default centre: Amman `[31.9539, 35.9106]` (in `viewNew`).
- Search: Photon (`photon.komoot.io`, `lang=default` for Arabic names), suggestions as you type,
  biased to the map centre, 6 s timeout. Fallback (since 2026-12-15, when Photon was unreachable for a while):
  after a Photon failure it is skipped for 5 minutes and Enter / Search queries Nominatim instead (`/search`,
  Jordan only `countrycodes=jo`, biased to the visible map, at most 1 request per second, no as-you-type - Nominatim's usage policy);
  while typing the box says «اضغط «بحث» أو Enter لعرض النتائج» (`new.pressEnter`). Also parses coordinates: decimal, DMS like
  `31° 56' 22.97" N 35° 55' 33.01" E`, and Google Maps `@lat,lng` or `?q=` links.
- Tap to add waypoints; draggable; tapping a middle point removes it. Start pin green, end pin red.
- "Follow the street": OSRM foot routing at `routing.openstreetmap.de/routed-foot`; falls back to a
  straight line when the detour is > 3x the straight distance + 60 m.
- Nominatim reverse geocoding fills street name and area unless the user typed one.
- Geolocation only when asked: «حدّد موقعي» / «ابدأ من موقعي» chip and a locate FAB with a live blue
  dot, accuracy circle, and warnings for low accuracy or denied permission.
- Path thinned to <= 800 points. Google Earth link (embedding Google Earth isn't possible).

**Survey method** (first screen of `#/scan`, only when `/api/config` says `ai`)
- «بالصور» (photo survey) or «يدوياً» (manual). Without Gemini the choice is skipped (manual).
- Photo survey: 6 guided photo slots with instructions (`photo.<slot>` / `photo.<slot>.how` in i18n), up to 3 photos
  per slot and 12 in all (since 2026-12-15; the server enforces the same in `cleanStreetPhotos`), a consent
  checkbox, «حلّل الصور» (needs >= 3 photos + consent). On failure: retry or continue manually; photos are kept.
- Adding photos (street slots and question photos): two buttons, «صوّر» (`capture="environment"`, opens the camera)
  and «من المعرض» (several at once) - `addPhotoButtons()`. Added 2026-12-15: on the owner's Android phone a
  plain `accept="image/*"` input offered no camera.
- After analysis the normal question steps open with suggestions filled in (`applySuggestions`): high/medium
  pre-selected, low shown as «اقتراح غير مؤكد» but not selected; a surveyor's own choice is never overwritten.
  Each card shows the suggestion line (`aiLine`) with thumbnails of the photos it relied on (`ai.urls`; older drafts `ai.slots`); a tap opens
  the photo full screen (`viewPhoto`). «رجوع» on step 1 goes back to the photos / method choice.
- Draft fields: `method`, `streetPhotos`, `consent`, `aiDone`, `aiCount`; answers may carry `ai`.

**Questions**
- One criterion per step, progress bar.
- Each card: text, hint, evening tag, 3-way segmented control.
- Photo questions: up to 6 photos (camera or gallery multi-select, thumbnails with remove, counter).
  A photo-only entry does **not** count as answered.
- Contradiction notes (`CHECKS` in app.js, both survey modes): 6 answer pairs that are close to impossible together
  (w1/w2, w1/w5, o1/p3, o1/o2, s5/a5, c5/a2). A note appears under both cards as soon as both are answered and
  disappears when one changes; "can't observe" never triggers one. Never blocks.
- Final step: «أجوبة متعارضة» card listing any contradictions left, each with «راجع» (jumps to that step); then
  tally, period (day/evening), save-to (team/personal, if in a team), notes, submit.
  Manual survey with question photos (and Gemini on): a consent checkbox to use those photos for the recommendations.

**Result additions (photo survey)** - «مسح بالصور» tag; «صور الشارع» grid under the mini map (above the
interventions); «من الصور» next to answers that kept the suggestion; «استندت التدخلات أيضاً إلى {n} من صورك» when photos were used.

**Result**
- Score ring, band, counts; link to the street group if one exists; 8 criterion bars (a score of 0 shows a short
  red stub so it doesn't read as "no data"); satellite mini map.
- «التدخلات المقترحة»: cards with title, action, cost tag, timeframe, «علامة النجاح:» (the success check, inside the
  card) and a collapsed «الأسئلة التي يعالجها: n».
- «نصيحة» advice box, «جهات قد تساعد» (collapsible). The PDF report (`report.js`) keeps its own layout.
- All answers with photos. ↻ re-runs recommendations; they re-run automatically if stored in another language.
- «تنزيل التقرير (PDF)», Google Earth, share/unshare, delete, «الصفحة الرئيسية».

**Past surveys** - own surveys sorted by street name (`Intl.Collator`).

**Map**
- All visible streets as lines in band colours over grey-filtered OSM; toggle to satellite.
  **Don't use CARTO tiles** - they now require an API key.
- Popups list each survey (who, date, score).
- «الشوارع حسب الأولوية»: weakest first, «الأولى بالعمل» tag on #1. Filters: All, Mine, Team.

**Team**
- Create (role locked to leader) or join (code + role).
- Code card with copy button. Tabs: Members (leader can remove; members change their own role),
  Surveys, Shared (streets surveyed more than once, with average and names).
- Leave or delete the team.

**Profile** - avatar upload/remove, name, email (inline code box while a change is pending), team role.

**Settings** - language, logout, delete account (password inside the dialog).

**About** - short description, 3 steps, the 8 criteria with icons, bands, «المبادرة» card (made by the Public Spaces
Initiative; its 6 members from `INITIATIVE` in app.js, always in Arabic), developer card + expert line,
contact and feedback buttons, privacy note (data on the tool's server; answers are sent to Gemini,
photos only with the surveyor's consent), version 1.0, map credits.

## Design

| Token | Value |
|---|---|
| bg | `#F4F2EC` |
| surface | white |
| ink | `#1B1F1D` |
| muted | `#6A706C` |
| line | `#E3E0D7` |
| accent (deep green) | `#1F5A47` |
| road-marking yellow | `#F2C230` |
| good / improve / high / na | `#2F7A55` / `#C27A12` / `#B6412E` / `#8B908C` |

- Font: IBM Plex Sans Arabic. Light theme only.
- CSS logical properties for RTL; `.flip` class for directional icons.
- Logo: rounded green square with a perspective road and yellow dashes.
- Simple, calm, no emojis, nothing that looks AI-generated (see [product.md](product.md)).
