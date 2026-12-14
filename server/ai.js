// Recommendations: Gemini when GEMINI_API_KEY is set, otherwise (or if Gemini fails) a local rule-based library.
//
// Result shape (both sources):
//   summary        one sentence: the street's main problem
//   interventions  [{ title, action, fixes: [question ids], cost: very_low|low, timeframe, success }]
//   partners       [{ name, role }]
//   advice         follow-up advice for the surveyor (e.g. repeat lighting questions after sunset)
import { SECTIONS, QUESTIONS } from '../public/js/questions.js';

// One model, or several separated by commas: tried in order when one is busy or unavailable.
const DEFAULT_MODELS = 'gemini-3.8-flash,gemini-3.5-flash,gemini-flash-latest,gemini-3.1-flash-lite';
const MODELS = () => (process.env.GEMINI_MODEL || DEFAULT_MODELS).split(',').map(s => s.trim()).filter(Boolean);
// "low" = shorter thinking, faster answers. "default" = the model decides.
const THINKING = () => (process.env.GEMINI_THINKING || 'low').trim();
export const aiEnabled = () => Boolean(process.env.GEMINI_API_KEY);

const LIGHTING = ['s1', 's2'];

const PARTNERS = {
  municipality: { ar: ['البلدية / أمانة المدينة', 'الصيانة، الدهان، الأرصفة، الحاويات واللوحات.'],
                  en: ['Municipality', 'Maintenance, painting, sidewalks, bins and signs.'] },
  traffic:      { ar: ['إدارة السير', 'المطبات، ممرات المشاة وتنظيم الاصطفاف.'],
                  en: ['Traffic department', 'Speed humps, crossings and parking control.'] },
  electric:     { ar: ['شركة الكهرباء', 'إصلاح الإنارة وترتيب الأسلاك.'],
                  en: ['Electricity company', 'Repairing lights and tidying cables.'] },
  shops:        { ar: ['أصحاب المحلات في الشارع', 'إخلاء الأرصفة وتبنّي أحواض الزراعة والإنارة الأمامية.'],
                  en: ['Shop owners on the street', 'Clearing sidewalks, adopting planters, frontage lighting.'] },
  community:    { ar: ['لجان الحي والمبادرات الشبابية', 'حملات النظافة، الدهان والجداريات التطوعية.'],
                  en: ['Neighbourhood committees & youth groups', 'Clean-ups, painting days and murals.'] },
  university:   { ar: ['كليات العمارة والتخطيط', 'تصميم التدخلات المؤقتة وقياس أثرها مع الطلبة.'],
                  en: ['Architecture & planning schools', 'Designing pilot interventions and measuring impact with students.'] },
};

export async function analyze(survey, lang = 'ar', opts = {}) {
  lang = lang === 'en' ? 'en' : 'ar';
  if (aiEnabled() && failures(survey).length) {
    try {
      const r = await gemini(survey, lang, opts);
      return { ...r, source: 'gemini', lang, at: Date.now() };
    } catch (e) {
      console.warn('[gemini] falling back to local rules:', e.message);
    }
  }
  return { ...local(survey, lang), source: 'local', lang, at: Date.now() };
}

function failures(survey) {
  const ss = survey.section_scores;
  return QUESTIONS
    .filter(q => survey.answers[q.id]?.v === 'no')
    .sort((a, b) => (ss[a.section] ?? 101) - (ss[b.section] ?? 101));
}
const lightingUnobserved = survey => LIGHTING.some(id => survey.answers[id]?.v === 'na' || !survey.answers[id]);

// Follow-up advice that doesn't need a model.
function defaultAdvice(survey, lang) {
  if (lightingUnobserved(survey)) {
    return lang === 'ar'
      ? 'أسئلة الإنارة لم تُلاحظ في هذا المسح؛ أعد الإجابة عنها بعد الغروب لتكتمل صورة الأمان في الشارع.'
      : 'The lighting questions were not observed; answer them again after sunset to complete the safety picture.';
  }
  return lang === 'ar'
    ? 'بعد تنفيذ التدخلات بأسبوعين إلى أربعة، أعد مسح الشارع نفسه وقارن النتيجة بهذا المسح.'
    : 'Two to four weeks after the interventions, survey the same street again and compare with this result.';
}

