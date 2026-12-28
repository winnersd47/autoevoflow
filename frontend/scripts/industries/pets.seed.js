'use strict'
// Сид справочника «Породы собак и кошек» (пилот): курируемая родословная пород и связи родства между ними.
// Структура — наша; ФАКТЫ на веру не принимаются: build-industry-pack.js (verify: 'fulltext') ищет год каждой породы
// в тексте статьи Wikipedia рядом со «словом-подсказкой» (yearWords) и помечает узлы verified: true/false.
//
// Что здесь значит «год». У породы нет «года выпуска», как у смартфона: у большинства есть только вехи истории.
// Поэтому у каждого узла год — это ОДНА названная веха (yearLabel): первое признание реестром, первый стандарт,
// начало выведения, первая выставка… Это не «дата рождения» породы. Расшифровка вехи — в note узла.
//
// Связи — только те, что прямо описаны в статьях Wikipedia (скрещивание, «выведена из», «развита из»).
// Спорное в сид не попало: например, шелти НЕ потомок рау-колли (статья о шелти это прямо опровергает),
// а про происхождение миниатюрного шнауцера и добермана статьи говорят лишь «возможно»/«по мнению экспертов».
// Дикие предки (волк, леопардовая кошка) узлами не являются — они в note.
//
// Группа в терминах пакета — «компания» (поле country хранит вид животного), «линия» — семейство.
//
// Формат записи узла: { id, label, year, yearLabel, wiki, yearWiki?, yearWords[], platform?, note }
//   wiki      — заголовок статьи en.wikipedia (источник и ссылка в интерфейсе)
//   yearWiki  — заголовок статьи, где подтверждается год, если это не статья самой породы
//   yearWords — слова-подсказки (без учёта регистра): год должен стоять не дальше 200 знаков от одного из них
//   platform  — в этом справочнике «статус» (показываем только «вымершая порода» и «помесь двух пород»)

const categories = [
  { id: 'dogs', title: 'Собаки' },
  { id: 'cats', title: 'Кошки' },
]

const companies = [
  { id: 'g-bulldogs', name: 'Бульдоги и мастифы', country: 'Собаки', color: '#F59E0B' },
  { id: 'g-retrievers', name: 'Ретриверы и пудели', country: 'Собаки', color: '#FACC15' },
  { id: 'g-shepherds', name: 'Овчарки и волкособы', country: 'Собаки', color: '#84CC16' },
  { id: 'g-siamese', name: 'Сиамские и восточные кошки', country: 'Кошки', color: '#38BDF8' },
  { id: 'g-persian', name: 'Персидские кошки', country: 'Кошки', color: '#F472B6' },
  { id: 'g-hairless', name: 'Безволосые кошки', country: 'Кошки', color: '#C084FC' },
]

const families = [
  { id: 'bulldog-line', company: 'g-bulldogs', category: 'dogs', title: 'Старый английский бульдог и его потомки' },
  { id: 'retriever-line', company: 'g-retrievers', category: 'dogs', title: 'Ретриверы, пудель и лабрадудль' },
  { id: 'shepherd-line', company: 'g-shepherds', category: 'dogs', title: 'Немецкая овчарка и волкособы' },
  { id: 'siamese-line', company: 'g-siamese', category: 'cats', title: 'Сиамская кошка и родственные породы' },
  { id: 'persian-line', company: 'g-persian', category: 'cats', title: 'Персидская кошка и породы от скрещивания с ней' },
  { id: 'hairless-line', company: 'g-hairless', category: 'cats', title: 'Донской сфинкс и петерболд' },
]

const nodes = []
const edges = []

function line(familyId, entries) {
  const fam = families.find(f => f.id === familyId)
  if (!fam) throw new Error('нет семейства ' + familyId)
  for (const e of entries) {
    nodes.push({
      id: e.id, label: e.label, year: e.year, yearLabel: e.yearLabel,
      family: fam.id, company: fam.company, category: fam.category,
      wiki: e.wiki, yearWiki: e.yearWiki, yearWords: e.yearWords,
      platform: e.platform || null, note: e.note,
    })
  }
}
// Связь «предок → потомок»: derived_from — выведена на основе/скрещиванием; evolves_into — современная форма того же предка;
// variant_of — разновидность той же породы.
const edge = (source, target, type = 'derived_from') => edges.push({ source, target, type })

