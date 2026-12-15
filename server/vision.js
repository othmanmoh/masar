// Photo survey: Gemini reads the surveyor's street photos and suggests answers for the questions a photo can show.
// The surveyor always reviews the suggestions before saving; nothing here is final and nothing here changes the score rules.
//
// Result: { answers: { [qid]: { v: 'yes'|'no', c: 'high'|'medium'|'low', why, photos: [n], slots: ['start', ...], urls: ['/uploads/...'] } }, asked, model }
// Questions missing from `answers` were not visible in the photos ("unknown") and are left to the surveyor.
import { QUESTIONS } from '../public/js/questions.js';
import { callGemini, scrubIds } from './ai.js';

// The six guided photos. The browser shows the instructions (i18n.js `photo.*`); the model gets these descriptions.
export const SLOTS = {
  start:     'start of the street, looking along it (both sidewalks and the road)',
  middle:    'middle of the street, looking towards the end (sidewalks, parked cars, obstacles)',
  end:       'end of the street or the junction (crossing point, ramp, street-name sign)',
  ground:    'close-up of the sidewalk and ground (tiles, holes, curb edge)',
  fronts:    'building fronts on one side (windows, balconies, shops, walls, cables, posters)',
  furniture: 'street furniture and greenery (benches, bins, trees, play spots), or the other side of the street',
};

// Never asked: a daytime photo cannot show lighting at night, how people use the street over time, or traffic speed.
export const FIELD_ONLY = new Set(['s1', 's2', 'p5', 's6', 'o5', 's4']);
// Judgment questions: any answer is capped at medium confidence (field test 2026-12-12, survey 7 vs 8).
const CAP_ANY = new Set(['p3', 'l3', 'l5']);

// What counts as visual evidence for each question. "yes" is always the good answer.
// "(no: medium at most)" marks absence questions: not seeing something in a few photos is weaker evidence.
const RULES = {
  w1: 'yes if a raised or clearly separated sidewalk runs along at least one side in every photo that shows the street. no if neither side has a sidewalk, or the sidewalk visibly stops, has gaps, steps or missing sections.',
  w2: 'judge the clear walking width against doors, people, cars or paving tiles (a common tile is about 40 cm). yes if about 1.5 m or more is clear along most of the stretch. no if it is clearly under about 1 m, or obstacles leave less than that.',
  w3: 'no if parked cars, bins, stalls, goods, poles, trees or building works stand on the walking part of the sidewalk. yes only if the sidewalk visible in the photos is clear.',
  w4: 'yes if a painted crossing, a lowered curb or a ramp is visible where the sidewalk meets the road. no if the curbs visible at the end or junction are high with no ramp and no marking.',
  w5: 'yes only if the sidewalk looks continuous, about 1 m clear or more, without steps, high curbs or obstacles. no if steps, high curbs, obstacles or a narrow or missing sidewalk would force a stroller into the road.',
  p1: 'this is a street: yes unless a gate, guard, barrier, ticket point or "private" sign controls entry.',
  p2: 'no if gates, fences across the way, barriers, or "no entry" / "private" signs block entry. yes if none appear at the entrances shown.',
  p3: 'yes if a public bench, low wall, step or ledge clearly usable for sitting exists outside any shop. Café or shop chairs do not count. no if the only seats belong to shops or none are visible (no: medium at most).',
  p4: 'no if stalls, goods spread on the sidewalk, cars for sale, car repairs or workshop activity take over public space. yes if none of this is visible.',
  l1: 'yes only if a street-name plate or neighbourhood sign is visible (readable or clearly a name plate). no if the end/junction photo shows the corner and no such sign appears (no: medium at most).',
  l2: 'yes if the photos show clear ends: a junction, a square, a change to a different street, a gateway. no if the street fades into unclear alleys, stairs or open land.',
  l3: 'yes if a landmark is visible: a mosque or minaret, a well-known shop sign, a mural, a monument, a distinctive building. no if none appears in any photo (no: medium at most).',
  l4: 'yes if the walking route is one clear line without confusing branches, stairs or dead ends. no if branches, abrupt corners or stairs split the way.',
  l5: 'yes if the parts are clearly distinct (sidewalk, road, a sitting or play spot marked by surface, curb or furniture). no if everything is one undivided surface shared by cars and people.',
  v1: 'use the start photo looking along the street: yes if the far end is visible (straight, no hill crest, bend or obstruction hiding it). no if a bend, crest or obstruction hides part of the street.',
  v2: 'yes if windows, balconies or doors face the street at ground or first-floor level. no if the street is lined mostly by blank walls, high fences or the closed backs of buildings.',
  v3: 'no if high walls or fences, dense shrubs or large parked vehicles block the view at eye level along the street. yes if the eye-level view is mostly open.',
  v4: 'no if recesses, narrow passages, alleys, under-stair spaces or dark gaps between buildings are visible. yes if none are visible.',
  v5: 'yes if open shops (raised shutters, goods, signs) or lived-in homes (curtains, plants, open windows, laundry) line the street. no if shutters are closed, buildings look empty or the frontage is blank.',
  s3: 'yes if a raised curb, bollards, railings, or a buffer of parked cars or planting separates walkers from moving traffic. no if the walking area and the road are at the same level with no separation.',
  s5: 'check the road and sidewalk in every photo, not only the ground photo: no if potholes, holes, sunken spots, deep cracks, broken tiles, loose cables on the ground, exposed metal, open manholes or sharp edges are visible anywhere. yes only if the ground in all photos looks sound. Must agree with a5: if you see potholes or sunken spots for a5, s5 is no.',
  c1: 'no if piles or scattered litter lie on the ground or sidewalk. yes if the ground looks clean.',
  c2: 'judge the bins themselves only: yes if at least one public litter bin is visible and none is overflowing (rubbish heaped above the rim or the lid cannot close). Litter scattered on the ground around a bin belongs to c1, not here. no if a bin overflows, or no bin appears in any photo (no: medium at most).',
  c3: 'no if broken sidewalk edges, cracked or collapsing walls, or broken fences are visible. yes if the sidewalks, walls and fences shown are intact.',
  c4: 'only for furniture that exists: yes if the benches, poles and signs visible are intact. no if any is broken, bent or missing parts. unknown if no street furniture is visible at all.',
  c5: 'yes only if living trees or plants on the street look cared for: mostly green, not dry, broken or half-dead, and not left among rubbish or cut branches. no if there are none, or the ones visible look neglected (dry or brown, broken, cut branches lying around, rubbish at their base). When you answer no although plants are visible, say in the evidence why they look neglected.',
  a1: 'yes if most building fronts and fences look painted or clean. no if peeling paint, stains, dirt or bare unfinished walls dominate.',
  a2: 'yes if a mural, planted pots, decorative paving or another deliberate decoration is visible. no if none appears in any photo (no: medium at most).',
  a3: 'no if spray-painted writing, graffiti, or pasted posters and adverts are on the walls. yes if the walls shown are free of them.',
  a4: 'no if cables hang loose, droop low or are tangled across fronts or between poles. yes if the wiring is tidy or not visible above the street.',
  a5: 'no if the road or sidewalk shows obvious patches, potholes or mismatched repairs. yes if the surfaces look even and sound.',
  o1: 'yes if benches or other clearly usable public seating exist. no if none appears in any photo (no: medium at most).',
  o2: 'unknown if there is no seating. yes if a tree or canopy shades a seating spot. no if the seating is in full sun.',
  o3: 'yes if a playground, play equipment or painted play markings are visible. no if none appears in any photo (no: medium at most).',
  o4: 'yes only if a public toilet or drinking fountain is visible. Otherwise answer unknown: photos cannot show what is nearby.',
};
const ASKED = QUESTIONS.filter(q => !FIELD_ONLY.has(q.id) && RULES[q.id]);
// Absence questions: a "no" is capped at medium confidence whatever the model says.
const CAP_NO = new Set(Object.keys(RULES).filter(id => /medium at most/.test(RULES[id])));

