import React from 'react'

// Текст сообщения выводится БЕЗОПАСНО: только React-элементы, никакого dangerouslySetInnerHTML.
// Поддерживается: переносы строк, «> цитата», ссылки http(s) (rel=nofollow ugc), @упоминания.

const URL_RE = /(https?:\/\/[^\s<>"']+)/g
const TRAILING = /[.,;:!?)\]»”’]+$/
// RegExp(…, 'u') вместо литерала: у проекта в tsconfig нет target, и TS не принимает флаг u в литералах.
const MENTION_RE = new RegExp('(@[\\p{L}\\p{N}_.-]{3,20})', 'u')

function mentions(text: string, key: string): React.ReactNode[] {
  return text.split(MENTION_RE).map((p, i) =>
    i % 2 === 1 ? <span key={`${key}-m${i}`} className="text-primary/90">{p}</span> : p,
  )
}

function linkify(text: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  text.split(URL_RE).forEach((part, i) => {
    if (i % 2 === 1) {
      const tail = part.match(TRAILING)?.[0] ?? ''
      const url = tail ? part.slice(0, -tail.length) : part
      out.push(
        <a
          key={`${key}-l${i}`}
          href={url}
          target="_blank"
          rel="nofollow ugc noopener noreferrer"
          className="text-primary underline underline-offset-2 hover:text-primary-light break-all"
        >
          {url}
        </a>,
      )
      if (tail) out.push(tail)
    } else if (part) {
      out.push(...mentions(part, `${key}-${i}`))
    }
  })
  return out
}

export function PostBody({ text, className = '' }: { text: string; className?: string }) {
  const blocks: { quote: boolean; lines: string[] }[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trimStart()
    const quote = trimmed.startsWith('>')
    const content = quote ? trimmed.replace(/^>\s?/, '') : line
    const last = blocks[blocks.length - 1]
    if (last && last.quote === quote) last.lines.push(content)
    else blocks.push({ quote, lines: [content] })
  }
  return (
    <div className={`space-y-2 text-sm leading-relaxed text-text-primary break-words ${className}`}>
      {blocks.map((b, bi) =>
        b.quote ? (
          <blockquote key={bi} className="border-l-2 border-primary/40 pl-3 text-text-secondary whitespace-pre-wrap">
            {linkify(b.lines.join('\n'), `q${bi}`)}
          </blockquote>
        ) : (
          <p key={bi} className="whitespace-pre-wrap">{linkify(b.lines.join('\n'), `p${bi}`)}</p>
        ),
      )}
    </div>
  )
}
