"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { ChevronLeft, Network, BarChart3, Layers, Info, Sparkles, MessagesSquare, Gamepad2 } from "lucide-react";
import { useModel, useModelGenerations, useModelEvolution, useAnalysis } from "@/lib/api";
import { useDemoModel } from "@/lib/demo-data";
import { useLocale } from "@/contexts/LocaleContext";
import Timeline from "@/components/ui/Timeline";
import AIAnalysisPanel from "@/components/ui/AIAnalysisPanel";
import GenerationCard from "@/components/ui/GenerationCard";
import PhotoGallery from "@/components/ui/PhotoGallery";
import NextGenDesigner from "@/components/ui/NextGenDesigner";
import GamesTab from "@/components/ui/GamesTab";
import dynamic from "next/dynamic";

const EvolutionGraph = dynamic(() => import("@/components/graph/EvolutionGraph"), { ssr: false });

// ─── Tab types ────────────────────────────────────────────────────────────────

type TabId = "timeline" | "graph" | "gallery" | "games" | "analysis" | "nextgen";

// ─── Tag humanizer ────────────────────────────────────────────────────────────

const TAG_RU: Record<string, string> = {
  sedan: 'Седан', suv: 'Кроссовер', coupe: 'Купе', hatchback: 'Хэтчбек',
  wagon: 'Универсал', convertible: 'Кабриолет', pickup: 'Пикап', van: 'Фургон',
  minivan: 'Минивэн', roadster: 'Родстер', supercar: 'Суперкар', hypercar: 'Гиперкар',
  premium_compact: 'Премиум-компакт', sports: 'Спорткар', sports_car: 'Спорткар',
  luxury: 'Люкс', premium: 'Премиум', mainstream: 'Массовый', compact: 'Компакт',
  midsize: 'Средний класс', fullsize: 'Представительский', electric: 'Электро',
  suv_compact: 'Компактный SUV', suv_midsize: 'Средний SUV', suv_fullsize: 'Крупный SUV',
  sport_coupe: 'Спорт-купе', executive: 'Представительский', city_car: 'Городской',
};

function humanizeTag(value: string | undefined | null, isRu: boolean): string {
  if (!value) return '';
  const key = value.toLowerCase();
  if (isRu && TAG_RU[key]) return TAG_RU[key];
  return value.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
}

// ─── NFT Sketch Card ──────────────────────────────────────────────────────────

const NFT_RARITY: Array<{ tags: string[]; segments: string[]; label: string; labelRu: string; clr: string; glow: string }> = [
  { tags: ['hypercar','formula','f1','lmp','dtm','race-car'], segments: [], label: 'LEGENDARY', labelRu: 'Легендарный', clr: '#f59e0b', glow: '0 0 32px rgba(245,158,11,0.6)' },
  { tags: ['classic','rally','supercar','sports_car'], segments: ['sports'], label: 'EPIC', labelRu: 'Эпический', clr: '#a855f7', glow: '0 0 32px rgba(168,85,247,0.5)' },
  { tags: ['turbo','coupe','sport_coupe','roadster'], segments: ['premium'], label: 'RARE', labelRu: 'Редкий', clr: '#3b82f6', glow: '0 0 32px rgba(59,130,246,0.4)' },
];

function getNftRarity(tags: string[] = [], segment = '', bodyType = '') {
  const all = [...tags, segment, bodyType].map(s => s?.toLowerCase?.() ?? '');
  for (const tier of NFT_RARITY) {
    if (tier.tags.some(t => all.includes(t)) || tier.segments.some(s => all.includes(s))) return tier;
  }
  return { label: 'COMMON', labelRu: 'Обычный', clr: '#6b7280', glow: '0 0 16px rgba(107,114,128,0.3)' };
}