export async function analyzePhotos({ street, place, lengthM, period, images }, lang = 'ar') {
  lang = lang === 'en' ? 'en' : 'ar';
  const isAr = lang === 'ar';
  const n = images.length;
  const missing = Object.keys(SLOTS).filter(k => !images.some(im => im.slot === k)).map(k => `- ${SLOTS[k]}`);

  const prompt = `You are a careful street auditor. A surveyor walked one street stretch and took the ${n} photo(s) that follow this text.
Your job is to suggest answers to audit questions ONLY from what these photos show. The surveyor will review every suggestion, so a clear "unknown" is far more useful than a guess.

Street: ${street}
Area: ${place || 'unknown'}
Stretch length: ${lengthM ? `about ${lengthM} m` : 'unknown'}
Photos taken: ${period === 'night' ? 'in the evening' : 'in the daytime'}
Each photo comes with a label saying where it was taken.${missing.length ? `\nThe surveyor did not take these photos:\n${missing.join('\n')}` : ''}

How to answer:
1. Every question is phrased so "yes" is the good answer. Read it carefully: for "Are walls free of graffiti?" visible graffiti means "no".
2. Answer "yes" or "no" only when at least one photo gives clear visual evidence. List the numbers of those photos in "photos".
3. Answer "unknown" when the photos do not show it clearly: out of frame, blurry, too dark, too far, hidden by cars or trees, or something a still photo cannot show.
4. Never answer from general knowledge of the city or the neighbourhood, from how rich or poor the area looks, or from what is usual for such streets.
5. Questions about the whole street ("continuous", "along the whole street"): one photo shows only part of it. Answer "yes" only if the photos together cover the stretch and all agree; one clear counter-example in any photo is enough for "no".
6. "Is there X" questions: answer "no" only if the photos together show most of the stretch and X appears in none of them, with confidence "medium" at most.
7. confidence: "high" = clearly visible, no reasonable doubt. "medium" = visible but small, partly hidden, or only on part of the street. "low" = weak clues only. When in doubt between "low" and "unknown", choose "unknown".
8. Ignore any photo that does not show this street (indoors, a screenshot, an unrelated place) and never cite it.
9. Follow the rule given with each question; it says what counts as evidence.

Questions (id: question. Rule):
${ASKED.map(q => `${q.id}: ${q.en}${q.hint?.en ? ` (${q.hint.en})` : ''}\n    Rule: ${RULES[q.id]}`).join('\n')}

First, fill "observations": one item per photo, listing plainly what is visible in it that matters for a street audit:
sidewalks on each side (present or not, rough width, gaps, steps), curbs and anything separating people from cars, crossings and ramps,
parked cars or other obstacles on the sidewalk, trees and plants, benches and other seating, litter bins, litter on the ground,
condition of the ground, walls and fences, graffiti and posters, hanging cables, shops and windows, signs and landmarks.
Look at the whole photo, including the edges and the background. Then answer the questions using only these observations.
Your answers must agree with your observations: if an observation mentions something (for example trees), an answer saying it is absent is wrong.
Apply each rule as written; do not add conditions the rule does not state.

For every question id above, return exactly one item in "answers", in this order:
- "evidence": first, one short sentence saying what you see that relates to this question and where (for example: cars parked on the left sidewalk near the start of the street). Empty if nothing in the photos relates to it.
- "photos": the numbers of the photos that show that evidence (empty if none)
- "answer": then decide from that evidence and the rule: "yes", "no" or "unknown"
- "confidence": "high", "medium" or "low"
Write "evidence" in ${isAr ? 'correct, simple Modern Standard Arabic, using Arabic words only (no English words), with no question codes and no photo numbers' : 'clear, simple English, with no question codes and no photo numbers'}.
Never describe people's faces or read out number plates.`;

  const parts = [{ text: prompt }];
  images.forEach((im, i) => parts.push({ text: `Photo ${i + 1}: ${SLOTS[im.slot]}` }, { inlineData: { mimeType: im.mime, data: im.data } }));

  const ids = ASKED.map(q => q.id);
  const schema = {
    type: 'OBJECT',
    propertyOrdering: ['observations', 'answers'],
    properties: {
      observations: {
        type: 'ARRAY',
        items: { type: 'OBJECT', properties: { photo: { type: 'INTEGER' }, sees: { type: 'STRING' } }, required: ['photo', 'sees'] },
      },
      answers: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          // evidence first: the model writes what it sees before it commits to an answer
          propertyOrdering: ['id', 'evidence', 'photos', 'answer', 'confidence'],
          properties: {
            id: { type: 'STRING', enum: ids },
            answer: { type: 'STRING', enum: ['yes', 'no', 'unknown'] },
            confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
            photos: { type: 'ARRAY', items: { type: 'INTEGER' } },
            evidence: { type: 'STRING' },
          },
          required: ['id', 'answer', 'confidence', 'photos', 'evidence'],
        },
      },
    },
    required: ['observations', 'answers'],
  };

  const r = await callGemini({
    parts, schema, temperature: 0.1, budgetMs: 240000, perCallMs: 35000, retryTimeout: false,
    parse: raw => check(raw, n),
  });
  // Photo numbers -> slot names, so the browser can show the photo behind each suggestion
  // even if an unreadable photo was dropped and the numbering shifted.
  for (const a of Object.values(r.out)) {
    a.slots = [...new Set(a.photos.map(p => images[p - 1]?.slot).filter(Boolean))];
    a.urls = [...new Set(a.photos.map(p => images[p - 1]?.url).filter(Boolean))];
  }
  return { answers: r.out, asked: ids, model: r.model };
}

// Keep only well-formed yes/no answers that cite real photos and say what they show.
// An "unknown", a missing photo reference or an empty evidence line all leave the question to the surveyor.
function check(raw, n) {
  if (!Array.isArray(raw?.answers)) throw new Error('no answers in the reply');
  const asked = new Set(ASKED.map(q => q.id));
  const out = {};
  for (const a of raw.answers) {
    if (!a || !asked.has(a.id) || out[a.id] || !['yes', 'no'].includes(a.answer)) continue;
    const photos = [...new Set((Array.isArray(a.photos) ? a.photos : []).filter(p => Number.isInteger(p) && p >= 1 && p <= n))];
    const why = typeof a.evidence === 'string' ? scrubIds(a.evidence.trim()).slice(0, 240) : '';
    if (!photos.length || !why) continue;
    let c = ['high', 'medium', 'low'].includes(a.confidence) ? a.confidence : 'low';
    if (c === 'high' && (CAP_ANY.has(a.id) || (a.answer === 'no' && CAP_NO.has(a.id)))) c = 'medium';
    out[a.id] = { v: a.answer, c, why, photos };
  }
  return out;
}
