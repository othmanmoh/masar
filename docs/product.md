# Product

## What Masar is

Masar (مَسار) is a field tool for auditing streets and public spaces. A surveyor:

1. marks a street stretch on a satellite map,
2. answers 41 yes / no / "can't observe" questions grouped into 8 criteria (optional photos on some),
3. gets a score, a rating band, and low-cost "tactical urbanism" interventions
   (from Google Gemini, with a built-in rule library as fallback),
4. can share surveys with a team, see all streets on a map ranked by priority, and download a PDF report.

It digitizes a Google Sheet called «أداة مسح المساحات العامة» (Public Space Survey Tool). The
questions, the "how to verify" hints and the scoring formula come from that sheet. The survey
**data** in the sheet was deliberately not used.

There are two editions:
- **Web app** (`server.js`, `server/`, `public/`): accounts, teams, Gemini, PDF reports. See [architecture.md](architecture.md).
- **Offline edition** (`offline/`): a solo, server-less PWA. See [offline.md](offline.md).

## People

- **Owner:** Arabic speaker (Jordanian/Levantine dialect) working in Amman, Jordan.
- **Developer credit shown in the app:** Othman Saleh.
- The About page says the tool was "built with the help of an urban development expert" (no name yet).

## Product principles (set by the owner)

- Very simple UI, few elements per screen, calm colours, simple line icons, **no emojis**.
- It must **not look AI-generated**.
- **Arabic first**, right to left; English also supported. Every user-facing string goes through
  `public/js/i18n.js` in both languages.
- Features are added **only when asked**. When unsure, ask; keep suggestions short.

## Known limitations

Not done yet, recommended before real users (tracked as open actions in `PROGRESS.md`):
- Free hosting on Vercel + Supabase (D13): code written, not yet deployed. Supabase Free has no
  automatic backups, and pauses a project after about a week without use.
- A field pilot on real phones: real GPS, camera, weak networks.

Scale limits:
- Free services with usage policies: OSM tiles, Photon, Nominatim, routing.openstreetmap.de.
- The Gemini free-tier quota.
- Vercel Hobby: 4.5 MB per request/response, non-commercial use only. Supabase Free: 500 MB database.
- Orphan upload files (discarded drafts, removed photos) are never cleaned on the server.
- Gemini still makes occasional Arabic wording slips.

## Ideas the owner may ask for

Not requested yet. Do not build without being asked.
- Before/after comparison when a street is re-surveyed.
- Excel export in the main app.
- Importing offline-edition surveys into the main app.
- A «أرسل ملاحظة» (send feedback) button on the result page.
- A team-wide multi-street report.
- Naming the urban expert on the About page.
- Updating the offline edition to the newer recommendation format.
