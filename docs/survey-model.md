# Survey model (`public/js/questions.js`)

This file is **shared by the server and the browser**, and copied to `offline/js/questions.js`.
Change one, copy to the other.

## Questions

8 sections, 41 questions. In every question **"yes" is the good answer**.

Each question has:
- `id`, `ar`, `en`
- `hint{ar,en}` (optional "how to verify")
- `photo` - photos allowed
- `evening` - best answered after sunset
- `fix{ar:[title, action], en:[...]}` - the local fallback intervention

| id | Section (ar / en) | Questions |
|---|---|---|
| walk | قابلية المشي / Walkability | w1-w5 |
| public | درجة العمومية / Publicness | p1-p5 |
| legible | وضوح المكان / Legibility | l1-l5 |
| visible | الرؤية والإشراف / Visibility | v1-v5 |
| safety | الأمان / Safety | s1-s6 (s1, s2 = lighting, evening) |
| care | الرعاية / Care | c1-c5 |
| aesthetic | الجانب الجمالي / Aesthetics | a1-a5 |
| social | الحياة الاجتماعية / Social life | o1-o5 |

Photo questions: w1, w3, w4, l1, v4, s3, s5, c1, c3, a1, a3, a4, o1, o3.

Each section also lists `partners` keys (municipality, traffic, electric, shops, community,
university), used by the fallback recommendations.

## Scoring (from the original sheet)

- **Criterion score** = yes / (yes + no) x 100. "na" (can't observe) is excluded.
  A criterion with fewer than `MIN_ANSWERED` (3) yes/no answers is `null`, shown as «بيانات غير كافية» / "Not enough
  data" (page and PDF). Added 2026-12-12 so one lone answer cannot stand for a whole criterion.
- **o2 (shade at the seating) is left out when o1 (seating) is "no"**, whatever its answer. The scan screen also sets
  o2 to "na" when o1 is answered "no" and o2 is still empty. Added 2026-12-12 (seating was counted twice).
- **Overall score** = equal-weight average of the non-null criterion scores.
- Saved surveys keep the score stored when they were saved; the two 2026-12-12 rules only apply to new saves
  (on the real data they would change only survey #8's social score, 20 -> 25).
- `offline/js/questions.js` still has the older formula (not synced; main app only).
- **`band()`**:

| Score | Band | Meaning | Colour |
|---|---|---|---|
| < 40 | `high` | high priority | red |
| 40-69 | `improve` | needs improvement | orange |
| >= 70 | `good` | good | green |
| no data | `none` | - | grey |

The server always recomputes scores; never trust the client's score.

## `streetKey(name)`

Normalizes street names so spelling variants count as one street. Used by team street groups and the map.

- lowercase; strip diacritics and tatweel
- unify أإآٱ -> ا, ة -> ه, ى -> ي, ؤ -> و, ئ -> ي
- remove a leading «شارع» / "street" / "st"
- collapse spaces

## Team roles

leader, surveyor, engineer, planner, analyst, reviewer, volunteer.
The team creator is the leader. There is only one leader, and that role is not selectable when joining.
