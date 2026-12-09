import type { Metadata } from 'next'
import PhotoCredits from '@/components/ui/PhotoCredits'

// Служебная страница с авторами и лицензиями фото галереи модели: в поиск не нужна (тонкое содержимое), но ссылка на неё обязана работать для всех.
export const metadata: Metadata = {
  title: 'Источники и авторы фото — AutoEvoFlow',
  robots: { index: false, follow: true },
}

export default function Page({ params }: { params: { slug: string } }) {
  return <PhotoCredits slug={params.slug} />
}
