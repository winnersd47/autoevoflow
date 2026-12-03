import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Правила сообщества — AutoEvoFlow',
  description: 'Как общаться на форумах и в чате AutoEvoFlow.',
}

const RULES: { title: string; text: string }[] = [
  { title: 'Уважайте собеседников', text: 'Спорьте с аргументами, а не с людьми. Оскорбления, травля и угрозы ведут к ограничению аккаунта.' },
  { title: 'Пишите по теме канала', text: 'Не знаете, где разместить тему, — выбирайте «Общие разговоры». Модераторы могут перенести тему в нужный канал.' },
  { title: 'Факты — со ссылкой на источник', text: 'Цифры, годы и громкие утверждения («первый», «самый быстрый») без источника — повод для вопроса. Нашли ошибку в графе эволюции — напишите в «Идеи и ошибки сайта» и укажите, чем подтверждается правка.' },
  { title: 'Без спама и рекламы', text: 'Ссылки на свои товары, каналы и услуги без согласия модераторов запрещены. Первые три сообщения — без ссылок: это защита от автоматического спама.' },
  { title: 'Без запрещённого контента', text: 'Нельзя публиковать противоправные материалы, чужие персональные данные (адреса, телефоны, сведения о владельцах по номерам автомобилей) и контент, нарушающий авторские права.' },
  { title: 'Один человек — один аккаунт', text: 'Не выдавайте себя за модератора, автора проекта или другого участника. Имена, похожие на служебные, зарезервированы.' },
  { title: 'Жалобы и модерация', text: 'Увидели нарушение — нажмите «Пожаловаться». Модераторы могут удалять сообщения, закрывать темы и ограничивать аккаунты. Удалённое модератором остаётся видимым только модераторам.' },
  { title: 'Ваши данные', text: 'Мы храним имя, защищённый хэш пароля и ваши сообщения. Почта не запрашивается, поэтому восстановить пароль нельзя — запишите его. Свои сообщения можно удалять; самостоятельного удаления аккаунта пока нет.' },
]

export default function RulesPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 md:px-6 py-8">
      <nav className="flex items-center gap-1.5 text-xs text-text-muted mb-4" aria-label="Навигация">
        <Link href="/community" className="hover:text-primary">Сообщество</Link>
        <span>›</span>
        <span className="text-text-secondary">Правила</span>
      </nav>
      <span className="section-label block mb-3">ПРАВИЛА</span>
      <h1 className="font-display text-3xl font-black text-text-primary mb-6">Как общаться в сообществе</h1>
      <ol className="space-y-3">
        {RULES.map((r, i) => (
          <li key={r.title} className="glass rounded-2xl border border-border p-4 flex gap-4">
            <span className="w-8 h-8 rounded-lg bg-primary/15 border border-primary/30 text-primary font-display font-bold flex items-center justify-center shrink-0">
              {i + 1}
            </span>
            <div>
              <h2 className="font-semibold text-text-primary">{r.title}</h2>
              <p className="text-sm text-text-secondary mt-1">{r.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="text-xs text-text-muted mt-6">
        Подробнее о данных — в <Link href="/privacy" className="text-primary hover:underline">политике конфиденциальности</Link> и{' '}
        <Link href="/terms" className="text-primary hover:underline">условиях использования</Link>.
      </p>
    </div>
  )
}
