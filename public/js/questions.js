// Survey model — shared by the browser and the server.
// Criteria and questions come from the "Public Space Survey" field tool.
// Every question is phrased so that "yes" is the good answer.
// "na" (cannot be observed) is excluded from the score.
//
// q fields: id, ar, en, hint{ar,en}?, photo (asks for an optional photo),
//           evening (best answered after sunset),
//           fix: local fallback intervention { ar:[title, action], en:[title, action] }

export const SECTIONS = [
  {
    id: 'walk', icon: 'walk',
    title: { ar: 'قابلية المشي', en: 'Walkability' },
    partners: ['municipality', 'shops', 'traffic'],
    questions: [
      { id: 'w1', photo: true,
        ar: 'هل يوجد رصيف متصل على جانب واحد على الأقل من الشارع؟',
        en: 'Is there a continuous sidewalk on at least one side of the street?',
        hint: { ar: 'متصل = بلا انقطاع أو درجات أو حفر على امتداد الشارع', en: 'Continuous = no gaps, steps or holes along the street' },
        fix: { ar: ['مسار مشاة مدهون', 'رسم مسار مشاة بعرض 1.5م على حافة الشارع بالدهان وحمايته بأعمدة مرنة أو أحواض زراعة.'],
               en: ['Painted walking lane', 'Paint a 1.5 m pedestrian lane along the street edge and protect it with flexible posts or planters.'] } },
      { id: 'w2',
        ar: 'هل عرض الرصيف يكفي لمرور شخصين جنباً إلى جنب؟',
        en: 'Is the sidewalk wide enough for two people side by side?',
        hint: { ar: 'حوالي 1.5 متر أو أكثر، أي تقريباً طول ذراعيك ممدودتين', en: 'About 1.5 m or more — roughly your arm span' },
        fix: { ar: ['توسيع الرصيف مؤقتاً', 'اقتطاع جزء من مسرب الاصطفاف بالدهان والأحواض لتوسيع ممر المشاة في أضيق النقاط.'],
               en: ['Temporary sidewalk widening', 'Reclaim part of the parking lane with paint and planters at the narrowest points.'] } },
      { id: 'w3', photo: true,
        ar: 'هل الرصيف خالٍ من العوائق (سيارات متوقفة، حاويات، بسطات، أعمدة)؟',
        en: 'Is the sidewalk free of obstacles (parked cars, bins, stalls, poles)?',
        fix: { ar: ['تحرير الرصيف', 'اتفاق مع أصحاب المحلات على إخلاء الرصيف، ووضع أحواض أو أعمدة قصيرة تمنع صعود السيارات.'],
               en: ['Clear the sidewalk', 'Agree with shop owners to keep the sidewalk clear and add planters or short bollards to stop cars mounting it.'] } },
      { id: 'w4', photo: true,
        ar: 'هل توجد نقطة عبور واضحة أو منحدر عند تقاطع الرصيف مع الطريق؟',
        en: 'Is there a clear crossing point or ramp where the sidewalk meets the road?',
        fix: { ar: ['ممر عبور ومنحدر', 'دهان ممر مشاة واضح عند التقاطع وتركيب منحدر جاهز (مطاطي أو خرساني صغير) على حافة الرصيف.'],
               en: ['Crossing and ramp', 'Paint a clear crosswalk at the junction and fit a prefabricated curb ramp (rubber or small precast).'] } },
      { id: 'w5',
        ar: 'هل يمكن دفع عربة طفل على الرصيف دون النزول إلى الشارع؟',
        en: 'Can you push a stroller along the sidewalk without stepping into the road?',
        hint: { ar: 'امشِ المسار من أوله إلى آخره وتخيّل عربة أمامك', en: 'Walk the whole route imagining a stroller in front of you' },
        fix: { ar: ['معالجة نقاط الانقطاع', 'تحديد النقاط التي تجبر المشاة على النزول وتسويتها بخرسانة سريعة أو منحدرات صغيرة.'],
               en: ['Fix the break points', 'Map the spots that force people into the road and level them with quick-set concrete or small ramps.'] } },
    ],
  },
  {
    id: 'public', icon: 'door',
    title: { ar: 'درجة العمومية', en: 'Publicness' },
    partners: ['municipality', 'community', 'shops'],
    questions: [
      { id: 'p1',
        ar: 'هل يستطيع أي شخص دخول المكان دون دفع أو إذن؟',
        en: 'Can anyone enter the space without paying or asking permission?',
        fix: { ar: ['فتح المكان للجميع', 'التنسيق مع الجهة المالكة لإزالة شروط الدخول أو تحديد ساعات مفتوحة للعامة.'],
               en: ['Open it to everyone', 'Work with the owner to drop entry conditions or set public opening hours.'] } },
      { id: 'p2',
        ar: 'هل المكان خالٍ من البوابات أو الأسوار أو اللافتات التي تمنع الدخول؟',
        en: 'Is the space free of gates, fences or signs that block entry?',
        fix: { ar: ['إزالة الحواجز غير الضرورية', 'إزالة اللافتات المانعة وفتح جزء من السياج كمدخل للمشاة.'],
               en: ['Remove needless barriers', 'Take down “no entry” signs and open a section of fence as a pedestrian entrance.'] } },
      { id: 'p3',
        ar: 'هل يوجد مكان للجلوس دون الحاجة لشراء شيء؟',
        en: 'Is there somewhere to sit without having to buy anything?',
        hint: { ar: 'مقعد أو درج أو حافة للجلوس وليست تابعة لمحل', en: 'A bench, step or ledge not belonging to a shop' },
        fix: { ar: ['جلسات عامة بسيطة', 'وضع مقاعد خشبية أو حواف جلوس من الطوب أو المنصات المعاد تدويرها في نقطة مظللة.'],
               en: ['Simple public seating', 'Place wooden benches or seating ledges from blocks or recycled pallets in a shaded spot.'] } },
      { id: 'p4',
        ar: 'هل المكان غير مسيطَر عليه باستخدام تجاري (بسطات، سيارات معروضة، ورش)؟',
        en: 'Is the space free from commercial takeover (stalls, cars for sale, workshops)?',
        fix: { ar: ['تنظيم الاستخدام التجاري', 'تحديد مساحات واضحة بالدهان للبسطات وإبقاء ممر المشاة حراً، بالتنسيق مع البلدية.'],
               en: ['Organise commercial use', 'Mark clear zones for stalls with paint and keep the walkway free, with the municipality.'] } },
      { id: 'p5',
        ar: 'هل شوهد في المكان رجال ونساء وأطفال أثناء المسح؟',
        en: 'Did you see men, women and children in the space during the survey?',
        hint: { ar: 'قف 10 دقائق وسجّل من يمر ومن يبقى', en: 'Stand for 10 minutes and note who passes and who stays' },
        fix: { ar: ['نشاط مجتمعي تجريبي', 'تنظيم فعالية صغيرة (سوق صباحي، يوم لعب للأطفال) لاختبار من يستخدم المكان وماذا ينقصه.'],
               en: ['Pilot community event', 'Run a small event (morning market, kids’ play day) to see who uses the space and what is missing.'] } },
    ],
  },
  {
    id: 'legible', icon: 'sign',
    title: { ar: 'وضوح المكان', en: 'Legibility' },
    partners: ['municipality', 'community'],
    questions: [
      { id: 'l1', photo: true,
        ar: 'هل اسم الشارع أو الحي مكتوب بشكل ظاهر؟',
        en: 'Is the street or neighbourhood name clearly displayed?',
        fix: { ar: ['لوحات أسماء', 'تركيب لوحات بسيطة باسم الشارع عند البداية والنهاية والتقاطعات.'],
               en: ['Name signs', 'Install simple street-name signs at both ends and at junctions.'] } },
      { id: 'l2',
        ar: 'هل بداية الشارع ونهايته واضحتان لمن يراه لأول مرة؟',
        en: 'Are the start and end of the street clear to a first-time visitor?',
        fix: { ar: ['علامات بداية ونهاية', 'تمييز طرفي الشارع بدهان أرضي أو أحواض زراعة أو بوابة رمزية خفيفة.'],
               en: ['Mark the ends', 'Mark both ends with ground paint, planters or a light symbolic gateway.'] } },
      { id: 'l3',
        ar: 'هل توجد معالم مميزة تساعد على التوجّه (مسجد، محل معروف، جدارية)؟',
        en: 'Are there landmarks that help orientation (mosque, known shop, mural)?',
        fix: { ar: ['معلم بصري', 'رسم جدارية مع شباب الحي على جدار بارز لتكون نقطة تعارف.'],
               en: ['Visual landmark', 'Paint a mural with local youth on a prominent wall to act as a reference point.'] } },
      { id: 'l4',
        ar: 'هل مسار الحركة واضح بلا تفرعات أو زوايا مربكة؟',
        en: 'Is the walking route clear, without confusing branches or corners?',
        fix: { ar: ['إرشاد المسار', 'خط أو أسهم مدهونة على الأرض توضح المسار الرئيسي عند التفرعات.'],
               en: ['Wayfinding line', 'A painted line or arrows on the ground showing the main route at branches.'] } },
      { id: 'l5',
        ar: 'هل يُفهم استخدام الأجزاء المختلفة (جلوس، لعب، عبور) من النظرة الأولى؟',
        en: 'Is it obvious at a glance what each part is for (sitting, play, passing)?',
        fix: { ar: ['تقسيم بالألوان', 'استخدام ألوان أرضية مختلفة لكل استخدام: جلوس، لعب، عبور.'],
               en: ['Colour zoning', 'Use different ground colours for each use: sitting, play, passing.'] } },
    ],
  },
  {
    id: 'visible', icon: 'eye',
    title: { ar: 'الرؤية والإشراف', en: 'Visibility' },
    partners: ['municipality', 'community', 'shops'],
    questions: [
      { id: 'v1',
        ar: 'هل يمكن رؤية كامل الشارع من أحد طرفيه؟',
        en: 'Can you see the whole street from one end?',
        fix: { ar: ['فتح خطوط النظر', 'إزالة أو نقل العناصر التي تقطع امتداد النظر على طول الشارع.'],
               en: ['Open sightlines', 'Remove or relocate items that cut the view along the street.'] } },
      { id: 'v2',
        ar: 'هل تطل على الشارع نوافذ أو شرفات أو أبواب مفتوحة؟',
        en: 'Do windows, balconies or open doors overlook the street?',
        hint: { ar: 'ما يسمى «عيون على الشارع»', en: 'So-called “eyes on the street”' },
        fix: { ar: ['تفعيل الواجهات', 'تشجيع المحلات على فتح الواجهات وإزالة الستائر المعدنية المغلقة نهاراً.'],
               en: ['Activate frontages', 'Encourage shops to open up frontages and lift closed shutters during the day.'] } },
      { id: 'v3',
        ar: 'هل الأسوار والشجيرات والسيارات لا تحجب الرؤية عند مستوى النظر؟',
        en: 'Do fences, shrubs and cars leave the view clear at eye level?',
        hint: { ar: 'مستوى النظر حوالي 1.5 متر', en: 'Eye level is about 1.5 m' },
        fix: { ar: ['تقليم وخفض', 'تقليم الشجيرات إلى ارتفاع أقل من متر ومنع الاصطفاف قرب الزوايا.'],
               en: ['Trim and lower', 'Trim shrubs below 1 m and stop parking near corners.'] } },
      { id: 'v4', photo: true,
        ar: 'هل المكان خالٍ من زوايا مخفية أو ممرات ضيقة يصعب رؤيتها من الشارع؟',
        en: 'Is the space free of hidden corners or narrow passages hard to see from the street?',
        fix: { ar: ['معالجة الزوايا المخفية', 'إضاءة الزاوية بوحدة شمسية وتركيب مرآة محدبة أو إغلاق الممر غير المستخدم.'],
               en: ['Treat hidden corners', 'Light the corner with a solar unit, add a convex mirror, or close the unused passage.'] } },
      { id: 'v5',
        ar: 'هل توجد محلات أو بيوت نشطة تضمن وجود أشخاص على الشارع في أوقات مختلفة؟',
        en: 'Are there active shops or homes that keep people on the street at different times?',
        fix: { ar: ['نشاط في الأوقات الهادئة', 'تشجيع كشك أو نشاط صغير يعمل في الأوقات التي يخلو فيها الشارع.'],
               en: ['Activity at quiet times', 'Encourage a kiosk or small activity during the hours when the street is empty.'] } },
    ],
  },
  {
    id: 'safety', icon: 'shield',
    title: { ar: 'الأمان', en: 'Safety' },
    partners: ['municipality', 'traffic', 'electric'],
    questions: [
      { id: 's1', evening: true,
        ar: 'هل الإضاءة تعمل على كامل طول الشارع؟',
        en: 'Does the lighting work along the whole street?',
        hint: { ar: 'يُفضّل التحقق بعد الغروب. عدّ الأعمدة التي لا تضيء', en: 'Best checked after sunset. Count the poles that are off' },
        fix: { ar: ['إصلاح الإنارة', 'رفع بلاغ بأرقام الأعمدة المعطلة لشركة الكهرباء/البلدية ومتابعته.'],
               en: ['Repair the lighting', 'Report the numbers of the broken poles to the utility / municipality and follow up.'] } },
      { id: 's2', evening: true,
        ar: 'هل المسافة بين الأعمدة المضيئة قصيرة بحيث لا تبقى مناطق مظلمة؟',
        en: 'Are lit poles close enough together to leave no dark patches?',
        fix: { ar: ['إنارة شمسية للنقاط المظلمة', 'تركيب وحدات إنارة شمسية منخفضة التكلفة في المناطق المظلمة بين الأعمدة.'],
               en: ['Solar lights for dark spots', 'Fit low-cost solar lights in the dark gaps between poles.'] } },
      { id: 's3', photo: true,
        ar: 'هل المشاة مفصولون عن السيارات (رصيف مرتفع أو حاجز أو مساحة آمنة)؟',
        en: 'Are pedestrians separated from cars (raised curb, barrier or buffer)?',
        fix: { ar: ['فصل المشاة', 'أعمدة مرنة أو أحواض زراعة على طول مسار المشاة لفصله عن السيارات.'],
               en: ['Separate pedestrians', 'Flexible posts or planters along the walking path to separate it from traffic.'] } },
      { id: 's4',
        ar: 'هل سرعة السيارات منخفضة أو توجد مطبات تبطئها؟',
        en: 'Is traffic slow, or are there humps that slow it down?',
        hint: { ar: 'راقب 5 سيارات تمر', en: 'Watch 5 cars go by' },
        fix: { ar: ['تهدئة السرعة', 'مطبات مطاطية مسبقة الصنع وتضييق بصري للمسرب بالدهان عند المدخل.'],
               en: ['Calm the traffic', 'Prefab rubber speed humps and a painted visual narrowing at the entrance.'] } },
      { id: 's5', photo: true,
        ar: 'هل الأرضية خالية من الحفر والأسلاك والحواف الحادة؟',
        en: 'Is the ground free of holes, loose cables and sharp edges?',
        fix: { ar: ['معالجة المخاطر الأرضية', 'ردم الحفر بخلطة سريعة وتغطية الأسلاك المكشوفة وتعليم الحواف بلون واضح.'],
               en: ['Fix ground hazards', 'Fill holes with quick mix, cover exposed cables and mark edges in a bright colour.'] } },
      { id: 's6',
        ar: 'هل لا يتجنب المارة جزءاً من الشارع بسبب تجمع أشخاص أو كلاب سائبة؟',
        en: 'Do passers-by use the whole street, without avoiding a part of it (groups, stray dogs)?',
        hint: { ar: 'الأمان الاجتماعي: راقب هل يغيّر المارة مسارهم', en: 'Social safety: watch whether people change their path' },
        fix: { ar: ['معالجة النقطة المتجنَّبة', 'إبلاغ الجهة المختصة بالكلاب السائبة، وتفعيل النقطة بإضاءة ونشاط مجتمعي.'],
               en: ['Treat the avoided spot', 'Report stray dogs to the authority and activate the spot with lighting and community use.'] } },
    ],
  },
  {
    id: 'care', icon: 'leaf',
    title: { ar: 'الرعاية', en: 'Care' },
    partners: ['municipality', 'community', 'shops'],
    questions: [
      { id: 'c1', photo: true,
        ar: 'هل الشارع خالٍ من تراكم النفايات على الأرض؟',
        en: 'Is the street free of litter build-up on the ground?',
        fix: { ar: ['حملة نظافة', 'حملة تنظيف تطوعية مع سكان الحي وجدولة مرور منتظم لعمال النظافة.'],
               en: ['Clean-up campaign', 'A volunteer clean-up with residents plus a regular cleaning schedule.'] } },
      { id: 'c2',
        ar: 'هل توجد حاويات نفايات وهي غير ممتلئة؟',
        en: 'Are there litter bins, and are they not overflowing?',
        fix: { ar: ['حاويات إضافية', 'إضافة حاويات صغيرة عند نقاط التجمع وطلب زيادة عدد مرات التفريغ.'],
               en: ['More bins', 'Add small bins at gathering points and request more frequent emptying.'] } },
      { id: 'c3', photo: true,
        ar: 'هل الأرصفة والجدران والأسوار غير مكسورة أو متضررة؟',
        en: 'Are sidewalks, walls and fences unbroken and undamaged?',
        fix: { ar: ['صيانة سريعة', 'إصلاح أسوأ ثلاث نقاط متضررة أولاً بمواد بسيطة بدل إعادة التأهيل الكاملة.'],
               en: ['Quick repairs', 'Repair the three worst damaged spots first with simple materials, not a full rebuild.'] } },
      { id: 'c4',
        ar: 'هل الأثاث الموجود (مقاعد، أعمدة، لافتات) سليم وغير مكسور؟',
        en: 'Is the existing furniture (benches, poles, signs) intact?',
        hint: { ar: 'إن لم يوجد أي أثاث اختر «لا يمكن الملاحظة»', en: 'If there is no furniture at all, choose “Can’t observe”' },
        fix: { ar: ['إصلاح الأثاث', 'إصلاح أو إزالة الأثاث المكسور؛ الأثاث المكسور أسوأ من غيابه.'],
               en: ['Fix the furniture', 'Repair or remove broken furniture — broken furniture is worse than none.'] } },
      { id: 'c5',
        ar: 'هل توجد نباتات أو أشجار حيّة ومعتنى بها؟',
        en: 'Are there living, cared-for plants or trees?',
        fix: { ar: ['زراعة بالتبني', 'أحواض زراعة يتبناها السكان أو المحلات المجاورة للسقاية والعناية.'],
               en: ['Adopt-a-planter', 'Planters adopted by residents or nearby shops for watering and care.'] } },
    ],
  },
  {
    id: 'aesthetic', icon: 'brush',
    title: { ar: 'الجانب الجمالي', en: 'Aesthetics' },
    partners: ['community', 'shops', 'municipality'],
    questions: [
      { id: 'a1', photo: true,
        ar: 'هل واجهات المباني والأسوار مدهونة أو بحالة نظيفة؟',
        en: 'Are building fronts and fences painted or clean?',
        fix: { ar: ['يوم دهان', 'يوم دهان تطوعي للأسوار والواجهات بلون موحد بسيط بمشاركة السكان.'],
               en: ['Painting day', 'A volunteer painting day for fences and fronts in one simple colour with residents.'] } },
      { id: 'a2',
        ar: 'هل يوجد عنصر جمالي واحد على الأقل (جدارية، نباتات، تنسيق)؟',
        en: 'Is there at least one aesthetic element (mural, plants, arrangement)?',
        fix: { ar: ['لمسة جمالية', 'جدارية صغيرة أو مجموعة أحواض ملونة في أكثر نقطة يمر بها الناس.'],
               en: ['A visual touch', 'A small mural or a group of coloured planters at the busiest point.'] } },
      { id: 'a3', photo: true,
        ar: 'هل الجدران خالية من الكتابات والإعلانات العشوائية؟',
        en: 'Are walls free of graffiti and fly-posting?',
        fix: { ar: ['لوحة إعلانات منظمة', 'إزالة الإعلانات وتخصيص لوحة إعلانات واحدة منظمة للحي.'],
               en: ['One notice board', 'Remove fly-posters and provide one organised notice board for the area.'] } },
      { id: 'a4', photo: true,
        ar: 'هل الأسلاك والكوابل مرتبة وغير متدلية؟',
        en: 'Are wires and cables tidy, not hanging loose?',
        fix: { ar: ['ترتيب الأسلاك', 'بلاغ لشركات الكهرباء والاتصالات لربط الأسلاك المتدلية وتجميعها.'],
               en: ['Tidy the cables', 'Report to the power and telecom companies to tie up and bundle loose cables.'] } },
      { id: 'a5',
        ar: 'هل أرضية الشارع والرصيف بحالة سليمة دون ترقيع واضح؟',
        en: 'Are the road and sidewalk surfaces sound, without obvious patching?',
        fix: { ar: ['توحيد السطح', 'إعادة تسوية المقاطع المرقعة الأكثر وضوحاً بنفس المادة واللون.'],
               en: ['Even out the surface', 'Re-level the most visible patched sections with matching material.'] } },
    ],
  },
  {
    id: 'social', icon: 'people',
    title: { ar: 'الحياة الاجتماعية', en: 'Social life' },
    partners: ['community', 'university', 'municipality'],
    questions: [
      { id: 'o1', photo: true,
        ar: 'هل توجد مقاعد أو أماكن جلوس؟',
        en: 'Are there benches or places to sit?',
        fix: { ar: ['مقاعد منبثقة', 'مقاعد بسيطة من مواد معاد تدويرها تُجرَّب لشهر ثم تُثبَّت في الأماكن الأكثر استخداماً.'],
               en: ['Pop-up benches', 'Simple benches from recycled materials, trialled for a month then fixed where used most.'] } },
      { id: 'o2',
        ar: 'هل يوجد ظل (أشجار أو مظلات) عند أماكن الجلوس؟',
        en: 'Is there shade (trees or canopies) at the seating areas?',
        fix: { ar: ['ظل خفيف', 'أشرعة تظليل قماشية أو عريشة خفيفة فوق أماكن الجلوس.'],
               en: ['Light shade', 'Fabric shade sails or a light pergola over the seating.'] } },
      { id: 'o3', photo: true,
        ar: 'هل توجد مساحة أو عنصر لعب للأطفال؟',
        en: 'Is there a space or element for children to play?',
        fix: { ar: ['لعب مرسوم', 'ألعاب أرضية مرسومة بالدهان (حجلة، متاهة) في زاوية آمنة بعيدة عن السيارات.'],
               en: ['Painted play', 'Painted ground games (hopscotch, maze) in a safe corner away from cars.'] } },
      { id: 'o4',
        ar: 'هل توجد دورة مياه عامة أو مياه شرب قريبة وصالحة للاستخدام؟',
        en: 'Is there a usable public toilet or drinking water nearby?',
        hint: { ar: 'قريبة = ضمن 200 متر مشياً', en: 'Nearby = within a 200 m walk' },
        fix: { ar: ['نقطة مياه', 'مبرد مياه شرب بالتعاون مع مسجد أو محل قريب يتكفل بصيانته.'],
               en: ['Water point', 'A drinking-water cooler hosted and maintained by a nearby mosque or shop.'] } },
      { id: 'o5',
        ar: 'هل شوهد أشخاص يجلسون أو يتحدثون أو يلعبون أثناء المسح؟',
        en: 'Did you see people sitting, talking or playing during the survey?',
        fix: { ar: ['تجربة استخدام', 'فعالية مسائية شهرية بسيطة لتعويد الناس على البقاء في الشارع.'],
               en: ['Trial use', 'A simple monthly evening event to get people used to staying on the street.'] } },
    ],
  },
];