function local(survey, lang) {
  const failed = failures(survey);
  const interventions = [];
  const seen = new Set();
  for (const q of failed) {
    const [title, action] = q.fix[lang];
    if (seen.has(title)) continue;
    seen.add(title);
    interventions.push({
      title, action, fixes: [q.id], cost: 'low', timeframe: '',
      success: lang === 'ar' ? `عند إعادة المسح يصبح جواب «${q.ar}» نعم.` : `On a re-survey, “${q.en}” becomes yes.`,
    });
    if (interventions.length === 5) break;
  }

  const ss = survey.section_scores;
  const weakest = SECTIONS.filter(s => ss[s.id] != null).sort((a, b) => ss[a.id] - ss[b.id]).slice(0, 2);
  const partners = [...new Set(weakest.flatMap(s => s.partners))].slice(0, 4)
    .map(k => ({ name: PARTNERS[k][lang][0], role: PARTNERS[k][lang][1] }));

  const names = weakest.map(s => s.title[lang]).join(lang === 'ar' ? ' و' : ' and ');
  const summary = !interventions.length
    ? (lang === 'ar' ? 'لا توجد فجوات واضحة في الشارع؛ تكفي الصيانة الدورية.' : 'No clear gaps on this street; regular maintenance is enough.')
    : (lang === 'ar' ? `أكبر نقاط الضعف في الشارع: ${names}.` : `The street's weakest points: ${names}.`);

  return { summary, interventions, partners, advice: defaultAdvice(survey, lang) };
}