// ── Собаки: бульдоги и мастифы ──────────────────────────────────────────────
line('bulldog-line', [
  {
    id: 'old-english-bulldog', label: 'Старый английский бульдог', year: 1631, yearLabel: 'первое упоминание названия',
    wiki: 'Old English Bulldog', yearWiki: 'Bulldog', yearWords: ['first reference'], platform: 'вымершая порода',
    note: 'Вымершая порода, которую использовали в травле быков; в Англии травлю запретили законом 1835 года. Год — первое письменное упоминание слова «bulldog» (1631 или 1632, по статье «Bulldog»), а не точная дата появления породы. По Wikipedia, от неё произошли современные бульдог, бультерьер, стаффордширский бультерьер, боксёр и бульмастиф.',
  },
  {
    id: 'bull-terrier', label: 'Бультерьер', year: 1862, yearLabel: 'выставка в Лондоне',
    wiki: 'Bull Terrier', yearWords: ['Bull Terrier Class', 'dog show'],
    note: 'Выведен в Англии в середине XIX века: Джеймс Хинкс скрещивал «буль-энд-терьеров» (собак на основе старого английского бульдога и старых английских терьеров) с английскими белыми терьерами. Год — лондонская выставка в Cremorne Gardens, где Хинкс заявил собаку в класс «Bull Terrier».',
  },
  {
    id: 'bulldog', label: 'Бульдог', year: 1874, yearLabel: 'племенная книга Kennel Club',
    wiki: 'Bulldog', yearWords: ['Stud Book'],
    note: 'Британская порода: современный бульдог выведен как компаньон из старого английского бульдога после запрета травли быков (1835). Год — первый том племенной книги Kennel Club, куда внесли бульдогов (представлен 1 декабря 1874 года на выставке в Бирмингеме).',
  },
  {
    id: 'english-mastiff', label: 'Английский мастиф', year: 1885, yearLabel: 'признание AKC',
    wiki: 'English Mastiff', yearWords: ['AKC recognition'],
    note: 'Британская порода очень крупных собак мастиф-типа. Год — признание Американским кеннел-клубом (AKC, 1885), а не дата появления породы.',
  },
  {
    id: 'boxer', label: 'Боксёр', year: 1904, yearLabel: 'первый стандарт',
    wiki: 'Boxer (dog)', yearWords: ['breed standard'],
    note: 'Немецкая порода: выведена из старого английского бульдога и вымершего булленбайзера (Bullenbeisser). Год — первый стандарт породы, опубликованный клубом боксёров (1904).',
  },
  {
    id: 'french-bulldog', label: 'Французский бульдог', year: 1905, yearLabel: 'признание Kennel Club',
    wiki: 'French Bulldog', yearWords: ['recognized', 'recognised'],
    note: 'Появился в Париже в середине XIX века — по-видимому, как результат скрещивания завезённых из Англии миниатюрных бульдогов с местными парижскими крысоловами; записей о развитии породы не велось. Год — решение британского Kennel Club признать породу отдельно от английского бульдога (1905).',
  },
  {
    id: 'bullmastiff', label: 'Бульмастиф', year: 1924, yearLabel: 'признание Kennel Club',
    wiki: 'Bullmastiff', yearWords: ['recognised', 'recognized'],
    note: 'Английская порода, выведенная в XIX веке как сторожевая («ночная собака егеря») скрещиванием английского мастифа со старым английским бульдогом. Год — признание породы Kennel Club (1924).',
  },
  {
    id: 'staffordshire-bull-terrier', label: 'Стаффордширский бультерьер', year: 1935, yearLabel: 'признание Kennel Club',
    wiki: 'Staffordshire Bull Terrier', yearWords: ['recognised', 'recognized'],
    note: 'Произошёл от «буль-энд-терьеров» XIX века — скрещиваний бульдогов с разными терьерами; общее происхождение с современным бультерьером, но породы развивались отдельно. Год — первое признание британским Kennel Club (1935).',
  },
])
edge('old-english-bulldog', 'bulldog', 'evolves_into')
edge('old-english-bulldog', 'bull-terrier')
edge('old-english-bulldog', 'boxer')
edge('old-english-bulldog', 'bullmastiff')
edge('english-mastiff', 'bullmastiff')
edge('old-english-bulldog', 'staffordshire-bull-terrier')
edge('bulldog', 'french-bulldog')

