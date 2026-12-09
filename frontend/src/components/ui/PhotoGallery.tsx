"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { X, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { useLocale } from "@/contexts/LocaleContext";
import type { Generation } from "@/lib/types";
import WallpaperGallery from "@/components/ui/WallpaperGallery";

// Вкладка «Галерея»: просто фотографии модели (по решению владельца — без подписей авторов под снимками). Файлы фото — public/data/gallery/<modelSlug>.json
// (scripts/fill-gallery-commons.js: Wikimedia Commons, свободные лицензии). Автор и лицензия каждого снимка показаны на отдельной странице
// «Источники и авторы фото» (/model/<slug>/photos, PhotoCredits) — ссылка на неё под галереей; этого требуют лицензии CC BY / CC BY-SA.
// Нет фото — прежнее поведение: обои из данных поколений или пустое состояние.

interface Photo { id: string; gen: string; genLabel: string; url: string; full: string; w: number; h: number; title: string }
interface GalleryResponse { available: boolean; images: Photo[] }

async function fetchGallery(slug: string): Promise<GalleryResponse> {
  const res = await fetch(`/api/models/${encodeURIComponent(slug)}/gallery`);
  if (!res.ok && res.status !== 404) throw new Error(`gallery ${res.status}`);
  return res.json();
}

function Lightbox({ photos, index, onClose, onPrev, onNext }: { photos: Photo[]; index: number; onClose: () => void; onPrev: () => void; onNext: () => void }) {
  const { t } = useLocale();
  const photo = photos[index];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") onPrev();
      if (e.key === "ArrowRight") onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPrev, onNext]);

  if (!photo) return null;
  const btn = "p-2 rounded-lg bg-black/60 text-white/80 hover:text-white hover:bg-black/80 transition-all backdrop-blur-sm";
  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90 backdrop-blur-sm"
      onClick={onClose}
    >
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.url} alt={photo.title} className="rounded-xl shadow-2xl object-contain" style={{ maxWidth: "92vw", maxHeight: "86vh" }} />
        <div className="absolute top-3 right-3 flex gap-2">
          <a href={photo.full} target="_blank" rel="noreferrer" title={t("model.galleryDownload")} className={btn} onClick={(e) => e.stopPropagation()}>
            <Download className="w-4 h-4" />
          </a>
          <button onClick={onClose} title={t("model.galleryClose")} className={btn}><X className="w-4 h-4" /></button>
        </div>
        {photos.length > 1 && (
          <>
            <button onClick={(e) => { e.stopPropagation(); onPrev(); }} className={`absolute left-3 top-1/2 -translate-y-1/2 ${btn}`}><ChevronLeft className="w-5 h-5" /></button>
            <button onClick={(e) => { e.stopPropagation(); onNext(); }} className={`absolute right-3 top-1/2 -translate-y-1/2 ${btn}`}><ChevronRight className="w-5 h-5" /></button>
          </>
        )}
      </div>
    </motion.div>
  );
}

export default function PhotoGallery({ slug, generations }: { slug: string; generations: Generation[] }) {
  const { locale } = useLocale();
  const { data, isLoading } = useQuery<GalleryResponse>({
    queryKey: ["model-gallery", slug],
    queryFn: () => fetchGallery(slug),
    enabled: !!slug,
    staleTime: 10 * 60 * 1000,
  });
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<number | null>(null);

  const photos = useMemo(() => (data?.images ?? []).filter(p => !failed.has(p.id)), [data, failed]);
  // группы по поколениям — в порядке появления; заголовок группы нужен, только если у модели фото больше чем одного поколения
  const groups = useMemo(() => {
    const map = new Map<string, Photo[]>();
    for (const p of photos) { const g = map.get(p.genLabel); if (g) g.push(p); else map.set(p.genLabel, [p]); }
    return Array.from(map.entries());
  }, [photos]);

  const close = useCallback(() => setOpen(null), []);
  const prev = useCallback(() => setOpen(i => (i === null ? null : (i - 1 + photos.length) % photos.length)), [photos.length]);
  const next = useCallback(() => setOpen(i => (i === null ? null : (i + 1) % photos.length)), [photos.length]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3" data-testid="gallery-loading">
        {[...Array(4)].map((_, i) => <div key={i} className="aspect-[16/10] skeleton rounded-xl" />)}
      </div>
    );
  }
  // фото нет — прежнее поведение (обои из данных поколений или пустое состояние)
  if (!photos.length) return <WallpaperGallery generations={generations} />;

  return (
    <div className="space-y-8" data-testid="photo-gallery">
      {groups.map(([label, items]) => (
        <section key={label}>
          {groups.length > 1 && (
            <div className="flex items-center gap-2 mb-3">
              <span className="text-xs font-medium text-white/50">{label}</span>
              <div className="flex-1 h-px bg-white/5" />
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {items.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setOpen(photos.findIndex(x => x.id === p.id))}
                className="group relative aspect-[16/10] rounded-xl overflow-hidden bg-white/4 border border-white/8 hover:border-white/20 transition-colors"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.url}
                  alt={p.title}
                  loading="lazy"
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  onError={() => setFailed(prevSet => { const s = new Set(Array.from(prevSet)); s.add(p.id); return s; })}
                />
              </button>
            ))}
          </div>
        </section>
      ))}
      <div className="text-center">
        <Link
          href={`/model/${encodeURIComponent(slug)}/photos`}
          className="text-xs text-white/40 hover:text-white/70 underline underline-offset-4 transition-colors"
          data-testid="photo-credits-link"
        >
          {locale === "ru" ? "Источники и авторы фото" : "Photo sources and credits"}
        </Link>
      </div>
      <AnimatePresence>
        {open !== null && photos[open] && <Lightbox photos={photos} index={open} onClose={close} onPrev={prev} onNext={next} />}
      </AnimatePresence>
    </div>
  );
}