async function gemini(survey, lang, opts = {}) {
  const failed = failures(survey);
  const failedIds = failed.map(q => q.id);
  const unobserved = QUESTIONS.filter(q => survey.answers[q.id]?.v === 'na');
  const scores = SECTIONS.map(s => `- ${s.title.en}: ${survey.section_scores[s.id] ?? 'not enough answers to score'}${survey.section_scores[s.id] == null ? '' : '/100'}`).join('\n');
  const isAr = lang === 'ar';
  // Photos are sent only when the surveyor agreed (server.js decides); each has a label saying what it shows.
  const images = Array.isArray(survey.images) ? survey.images.slice(0, 8) : [];
  const photoRules = images.length ? `

Photos: ${images.length} photo(s) taken by the surveyor on this street follow this text, each with a label saying where it was taken or which failed item it was attached to.
Use them to make the plan specific to this street:
- Base each action on what is actually visible: name the exact place and object (for example "the cars parked on the right-hand sidewalk near the start of the street", "the broken tiles in front of the shops").
- Choose the measure that fits what you see (for example the real width of the sidewalk, where a crossing would make sense, which wall could take a mural).
- Mention only what you can clearly see. Never guess about things outside the photos, and never describe people, faces or number plates.
- The surveyor's answers are authoritative. If a photo seems to contradict an answer, follow the answer and do not comment on the difference.
- Never mention the photos in the text at all (no "as shown in the photo", no photo numbers); describe the place on the street instead, as if you had walked it.` : '';

  const prompt = `You are an urban designer advising a small municipal field team on tactical urbanism.

A street was audited with a yes/no observation tool (8 criteria, 41 questions; "yes" is always the good answer; "not observed" answers do not count).
Street: ${survey.street}
Location: ${survey.place || 'unknown'}
Surveyed stretch: ${survey.length_m ? survey.length_m + ' m' : 'unknown length'}
Survey time: ${survey.period === 'night' ? 'evening' : 'daytime'}
Overall: ${survey.score ?? 'n/a'}/100 (below 40 = high priority, 40-69 = needs improvement, 70+ = good)

Criterion scores:
${scores}

Failed items (id — question):
${failed.map(q => `- ${q.id} — ${q.en}`).join('\n')}

Items that could not be observed:
${unobserved.length ? unobserved.map(q => `- ${q.id} — ${q.en}`).join('\n') : '- none'}

Surveyor notes: ${survey.notes || 'none'}${photoRules}

Write the plan as JSON:
1. "summary": ONE sentence naming the street's main problem in plain words. No numbers or scores — they are already on screen.
2. "interventions": 3 to 5 items, most important first (pedestrian safety first, then everyday use).
   - Each item is ONE concrete action. Never bundle several different actions into one item. Say what to do and where on the street; use the surveyor notes${images.length ? ' and the photos' : ''} when relevant.
   - "fixes": the ids of the failed items this action addresses, taken only from the failed list above.
   - Only quick, light, temporary and cheap measures: paint, planters, flexible bollards, signage, solar lights, prefab ramps or humps, clean-ups, volunteer days, agreements with shop owners. No construction works, no new buildings, no expensive systems. "cost" is "very_low" or "low".
   - "timeframe": a short realistic duration to carry it out.
   - "success": one observable sign, checkable on a later visit or re-survey, that shows the action worked (for example: "no cars parked on the sidewalk on three different visits"). Never mention money or prices anywhere.
3. "partners": 2 to 4 bodies that could help, each with one short line on how. Always describe the type of body; add the exact name of an organisation only when you are sure it exists in this city (for example Greater Amman Municipality in Amman). Never invent department or office names.
4. "advice": one or two sentences of practical follow-up advice for the surveyor.${unobserved.some(q => LIGHTING.includes(q.id)) ? ' The lighting items could not be observed: tell them to repeat those questions after sunset.' : ' Suggest when to re-survey the street to measure the effect of the interventions.'}

Write every text field in ${isAr ? 'correct, simple Modern Standard Arabic. Re-read each sentence for spelling, grammar and word choice before answering (for example: "خالٍ" not "خالي" after a noun, "مفصولون" not "مفصلون", "الألعاب المرسومة" for painted games, "دون الحاجة إلى الشراء").' : 'clear, simple English.'}
Item ids (like w3 or s1) belong only in "fixes" — never write them inside any text.
${isAr ? "Use Arabic words only: no English words inside the Arabic text (proper names are fine)." : ""}
Keep titles under 6 words and each action to one or two sentences.`;

  const schema = {
    type: 'OBJECT',
    properties: {
      summary: { type: 'STRING' },
      interventions: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            action: { type: 'STRING' },
            fixes: { type: 'ARRAY', items: { type: 'STRING', enum: failedIds } },
            cost: { type: 'STRING', enum: ['very_low', 'low'] },
            timeframe: { type: 'STRING' },
            success: { type: 'STRING' },
          },
          required: ['title', 'action', 'fixes', 'cost', 'timeframe', 'success'],
        },
      },
      partners: {
        type: 'ARRAY',
        items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, role: { type: 'STRING' } }, required: ['name', 'role'] },
      },
      advice: { type: 'STRING' },
    },
    required: ['summary', 'interventions', 'partners', 'advice'],
  };

  const parts = [{ text: prompt }];
  if (images.length) images.forEach((im, i) => parts.push({ text: `Photo ${i + 1}: ${im.label}` }, { inlineData: { mimeType: im.mime, data: im.data } }));
  const r = await callGemini({
    parts, schema, temperature: 0.4, thinking: opts.thinking, models: opts.models,
    budgetMs: images.length ? 120000 : 60000, perCallMs: images.length ? 45000 : 30000, retryTimeout: !images.length,
    parse: raw => clean(raw, failedIds),
  });
  const out = r.out;
  out.model = r.model;
  out.thinking = r.thinking;
  if (images.length) out.photos = images.length;
  if (!out.advice) out.advice = defaultAdvice(survey, lang);
  return out;
}