// ── Собаки: ретриверы, пудель, лабрадудль ───────────────────────────────────
line('retriever-line', [
  {
    id: 'tweed-water-spaniel', label: 'Твидский водяной спаниель', year: 1816, yearLabel: 'описание Р. Лоуренса',
    wiki: 'Tweed Water Spaniel', yearWords: ['Richard Lawrence'], platform: 'вымершая порода',
    note: 'Вымершая в XIX веке порода из окрестностей реки Твид у шотландской границы; известна прежде всего участием в создании золотистого ретривера. Год — письменное описание её происхождения Ричардом Лоуренсом (1816).',
  },
  {
    id: 'flat-coated-retriever', label: 'Плоскошёрстный ретривер', year: 1860, yearLabel: 'первые собаки породы',
    wiki: 'Flat-coated Retriever', yearWords: ['introduced'],
    note: 'Английская порода ретриверов для работы на суше и в воде. Первые экземпляры появились около 1860 года, окончательный тип сложился лет через двадцать. Золотистый ретривер начался с жёлтого щенка этой породы по кличке Nous.',
  },
  {
    id: 'golden-retriever', label: 'Золотистый ретривер', year: 1868, yearLabel: 'первое скрещивание',
    wiki: 'Golden Retriever', yearWords: ['mated'],
    note: 'Выведен в Шотландии в XIX веке Дадли Маржорибанксом (позже барон Твидмут) из плоскошёрстных ретриверов, скрещённых с твидскими водяными спаниелями. Год — 1868-й, когда жёлтого Nous вязали с Belle; это записано в племенной книге Маржорибанкса. Kennel Club признал породу в 1913 году.',
  },
  {
    id: 'poodle', label: 'Пудель', year: 1874, yearLabel: 'признание Kennel Club',
    wiki: 'Poodle', yearWords: ['recognised', 'recognized'],
    note: 'Порода водяных собак; по размеру делится на разновидности: стандартный, средний (признан не везде), миниатюрный и той. Год — признание британским Kennel Club (1874); AKC признал пуделя в 1886 году.',
  },
  {
    id: 'labrador-retriever', label: 'Лабрадор-ретривер', year: 1903, yearLabel: 'признание Kennel Club',
    wiki: 'Labrador Retriever', yearWords: ['recognised', 'recognized'],
    note: 'Британская порода: выведена в Великобритании от ньюфаундлендских водяных собак Сент-Джонса (St. John\'s water dog — вымершая популяция) и названа по региону Лабрадор. Год — признание Kennel Club (1903); первый лабрадор в AKC зарегистрирован в 1917 году.',
  },
  {
    id: 'labradoodle', label: 'Лабрадудль', year: 2000, yearLabel: 'ассоциация породы',
    wiki: 'Labradoodle', yearWords: ['founded'], platform: 'помесь двух пород',
    note: 'Помесь, а не признанная порода: создана в Австралии скрещиванием лабрадора-ретривера со стандартным или миниатюрным пуделем; идея принадлежит Уолли Конрону (Королевская ассоциация собак-поводырей Австралии). Год — основание Ассоциации лабрадудлей Австралии (LAA), созданной ради стандартизации и признания.',
  },
])
edge('flat-coated-retriever', 'golden-retriever')
edge('tweed-water-spaniel', 'golden-retriever')
edge('labrador-retriever', 'labradoodle')
edge('poodle', 'labradoodle')

