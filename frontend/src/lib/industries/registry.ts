// Реестр справочников — единый источник правды о том, какие справочники есть, подключены ли они и как открываются.
//
// Философия проекта: «автоматические справочники эволюции». Справочник — не список, а родословная:
// у каждой модели, изделия или породы есть предки, потомки и родня. Проект автоматически собирает эту
// родословную из открытых источников, держит её живой и принимает в неё только то, что подтверждено источником.
// Каждый справочник — «пакет»: схема объектов и связей + источники + правила проверки поверх одного общего ядра.
//
// Статусы:  live — данные подключены и обновляются; pilot — данные есть, наполнение идёт; planned — не подключена.
// Доступ:   public — открыта всем; paid — нужна подписка (или пробный период); владелец сайта видит всё.
// Чтобы открыть справочник всем (или закрыть) — поменяйте access здесь и только здесь.
//
// Имена: в интерфейсе это «справочники»; в коде, API и хранилище остались прежние имена industry / INDUSTRIES.

export type IndustryStatus = 'live' | 'pilot' | 'planned'
export type IndustryAccess = 'public' | 'paid'
export type SectionKey = 'home' | 'brands' | 'evolution' | 'latest' | 'search' | 'compare' | 'reels' | 'ask' | 'community'

export interface TrendSource { title: string; url: string }

export interface IndustryDef {
  id: string
  title: string
  /** Короткое имя для переключателя. */
  short: string
  /** Имя иконки lucide-react (см. INDUSTRY_ICONS в components/industry/ui.tsx). */
  icon: string
  accent: string
  status: IndustryStatus
  access: IndustryAccess
  /** Очередь подключения: 0 — основа, 1–3 — волны. */
  wave: 0 | 1 | 2 | 3
  tagline: string
  /** Что в этом справочнике считается «эволюцией». */
  lineage: string
  /** Почему справочник подходит проекту (структурные критерии: поколения, платформы, открытые данные). */
  why: string
  /** Почему справочник в тренде — только там, где есть источник. */
  trend: { text: string; sources: TrendSource[] } | null
  /** Разделы сайта, которые для справочника уже работают. Остальные честно показывают «подключается». */
  sections: SectionKey[]
}

const MCKINSEY: TrendSource = {
  title: 'McKinsey — Technology Trends Outlook 2026',
  url: 'https://www.mckinsey.com/capabilities/tech-and-ai/our-insights/the-top-trends-in-tech',
}

