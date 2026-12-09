"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useLocale } from "@/contexts/LocaleContext";

// Страница «Источники и авторы фото» (/model/[slug]/photos): у каждого снимка галереи — автор, лицензия и ссылка на файл в Wikimedia Commons.
// Подписей под самими фото нет (решение владельца 03.12.2026), а лицензии CC BY / CC BY-SA требуют указывать автора и лицензию — это условие
// выполняется здесь; ссылка на страницу стоит под галереей (PhotoGallery). Данные — тот же /api/models/[id]/gallery, что рисует галерею.

interface Credit { author?: string; license?: string; licenseUrl?: string; pageUrl?: string }
interface Photo { id: string; genLabel: string; url: string; title: string; credit?: Credit }
interface GalleryResponse { available: boolean; images: Photo[] }

async function fetchGallery(slug: string): Promise<GalleryResponse> {
  const res = await fetch(`/api/models/${encodeURIComponent(slug)}/gallery`);
  if (!res.ok && res.status !== 404) throw new Error(`gallery ${res.status}`);
  return res.json();
}

// Название модели для заголовка — из того же файла, что читает страница модели; нет файла — заголовок без названия
async function fetchModelName(slug: string): Promise<string | null> {
  try {
    const res = await fetch(`/data/models/${encodeURIComponent(slug)}.json`);
    if (!res.ok) return null;
    const m: { name?: string; fullName?: string } = await res.json();
    return m.fullName || m.name || null;
  } catch {
    return null;
  }
}

// В href попадают только адреса https: данные наши, но ссылку вида javascript: / data: не пропускаем в любом случае
const safeUrl = (u?: string) => (u && /^https:\/\//i.test(u) ? u : undefined);

// В списке снимки маленькие (112–160 px): берём стандартный размер миниатюры Commons — 330 px вместо 1280 px, иначе страница с сотней фото тянет десятки мегабайт
const smallThumb = (u: string) => u.replace(/\/\d+px-([^/?]+)(\?|$)/, "/330px-$1$2");

const linkCls = "text-primary hover:underline underline-offset-2";

export default function PhotoCredits({ slug }: { slug: string }) {
  const { locale } = useLocale();
  const ru = locale === "ru";
  const { data, isLoading, isError } = useQuery<GalleryResponse>({
    queryKey: ["model-gallery", slug],
    queryFn: () => fetchGallery(slug),
    enabled: !!slug,
    staleTime: 10 * 60 * 1000,
  });
  const { data: modelName } = useQuery<string | null>({
    queryKey: ["model-name", slug],
    queryFn: () => fetchModelName(slug),
    enabled: !!slug,
    staleTime: 10 * 60 * 1000,
  });

  // группы по поколениям — в порядке появления; заголовок группы нужен, только если групп больше одной
  const groups = useMemo(() => {
    const map = new Map<string, Photo[]>();
    for (const p of data?.images ?? []) { const g = map.get(p.genLabel); if (g) g.push(p); else map.set(p.genLabel, [p]); }
    return Array.from(map.entries());
  }, [data]);
  const total = data?.images?.length ?? 0;

  return (
    <main className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 pt-24 pb-16" data-testid="photo-credits">
      <Link href={`/model/${encodeURIComponent(slug)}`} className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-text-primary transition-colors mb-6">
        <ArrowLeft className="w-4 h-4" />
        {ru ? "К странице модели" : "Back to the model"}
      </Link>

      <h1 className="font-display text-2xl sm:text-4xl font-black text-text-primary leading-tight">
        {ru ? "Источники и авторы фото" : "Photo sources and credits"}
      </h1>
      {modelName && <p className="mt-1 text-lg text-text-secondary">{modelName}</p>}
      <p className="mt-4 text-sm text-text-secondary leading-relaxed max-w-2xl">
        {ru
          ? "Фотографии в галерее взяты из Wikimedia Commons и распространяются по свободным лицензиям: общественное достояние, CC0, CC BY и CC BY-SA. Ниже указаны автор и лицензия каждого снимка, как того требуют лицензии. Снимки показаны без изменений (уменьшены для быстрой загрузки). По ссылкам на лицензию и файл можно открыть оригинал."
          : "The photos in the gallery come from Wikimedia Commons and are shared under free licences: public domain, CC0, CC BY and CC BY-SA. The author and licence of every photo are listed below, as the licences require. Photos are shown unchanged (scaled down for fast loading). Follow the licence and file links to open the original."}
      </p>
      {total > 0 && (
        <p className="mt-2 text-xs text-text-muted">{ru ? `Фотографий: ${total}` : `Photos: ${total}`}</p>
      )}

      <div className="mt-8 space-y-8">
        {isLoading && [...Array(3)].map((_, i) => <div key={i} className="h-24 skeleton rounded-xl" />)}
        {isError && <p className="text-sm text-text-muted">{ru ? "Не удалось загрузить список. Попробуйте обновить страницу." : "Could not load the list. Try reloading the page."}</p>}
        {!isLoading && !isError && total === 0 && (
          <p className="text-sm text-text-muted" data-testid="photo-credits-empty">
            {ru ? "У этой модели пока нет фотографий в галерее." : "This model has no photos in the gallery yet."}
          </p>
        )}
        {groups.map(([label, items]) => (
          <section key={label}>
            {groups.length > 1 && (
              <div className="flex items-center gap-2 mb-3">
                <span className="text-xs font-medium text-white/50">{label}</span>
                <div className="flex-1 h-px bg-white/5" />
              </div>
            )}
            <ul className="space-y-3">
              {items.map((p) => {
                const licenseHref = safeUrl(p.credit?.licenseUrl);
                const fileHref = safeUrl(p.credit?.pageUrl);
                const license = p.credit?.license || (ru ? "лицензия не указана" : "licence not stated");
                return (
                  <li key={p.id} className="flex gap-3 sm:gap-4 items-start glass rounded-xl border border-border p-3" data-testid="photo-credit">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={smallThumb(p.url)} alt={p.title} loading="lazy" className="w-28 sm:w-40 shrink-0 aspect-[16/10] object-cover rounded-lg bg-surface" />
                    <div className="min-w-0 text-sm space-y-1">
                      <div className="font-medium text-text-primary break-words">{p.title}</div>
                      <div className="text-text-secondary break-words">{ru ? "Автор" : "Author"}: {p.credit?.author || "Wikimedia Commons"}</div>
                      <div className="text-text-secondary">
                        {ru ? "Лицензия" : "Licence"}:{" "}
                        {licenseHref ? <a href={licenseHref} target="_blank" rel="noopener noreferrer" className={linkCls}>{license}</a> : license}
                      </div>
                      {fileHref && (
                        <a href={fileHref} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 ${linkCls}`}>
                          {ru ? "Файл на Wikimedia Commons" : "File on Wikimedia Commons"}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