// ── Собаки: немецкая овчарка и волкособы ────────────────────────────────────
line('shepherd-line', [
  {
    id: 'german-shepherd', label: 'Немецкая овчарка', year: 1899, yearLabel: 'начало выведения',
    wiki: 'German Shepherd', yearWords: ['developed'],
    note: 'Немецкая порода рабочих собак: Макс фон Штефаниц начал выводить её в 1899 году из традиционных немецких пастушьих собак. Международное признание пришло после Первой мировой войны.',
  },
  {
    id: 'saarloos-wolfdog', label: 'Саарлосский волкособ', year: 1935, yearLabel: 'скрещивание с волчицей',
    wiki: 'Saarloos wolfdog', yearWords: ['bred', 'crossing'],
    note: 'Нидерландская порода: в 1935 году зоолог Леендерт Саарлос скрестил немецкую овчарку с евразийской серой волчицей из Сибири, потомство затем вязали с овчарками. Голландский кеннел-клуб признал породу в 1975 году, FCI — в 1981-м.',
  },
  {
    id: 'czechoslovakian-wolfdog', label: 'Чехословацкий влчак', year: 1955, yearLabel: 'начало эксперимента',
    wiki: 'Czechoslovakian Wolfdog', yearWords: ['experiment'],
    note: 'Начался как эксперимент полковника Карела Гартла в Чехословакии: скрещивание карпатского волка с немецкой овчаркой (первые гибриды родились в 1958 году). Национальной породой признан в 1982 году, FCI принял в 1999-м.',
  },
])
edge('german-shepherd', 'saarloos-wolfdog')
edge('german-shepherd', 'czechoslovakian-wolfdog')

// ── Кошки: сиамская линия ───────────────────────────────────────────────────
line('siamese-line', [
  {
    id: 'siamese-cat', label: 'Сиамская кошка', year: 1885, yearLabel: 'выставка в Лондоне',
    wiki: 'Siamese cat', yearWords: ['Pho and Mia'],
    note: 'Одна из первых признанных пород домашних кошек; выводится с конца XIX века из тайской породы вичьен-мат (Wichianmat). Год — лондонская выставка в Crystal Palace, где показали котят Пхо и Мии (пары, привезённой в Британию в 1884 году).',
  },
  {
    id: 'balinese-cat', label: 'Балинезийская кошка', year: 1928, yearLabel: 'первая регистрация',
    wiki: 'Balinese cat', yearWords: ['registered'],
    note: 'Длинношёрстная сиамская кошка: возникла как естественная мутация сиамской породы, поэтому её называют и «длинношёрстной сиамской». Год — первая регистрация «длинношёрстных сиамских» как выставочных кошек в США (1928).',
  },
  {
    id: 'burmese-cat', label: 'Бурманская кошка', year: 1936, yearLabel: 'признание CFA',
    wiki: 'Burmese cat', yearWords: ['recognition'],
    note: 'Происходит из Бирмы; современные бурманские кошки в основном потомки одной кошки Wong Mau, привезённой в Сан-Франциско в 1930 году и скрещённой с американскими сиамскими. Год — формальное признание породы Cat Fanciers\' Association (1936).',
  },
  {
    id: 'tonkinese-cat', label: 'Тонкинская кошка', year: 1965, yearLabel: 'признание в Канаде',
    wiki: 'Tonkinese cat', yearWords: ['recognised', 'recognized'],
    note: 'Получена скрещиванием сиамской и бурманской кошек. Год — признание в Канаде отдельной породой (1965); британский GCCF признал породу в 1991 году.',
  },
  {
    id: 'oriental-shorthair', label: 'Ориентальная короткошёрстная кошка', year: 1977, yearLabel: 'допуск CFA к чемпионатам',
    wiki: 'Oriental Shorthair', yearWords: ['championship'],
    note: 'Развита из сиамской кошки и близка к ней: тот же тип головы и тела, но в широкой гамме окрасов. Окончательно сформирована в США заводчиками района Нью-Йорка (с 1971–72 годов). Год — допуск CFA к чемпионатам (1977).',
  },
])
edge('siamese-cat', 'balinese-cat', 'variant_of')
edge('siamese-cat', 'tonkinese-cat')
edge('burmese-cat', 'tonkinese-cat')
edge('siamese-cat', 'oriental-shorthair')