export const INDUSTRIES: IndustryDef[] = [
  {
    id: 'auto',
    title: 'Автомобили',
    short: 'Авто',
    icon: 'Car',
    accent: '#F97316',
    status: 'live',
    access: 'public',
    wave: 0,
    tagline: 'Родословная моделей: от какого поколения произошла каждая машина и что будет дальше.',
    lineage: 'Поколения, рестайлинги, версии и общие платформы.',
    why: 'Основа проекта: тысячи моделей и связей между ними, новинки собираются каждые шесть часов.',
    trend: null,
    sections: ['home', 'brands', 'evolution', 'latest', 'search', 'compare', 'reels', 'ask', 'community'],
  },
  {
    id: 'electronics',
    title: 'Смартфоны, ноутбуки, видеокарты',
    short: 'Электроника',
    icon: 'Cpu',
    accent: '#38BDF8',
    status: 'pilot',
    access: 'paid',
    wave: 1,
    tagline: 'Как развивались iPhone, Galaxy, Pixel, MacBook, GeForce и Radeon — от какого поколения произошло каждое.',
    lineage: 'Поколения линеек, варианты одной архитектуры, общие чипы.',
    why: 'У изделий чёткие поколения и платформы, данные открыты, характеристики измеримы.',
    trend: {
      text: 'Производство высокотехнологичных товаров — самый быстрорастущий сектор мировой промышленности на фоне ИИ-инвестиций (прогноз Oxford Economics).',
      sources: [{
        title: 'Oxford Economics — Industry key themes 2026',
        url: 'https://www.oxfordeconomics.com/resource/industry-key-themes-2026-industry-will-grow-if-you-know-where-to-look/',
      }],
    },
    sections: ['home', 'brands', 'evolution', 'latest', 'search', 'community'],
  },
  {
    id: 'chips',
    title: 'Полупроводники и ИИ-ускорители',
    short: 'Чипы',
    icon: 'CircuitBoard',
    accent: '#A78BFA',
    status: 'planned',
    access: 'paid',
    wave: 1,
    tagline: 'Архитектуры процессоров и ускорителей: чем каждая следующая отличается от предыдущей и на каком техпроцессе построена.',
    lineage: 'Архитектуры, техпроцессы и семейства чипов.',
    why: 'Самые структурные данные: у каждой архитектуры есть предшественник и преемник.',
    trend: {
      text: 'ИИ-инфраструктура — крупнейшая статья инвестиций среди 14 технологических трендов McKinsey на 2026 год.',
      sources: [MCKINSEY],
    },
    sections: [],
  },
  {
    id: 'space',
    title: 'Космос и ракеты',
    short: 'Космос',
    icon: 'Rocket',
    accent: '#F472B6',
    status: 'planned',
    access: 'paid',
    wave: 1,
    tagline: 'Ракеты-носители и аппараты: версии, преемники и общие двигатели.',
    lineage: 'Семейства ракет, версии, общие двигатели и ступени.',
    why: 'Богатая родословная и сильный поток новостей; данные открыты.',
    trend: {
      text: 'Космические технологии входят в 14 ключевых трендов McKinsey Technology Trends Outlook 2026.',
      sources: [MCKINSEY],
    },
    sections: [],
  },
  {
    id: 'pets',
    title: 'Породы собак и кошек',
    short: 'Питомцы',
    icon: 'PawPrint',
    accent: '#A3E635',
    status: 'planned',
    access: 'paid',
    wave: 1,
    tagline: 'Родословная пород: от каких предков произошла каждая порода собак и кошек, с кем она в родстве и как менялась.',
    lineage: 'Породы, их разновидности, предковые породы и общие клады (генетическое родство).',
    why: 'У многих пород есть документированная история, а родство изучено генетикой: в работе Parker и др. (2017) 150 из 161 изученной породы собак разделены на 23 клады. Фото и тексты — из открытых источников.',
    trend: {
      text: 'Американская индустрия товаров и услуг для питомцев в 2025 году достигла $158 млрд, и APPA ждёт продолжения роста в 2026-м.',
      sources: [{
        title: 'APPA — U.S. Pet Industry Reaches $158 Billion in 2025',
        url: 'https://americanpetproducts.org/news/u.s.-pet-industry-reaches-158-billion-in-2025-poised-for-continued-growth-in-2026',
      }],
    },
    sections: [],
  },
  {
    id: 'robotics',
    title: 'Робототехника и гуманоиды',
    short: 'Роботы',
    icon: 'Bot',
    accent: '#22C55E',
    status: 'planned',
    access: 'paid',
    wave: 2,
    tagline: 'Промышленные роботы и гуманоиды: поколения, платформы и кто на чём построен.',
    lineage: 'Поколения роботов, платформы, приводы и системы управления.',
    why: 'Быстро меняющийся рынок с чёткими поколениями изделий.',
    trend: {
      text: 'Робототехника — среди пяти трендов McKinsey, чьи инвестиции в 2026 году должны вырасти минимум вдвое. Но рынок гуманоидов пока мал: Deloitte оценивает около 15 тысяч промышленных гуманоидов в 2026 году.',
      sources: [
        MCKINSEY,
        {
          title: 'Deloitte — TMT Predictions 2026: AI for robots and drones',
          url: 'https://www.deloitte.com/global/en/insights/industry/technology/technology-media-and-telecom-predictions/2026/ai-for-robots-drones.html',
        },
      ],
    },
    sections: [],
  },
  {
    id: 'aviation',
    title: 'Авиация и eVTOL',
    short: 'Авиация',
    icon: 'Plane',
    accent: '#FBBF24',
    status: 'planned',
    access: 'paid',
    wave: 2,
    tagline: 'Семейства самолётов, двигателей и новых типов воздушных судов.',
    lineage: 'Семейства воздушных судов, варианты по сертификату типа, двигатели.',
    why: 'Структурные открытые данные: типы, версии и сертификаты.',
    trend: null,
    sections: [],
  },
  {
    id: 'energy',
    title: 'Энергетика и накопители',
    short: 'Энергетика',
    icon: 'BatteryCharging',
    accent: '#2DD4BF',
    status: 'planned',
    access: 'paid',
    wave: 3,
    tagline: 'Аккумуляторы, солнечная и ветровая генерация, малые реакторы: поколения технологий и кто их производит.',
    lineage: 'Поколения технологий, химии аккумуляторов и типы установок.',
    why: 'Энергия — главное ограничение роста ИИ; технологии быстро сменяют друг друга.',
    trend: {
      text: 'McKinsey о 2026 годе: ИИ — акселератор, а энергия — главное ограничение роста.',
      sources: [MCKINSEY],
    },
    sections: [],
  },
]

export const DEFAULT_INDUSTRY = 'auto'
/** Длительность пробного периода (дней). 0 — пробный период выключен. */
export const TRIAL_DAYS = 7

export const getIndustry = (id: string | null | undefined): IndustryDef | undefined =>
  INDUSTRIES.find(i => i.id === id)

/** Справочник подключён к сайту (есть данные): live или pilot. */
export const isConnected = (i: IndustryDef): boolean => i.status !== 'planned'

export const SECTION_TITLES: Record<SectionKey, string> = {
  home: 'Главная',
  brands: 'Производители',
  evolution: 'Эволюция',
  latest: 'Новинки',
  search: 'Поиск',
  compare: 'Сравнение',
  reels: 'Лента',
  ask: 'Спросить ИИ',
  community: 'Сообщество',
}

export const STATUS_LABELS: Record<IndustryStatus, string> = {
  live: 'Подключена',
  pilot: 'Пилот',
  planned: 'Скоро',
}
