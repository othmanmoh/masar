# Recommendations (`server/ai.js`)

`analyze(survey, lang)` uses **Gemini** when `GEMINI_API_KEY` is set and there are failed items;
otherwise the **local rule fallback** `local()`.

## Gemini models and retries

- Default list (`server/ai.js:11`): `gemini-3.8-flash, gemini-3.5-flash, gemini-flash-latest,
  gemini-3.1-flash-lite`. Override with `GEMINI_MODEL` (one or a comma list).
- The key is an AI Studio key; `gemini-2.5-flash` is "not available to new users" (finding F6).
- Busy model (429 / 5xx / timeout): one retry after 1.5 s, then the next model.
  404: next model. 401/403: abort. A 400 caused by the thinking setting: retry without it.
  Whole call budget: 60 s.
- Thinking: `thinkingConfig {thinkingLevel: 'low'}` (or `thinkingBudget: 1024` for 2.5 models) by
  default (`GEMINI_THINKING`). On 3 test streets: same quality, faster (finding F7).

## Prompt

Sends: street, place, length, period, score, criterion scores, failed items (id - English
question), unobserved items, notes.

Response is constrained by a JSON schema:
- `summary` - one sentence, no numbers
- `interventions[3-5]` - `{title, action, fixes: [failed ids, enum], cost: very_low|low, timeframe, success}`
- `partners[2-4]` - `{name, role}`
- `advice`

Rules in the prompt:
- Each intervention is ONE action, cheap and temporary (paint, planters, bollards, solar lights,
  prefab ramps, clean-ups...). No construction, never money or prices.
- Partners describe the type of body; name one only when sure (e.g. Greater Amman Municipality).
  No invented departments.
- If lighting wasn't observed, the advice must say to repeat after sunset; otherwise say when to re-survey.
- Correct Arabic (with spelling examples), no English words inside Arabic, no item ids in text.

## Post-processing

- `clean()` keeps only interventions whose `fixes` are real failed ids.
- `scrubIds()` removes leaked codes like "(s1, s2)".

## Local fallback

- Each failed question's `fix`, ordered by weakest criterion, at most 5.
- `success`: "on re-survey, question X becomes yes".
- Partners from the 2 weakest criteria. Advice: the lighting / re-survey default.

## Photos in the recommendations

- Only when `surveys.photo_consent = 1`. `recommendationImages()` in `server.js`: photos attached to failed
  items first, then the guided street photos, at most 8, each with a label (which failed item / which slot).
- Prompt additions: base each action on what is visible and name the place; mention only what is clearly
  visible; never describe people or plates; the surveyor's answers win over the photos; never mention the photos in the text.
- With images: 240 s budget (was 120 s until 2026-12-15), 45 s per model, a timed-out model is not retried (`retryTimeout: false`);
  the last model in the list may use all remaining time. Result gets `photos: n`.

## Shared Gemini call

`callGemini({parts, schema, parse, temperature, budgetMs, perCallMs, retryTimeout})` in `server/ai.js` is used by
the recommendations and by the photo analysis. `parse` may throw to reject an answer (then the next model is tried).

## Photo analysis (`server/vision.js`)

- `analyzePhotos()` for `POST /api/vision`. 35 questions asked; **never asked** (`FIELD_ONLY`): s1, s2 (lighting),
  p5, s6, o5 (people), s4 (traffic speed, since 2026-12-12). Each asked question has a written visual rule (`RULES`).
  Rules for s5, c2 and c5 were tightened on 2026-12-12 after the first field comparison (survey 7 vs 8).
- The model first writes per-photo `observations`, then per question `evidence` -> `photos` -> `answer` -> `confidence`
  (schema `propertyOrdering`). Temperature 0.1.
- `check()` keeps only yes/no answers that cite a real photo number and have evidence; absence questions
  (rule says "medium at most") are capped at medium for "no"; judgment questions p3, l3, l5 (`CAP_ANY`) are capped
  at medium for any answer. On screen high and medium look the same (both pre-selected); only "low" is left unselected.
- Evidence lines in the user's language, ids scrubbed. 240 s budget (was 120 s until 2026-12-15: phone photos timed out at 2:00), 35 s per model, no timeout retry.
  Vercel's limit is 300 s, so keep the budget under it.

## Storage and UI

- Stored in `surveys.ai` with `{source, model, thinking, lang, at}` (+ `photos` when photos were used).
- Gemini takes ~10-40 s (Google is sometimes busy); with photos ~2 min, up to 4 min on busy days. The UI shows a spinner.
- Older stored results may have `addresses` (free text) instead of `fixes`; the UI handles both.
- Privacy: answers are always sent to Gemini; photos only with the surveyor's consent.