// ── Кошки: персидская линия ─────────────────────────────────────────────────
line('persian-line', [
  {
    id: 'persian-cat', label: 'Персидская кошка', year: 1871, yearLabel: 'первая выставка кошек',
    wiki: 'Persian cat', yearWords: ['first organised cat show'],
    note: 'Длинношёрстная порода; время появления длинношёрстных кошек точно неизвестно. Год — первая организованная выставка кошек (1871, Crystal Palace в Лондоне), на которой показали персидскую кошку.',
  },
  {
    id: 'american-shorthair', label: 'Американская короткошёрстная кошка', year: 1906, yearLabel: 'регистрация CFA',
    wiki: 'American Shorthair', yearWords: ['registered'],
    note: 'Считается потомком европейских кошек, которых переселенцы привозили в Северную Америку для защиты запасов от грызунов. Год — одна из первых пяти пород, зарегистрированных Cat Fanciers\' Association (1906; тогда она называлась Domestic Shorthair).',
  },
  {
    id: 'himalayan-cat', label: 'Гималайская кошка', year: 1957, yearLabel: 'признание CFA',
    wiki: 'Himalayan cat', yearWords: ['recognition'],
    note: 'Получена скрещиванием персидской и сиамской кошек: от персидской — тип, от сиамской — голубые глаза и окрас колор-пойнт. Работа началась в США в 1930-х годах. Год — признание CFA (конец 1957 года); в Великобритании породу признали в 1955 году как «длинношёрстный колорпойнт». В ряде реестров её теперь считают разновидностью персидской (CFA — с 1984 года).',
  },
  {
    id: 'exotic-shorthair', label: 'Экзотическая короткошёрстная кошка', year: 1967, yearLabel: 'допуск CFA к чемпионатам',
    wiki: 'Exotic Shorthair', yearWords: ['championship'],
    note: 'Короткошёрстный вариант персидской кошки: в конце 1950-х американские заводчики тайно использовали персов для улучшения американской короткошёрстной; в 1966 году такую помесь признали новой породой Exotic Shorthair. Год — допуск CFA к чемпионатам (1967).',
  },
])
edge('persian-cat', 'himalayan-cat')
edge('siamese-cat', 'himalayan-cat')
edge('persian-cat', 'exotic-shorthair')
edge('american-shorthair', 'exotic-shorthair')

// ── Кошки: безволосые российские породы ─────────────────────────────────────
line('hairless-line', [
  {
    id: 'donskoy-cat', label: 'Донской сфинкс', year: 1987, yearLabel: 'найдена первая кошка',
    wiki: 'Donskoy cat', yearWords: ['discovery'],
    note: 'Русская безволосая порода: началась в 1987 году, когда в Ростове-на-Дону нашли безволосую кошку; донские сфинксы восходят к одному котёнку. Безволосость вызвана доминантной мутацией и не связана с канадским сфинксом. В том же 1987 году порода признана WCF.',
  },
  {
    id: 'peterbald', label: 'Петерболд', year: 1994, yearLabel: 'выведен в Петербурге',
    wiki: 'Peterbald', yearWords: ['created'],
    note: 'Русская безволосая порода: создана в Санкт-Петербурге в 1994 году экспериментальным скрещиванием донского сфинкса с ориентальной короткошёрстной кошкой; тип тела ориентальный. В 1996 году принята российской федерацией SFF и получила стандарт; чемпионский статус — с 2009 года.',
  },
])
edge('donskoy-cat', 'peterbald')
edge('oriental-shorthair', 'peterbald')

module.exports = {
  industry: 'pets',
  title: 'Породы собак и кошек',
  // Семейство для превью, если доступ закрыт (справочник сейчас открыт всем, но формат пакета требует поле).
  previewFamily: 'bulldog-line',
  minYear: 1500,
  verify: 'fulltext',
  meta: {
    source: 'Курируемая родословная; годы сверены со статьями Wikipedia',
    notes: 'Год у каждой породы — одна веха её истории (признание реестром, первый стандарт, начало выведения и т. п.; название вехи — в подписи), а не «дата рождения» породы. verified:true — год найден в тексте статьи Wikipedia рядом со словом о нужном событии; связи родства взяты из текстов статей и автоматически не сверяются. Справочник не даёт ветеринарных, диетических и дрессировочных советов.',
  },
  categories, companies, families, nodes, edges,
}
