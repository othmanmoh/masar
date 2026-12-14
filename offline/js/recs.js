// Tactical recommendations computed on the device (same rules as the server version's built-in library).
import { SECTIONS, QUESTIONS, band } from './questions.js';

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

export function recommend(survey, lang = 'ar') {
  lang = lang === 'en' ? 'en' : 'ar';
  const ss = survey.sections;
  const failed = QUESTIONS
    .filter(q => survey.answers[q.id]?.v === 'no')
    .sort((a, b) => (ss[a.section] ?? 101) - (ss[b.section] ?? 101));

  const interventions = [];
  const seen = new Set();
  for (const q of failed) {
    const [title, action] = q.fix[lang];
    if (seen.has(title)) continue;
    seen.add(title);
    interventions.push({ title, action, addresses: q[lang], cost: 'low' });
    if (interventions.length === 5) break;
  }

  const weakest = SECTIONS.filter(s => ss[s.id] != null).sort((a, b) => ss[a.id] - ss[b.id]).slice(0, 2);
  const partners = [...new Set(weakest.flatMap(s => s.partners))].slice(0, 4)
    .map(k => ({ name: PARTNERS[k][lang][0], role: PARTNERS[k][lang][1] }));

  const b = band(survey.score);
  const names = weakest.map(s => s.title[lang]).join(lang === 'ar' ? ' و' : ' and ');
  let summary;
  if (!interventions.length) {
    summary = lang === 'ar' ? 'لا توجد فجوات واضحة. يكفي الحفاظ على الوضع الحالي بصيانة دورية.'
                            : 'No clear gaps. Regular maintenance is enough to keep it this way.';
  } else if (lang === 'ar') {
    summary = (b === 'high' ? 'الشارع أولوية عالية للتدخل.' : b === 'improve' ? 'الشارع يحتاج تحسيناً.' : 'الشارع بحالة جيدة عموماً.')
      + ` أضعف المعايير: ${names}. ابدأ بالتدخلات التالية لأنها سريعة وقليلة التكلفة.`;
  } else {
    summary = (b === 'high' ? 'This street is a high priority.' : b === 'improve' ? 'This street needs improvement.' : 'The street is in fairly good shape.')
      + ` Weakest criteria: ${names}. Start with the steps below — they are quick and low-cost.`;
  }
  return { summary, interventions, partners };
}