export const QUESTIONS = SECTIONS.flatMap(s => s.questions.map(q => ({ ...q, section: s.id })));
export const QUESTION_IDS = new Set(QUESTIONS.map(q => q.id));

export const ROLES = ['leader', 'surveyor', 'engineer', 'planner', 'analyst', 'reviewer', 'volunteer'];
export const JOIN_ROLES = ROLES.filter(r => r !== 'leader');

// Criterion score = yes / (yes + no) × 100.  Overall = equal-weight average of the criteria that have a score.
// A criterion needs at least MIN_ANSWERED yes/no answers; with fewer it has no score ("not enough data")
// and is left out of the overall score, so one lone answer cannot stand for the whole criterion.
export const MIN_ANSWERED = 3;
// Shade at the seating (o2) means nothing when there is no seating (o1 = no): it is left out, like "can't observe".
const ignored = (id, answers) => id === 'o2' && answers.o1?.v === 'no';
export function scoreSurvey(answers = {}) {
  const sections = {};
  const vals = [];
  for (const s of SECTIONS) {
    let y = 0, n = 0;
    for (const q of s.questions) {
      if (ignored(q.id, answers)) continue;
      const v = answers[q.id]?.v;
      if (v === 'yes') y++; else if (v === 'no') n++;
    }
    sections[s.id] = y + n >= MIN_ANSWERED ? Math.round((y * 100) / (y + n)) : null;
    if (sections[s.id] != null) vals.push(sections[s.id]);
  }
  const score = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  return { score, sections };
}

// Normalised street name, so "شارع طارق بن زياد" and "طارق بن زياد " count as the same street.
export function streetKey(name = '') {
  return String(name)
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')          // diacritics, tatweel
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/^\s*(شارع|street|st)\s+/u, '')
    .replace(/\s+(street|st)\s*$/u, '')
    .trim()
    .replace(/\s+/g, ' ');
}

// < 40 high priority · 40–69 needs improvement · ≥ 70 good
export function band(score) {
  if (score == null) return 'none';
  if (score < 40) return 'high';
  if (score < 70) return 'improve';
  return 'good';
}