function NftSketchCard({ slug, model, isRu }: { slug: string; model: { tags?: string[]; segment?: string; bodyType?: string; fullName?: string; name?: string; brand?: { name?: string } }; isRu: boolean }) {
  const [visible, setVisible] = React.useState(true);
  const rarity = getNftRarity(model.tags, model.segment, model.bodyType);
  const displayName = model.fullName ?? `${model.brand?.name ?? ''} ${model.name ?? ''}`.trim();
  const mintLabel = isRu ? 'Минт NFT' : 'Mint NFT';
  const collectionLabel = isRu ? 'Genesis Collection' : 'Genesis Collection';
  const comingSoonLabel = isRu ? 'Скоро' : 'Coming soon';

  if (!visible) return null;

  return (
    <div className="hidden md:flex flex-shrink-0 items-center justify-center">
      <div className="relative group" style={{ width: 280 }}>
        {/* Outer glow matching rarity */}
        <div className="absolute -inset-2 rounded-2xl opacity-60 blur-xl transition-opacity group-hover:opacity-90"
          style={{ background: rarity.clr, opacity: 0.18 }} />

        {/* Card */}
        <div className="relative rounded-2xl overflow-hidden border"
          style={{ borderColor: rarity.clr + '55', boxShadow: rarity.glow, background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(12px)' }}>

          {/* Artwork */}
          <div className="relative bg-black overflow-hidden" style={{ height: 180 }}>
            <img
              src={`/images/sketches/${slug}.png`}
              alt={displayName}
              className="w-full h-full object-cover"
              style={{ mixBlendMode: 'screen', opacity: 0.9 }}
              onError={() => setVisible(false)}
            />
            {/* Rarity badge */}
            <div className="absolute top-2 right-2 px-2 py-0.5 rounded text-[10px] font-black tracking-widest"
              style={{ background: rarity.clr + '22', border: `1px solid ${rarity.clr}88`, color: rarity.clr }}>
              {isRu ? rarity.labelRu : rarity.label}
            </div>
            {/* Top label */}
            <div className="absolute top-2 left-2 text-[9px] font-bold tracking-widest opacity-50 text-white uppercase">
              {collectionLabel}
            </div>
          </div>

          {/* Metadata strip */}
          <div className="px-4 py-3 flex flex-col gap-2" style={{ borderTop: `1px solid ${rarity.clr}33` }}>
            <div>
              <div className="text-[10px] text-gray-500 uppercase tracking-widest">AutoEvoFlow</div>
              <div className="text-sm font-bold text-white leading-tight">{displayName}</div>
            </div>

            {/* Price + CTA */}
            <div className="flex items-center justify-between mt-1">
              <div>
                <div className="text-[9px] text-gray-500 uppercase tracking-wider">{comingSoonLabel}</div>
                <div className="text-base font-black" style={{ color: rarity.clr }}>NFT</div>
              </div>
              <button
                className="px-3 py-1.5 rounded-lg text-xs font-bold tracking-wide cursor-default"
                style={{ background: rarity.clr + '22', border: `1px solid ${rarity.clr}66`, color: rarity.clr }}>
                {mintLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Spec Table ───────────────────────────────────────────────────────────────

function SpecRow({ label, value }: { label: string; value: string | number | undefined }) {
  if (value === undefined || value === null) return null;
  return (
    <div className="flex items-center justify-between py-2 border-b border-border last:border-0">
      <span className="text-text-muted text-sm">{label}</span>
      <span className="text-text-primary text-sm font-medium">{value}</span>
    </div>
  );
}

// ─── Skeleton ─────────────────────────────────────────────────────────────────

function ModelPageSkeleton() {
  return (
    <div className="min-h-screen">
      <div className="h-56 skeleton rounded-none" />
      <div className="max-w-7xl mx-auto px-6 py-12 space-y-6">
        {[...Array(3)].map((_, i) => <div key={i} className="h-40 skeleton rounded-2xl" />)}
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ModelPage({ params }: { params: { slug: string } }) {
  const { slug } = params;
  const { t, locale } = useLocale();
  const isRu = locale === 'ru';
  const [activeTab, setActiveTab] = useState<TabId>("timeline");

  const TABS: { id: TabId; label: string; icon: React.ElementType }[] = [
    { id: "timeline", label: t("model.tabTimeline"), icon: Layers },
    { id: "graph",    label: t("model.tabGraph"),    icon: Network },
    { id: "gallery",  label: t("model.tabGallery"),  icon: BarChart3 },
    { id: "games",    label: t("model.tabGames"),    icon: Gamepad2 },
    { id: "analysis", label: t("model.tabAnalysis"), icon: Info },
    { id: "nextgen",  label: t("model.tabNextgen"),  icon: Sparkles },
  ];

  const { data: apiModel, isLoading } = useModel(slug);
  const { data: apiGenerations } = useModelGenerations(slug);
  const { data: evolutionGraph } = useModelEvolution(slug);
  const { data: apiAnalysis } = useAnalysis("model", slug, "design_evolution", { enabled: !!slug });

  // Fallback to scraped static JSON when backend is unavailable
  const { data: demoData, loading: demoLoading } = useDemoModel(slug);
  const model       = apiModel       ?? demoData?.model;
  const generations = apiGenerations ?? demoData?.generations ?? [];
  const analysis    = apiAnalysis    ?? demoData?.analysis;

  if (isLoading || demoLoading) return <ModelPageSkeleton />;

  if (!model) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="glass rounded-2xl p-12 border border-danger/30 text-center">
          <h2 className="font-display text-2xl font-bold text-danger mb-3">{t("model.notFound")}</h2>
          <Link href="/brands" className="btn-secondary">{t("model.browseAll")}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      {/* ── Hero ──────────────────────────────────────────────────────────── */}
      <motion.section
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="relative py-16 border-b border-border bg-surface/30"
      >
        <div className="absolute inset-0 bg-gradient-radial from-primary/5 via-transparent to-transparent" />

        <div className="relative max-w-7xl mx-auto px-6">
          {/* Breadcrumb */}
          <div className="flex items-center gap-2 text-sm text-text-muted mb-6">
            <Link href="/" className="hover:text-primary transition-colors">{t("model.home")}</Link>
            <ChevronLeft className="w-3 h-3 rotate-180" />
            {model.brand && (
              <>
                <Link href={`/brand/${model.brand.slug}`} className="hover:text-primary transition-colors">
                  {model.brand.name}
                </Link>
                <ChevronLeft className="w-3 h-3 rotate-180" />
              </>
            )}
            <span className="text-text-primary">{model.name}</span>
          </div>

          <div className="flex flex-col md:flex-row md:items-center gap-10">
            {/* ── Left: model info ── */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-3">
                <span className="badge-primary">{humanizeTag(model.bodyType, isRu)}</span>
                <span className="badge-surface">{humanizeTag(model.segment, isRu)}</span>
                {!model.isActive && <span className="badge-surface opacity-60">{t("model.discontinued")}</span>}
              </div>
              <h1 className="font-display text-5xl md:text-6xl font-black text-text-primary">
                {model.brand?.name && (
                  <span className="text-primary">{model.brand.name} </span>
                )}
                {model.name}
              </h1>
              <p className="text-text-secondary mt-3 max-w-xl">{model.description}</p>

              <div className="flex gap-6 mt-6 text-center">
                <div>
                  <div className="font-display text-3xl font-bold text-primary">{model.startYear}</div>
                  <div className="text-xs text-text-muted">{t("model.introduced")}</div>
                </div>
                {model.endYear && (
                  <div>
                    <div className="font-display text-3xl font-bold text-gold">{model.endYear}</div>
                    <div className="text-xs text-text-muted">{t("model.ended")}</div>
                  </div>
                )}
                <div>
                  <div className="font-display text-3xl font-bold text-success">{model.generationCount}</div>
                  <div className="text-xs text-text-muted">{t("model.generationsLabel")}</div>
                </div>
              </div>
            </div>

            {/* ── Right: NFT Card ── */}
            <NftSketchCard slug={slug} model={model} isRu={isRu} />
          </div>
        </div>
      </motion.section>

      {/* ── Tabs ──────────────────────────────────────────────────────────── */}
      <div className="sticky top-16 z-30 bg-background/80 backdrop-blur-xl border-b border-border">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex gap-1 py-2">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200
                  ${activeTab === tab.id
                    ? "bg-primary/15 text-primary border border-primary/30"
                    : "text-text-secondary hover:text-text-primary hover:bg-white/5"
                  }`}
              >
                <tab.icon className="w-4 h-4" />
                {tab.label}
              </button>
            ))}
            {/* Обсуждение этой модели в сообществе (темы, привязанные к модели, из всех каналов) */}
            <Link
              href={`/community/all?model=${encodeURIComponent(slug)}`}
              className="ml-auto flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-text-secondary
                hover:text-text-primary hover:bg-white/5 transition-all duration-200"
            >
              <MessagesSquare className="w-4 h-4" />
              {t("model.discuss")}
            </Link>
          </div>
        </div>
      </div>

      {/* ── Tab Content ───────────────────────────────────────────────────── */}
      <div className="max-w-7xl mx-auto px-6 py-10">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.25 }}
          >
            {/* Timeline Tab */}
            {activeTab === "timeline" && generations && (
              <Timeline
                generations={generations}
                orientation="horizontal"
                modelSlug={model?.slug}
              />
            )}

            {/* Evolution Graph Tab */}
            {activeTab === "graph" && (
              <div className="glass rounded-2xl border border-border overflow-hidden" style={{ height: 560 }}>
                {evolutionGraph ? (
                  <EvolutionGraph data={evolutionGraph} />
                ) : (
                  <div className="flex items-center justify-center h-full text-text-muted">
                    <div className="text-center">
                      <Network className="w-12 h-12 mx-auto mb-3 opacity-30" />
                      <p>{t("model.noGraph")}</p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Gallery Tab */}
            {activeTab === "gallery" && generations && (
              <PhotoGallery slug={slug} generations={generations} />
            )}

            {/* Games Tab: «Виртуальный тест-драйв» — в каких играх встречается модель */}
            {activeTab === "games" && (
              <GamesTab slug={slug} modelName={`${model.brand?.name ?? ""} ${model.name}`.trim()} />
            )}

            {/* AI Analysis Tab */}
            {activeTab === "analysis" && (
              <div className="max-w-3xl">
                {analysis ? (
                  <AIAnalysisPanel analysis={analysis} />
                ) : (
                  <div className="glass rounded-2xl p-12 border border-border text-center text-text-muted">
                    <Info className="w-12 h-12 mx-auto mb-3 opacity-30" />
                    <p>{t("model.noAnalysis")}</p>
                  </div>
                )}
              </div>
            )}

            {/* Next-Gen AI Tab */}
            {activeTab === "nextgen" && (() => {
              const last = generations[generations.length - 1];
              return (
                <div className="max-w-4xl">
                  <NextGenDesigner
                    slug={slug}
                    brandName={model.brand?.name ?? ""}
                    modelName={model.name}
                    lastYear={last?.startYear ?? model.startYear}
                    lastHp={last?.specs?.horsepower}
                    engineType={last?.engineTypes?.[0]}
                    notes={last?.description ? [last.description] : undefined}
                  />
                </div>
              );
            })()}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