// One structured call to Gemini, shared by the recommendations and the photo analysis (vision.js).
// Tries each model in turn. A busy model (429/5xx/timeout) gets one quick retry before moving on;
// a model that doesn't exist for this key (404) is skipped; a rejected thinking setting (400) is retried without it.
// `parse` turns the model's JSON into the result and may throw to reject an unusable answer (then the next model is tried).
// retryTimeout: give a model that timed out a second try (off for photo calls: a slow model would use up the whole budget).
export async function callGemini({ parts, schema, parse, temperature = 0.4, thinking: think, models: list, budgetMs = 60000, perCallMs = 30000, retryTimeout = true }) {
  const thinking = think || THINKING();
  const thinkingConfig = model => thinking === 'default' ? null
    : /2\.5/.test(model) ? { thinkingBudget: 1024 } : { thinkingLevel: 'low' };
  const bodyFor = (model, withThinking) => JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature, responseMimeType: 'application/json', responseSchema: schema,
      ...(withThinking && thinkingConfig(model) ? { thinkingConfig: thinkingConfig(model) } : {}),
    },
  });

  const deadline = Date.now() + budgetMs;
  const models = list || MODELS();
  let lastErr;
  for (const model of models) {
    let withThinking = true;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Date.now() > deadline) throw lastErr || new Error('no model answered in time');
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
          body: bodyFor(model, withThinking),
          // the last model in the list may use all the time that is left
          signal: AbortSignal.timeout(Math.max(5000, model === models.at(-1) ? deadline - Date.now() : Math.min(perCallMs, deadline - Date.now()))),
        });
        if (!res.ok) {
          lastErr = new Error(`${model} HTTP ${res.status}`);
          if (res.status === 401 || res.status === 403) throw lastErr; // bad key: no point trying other models
          if (res.status === 400 && withThinking && thinkingConfig(model)) { withThinking = false; continue; }
          if (res.status === 429 || res.status >= 500) { if (attempt >= 1) break; await new Promise(r => setTimeout(r, 1500)); continue; }
          break; // 404 / other 400: next model
        }
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('') || '';
        return { out: parse(JSON.parse(text)), model: data.modelVersion || model, thinking: withThinking ? thinking : 'default' };
      } catch (e) {
        if (/HTTP 40[13]/.test(e.message)) throw e;
        lastErr = e;
        if (e.name === 'TimeoutError' && retryTimeout && attempt < 1) continue;
        break;
      }
    }
  }
  throw lastErr || new Error('no model answered');
}

// Text fields should never show question codes such as "s1": drop "(… s1 و s2)" groups and stray codes.
const ID_GROUP = /\s*\([^()]*(?<![A-Za-z])[wplvscao][1-6](?!\d)[^()]*\)/g;
const ID_ANY = /\s*(?<![A-Za-z])[wplvscao][1-6](?!\d)/g;
export const scrubIds = t => t.replace(ID_GROUP, '').replace(ID_ANY, '').replace(/\s{2,}/g, ' ').trim();

// Keep only well-formed items that point at questions that really failed.
function clean(raw, failedIds) {
  const ok = new Set(failedIds);
  const str = v => (typeof v === 'string' ? scrubIds(v.trim()) : '');
  const interventions = (Array.isArray(raw.interventions) ? raw.interventions : [])
    .map(i => ({
      title: str(i.title), action: str(i.action),
      fixes: [...new Set((Array.isArray(i.fixes) ? i.fixes : []).filter(id => ok.has(id)))],
      cost: i.cost === 'very_low' ? 'very_low' : 'low',
      timeframe: str(i.timeframe), success: str(i.success),
    }))
    .filter(i => i.title && i.action && i.fixes.length)
    .slice(0, 5);
  if (!interventions.length) throw new Error('no usable interventions in the answer');
  return {
    summary: str(raw.summary),
    interventions,
    partners: (Array.isArray(raw.partners) ? raw.partners : []).slice(0, 4).map(p => ({ name: str(p.name), role: str(p.role) })).filter(p => p.name),
    advice: str(raw.advice),
  };
}
