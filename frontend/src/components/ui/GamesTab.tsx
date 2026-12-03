"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Box, Gamepad2, Flag } from "lucide-react";
import { useLocale } from "@/contexts/LocaleContext";

// «Виртуальный тест-драйв»: в каких играх присутствует модель.
// Акцент — гоночные симуляторы: в них автомобили воссозданы в 3D, их можно рассмотреть со всех сторон и проехать за рулём.
// Показываем только соответствия «модель → игры» (название и год игры); вид игры определяется по названию (src/lib/racing-games.ts).

type Kind = "sim" | "racing" | "other";

interface GameRow {
  title: string;
  year: number | null;
  kind: Kind;
  generations: { id: string; label: string; year?: number }[];
}

interface GamesResponse {
  available: boolean;
  covered: boolean;
  multiGeneration: boolean;
  games: GameRow[];
  counts: { total: number; sim: number; racing: number; other: number };
}

async function fetchGames(slug: string): Promise<GamesResponse> {
  const res = await fetch(`/api/models/${encodeURIComponent(slug)}/games`);
  if (!res.ok && res.status !== 404) throw new Error(`games ${res.status}`);
  return res.json();
}

const OTHER_PREVIEW = 12;

function GameCard({ g, showGen }: { g: GameRow; showGen: boolean }) {
  const { t } = useLocale();
  return (
    <div className="glass rounded-2xl border border-border p-4 flex flex-col gap-2" data-testid="game-card">
      <div className="flex items-start justify-between gap-3">
        <h4 className="font-display font-bold text-text-primary leading-snug">{g.title}</h4>
        {g.year ? <span className="text-sm text-text-muted shrink-0">{g.year}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={g.kind === "sim" ? "badge-primary" : "badge-surface"}>
          {g.kind === "sim" ? t("model.gamesKindSim") : t("model.gamesKindRacing")}
        </span>
        {showGen && g.generations.map(gen => (
          <span key={gen.id} className="badge-surface">{gen.label}</span>
        ))}
      </div>
    </div>
  );
}

export default function GamesTab({ slug, modelName }: { slug: string; modelName: string }) {
  const { t } = useLocale();
  const [showAll, setShowAll] = useState(false);
  const { data, isLoading } = useQuery<GamesResponse>({
    queryKey: ["model-games", slug],
    queryFn: () => fetchGames(slug),
    enabled: !!slug,
    staleTime: 10 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <div className="max-w-5xl space-y-4" data-testid="games-loading">
        <div className="h-28 skeleton rounded-2xl" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => <div key={i} className="h-24 skeleton rounded-2xl" />)}
        </div>
      </div>
    );
  }

  const racing = (data?.games ?? []).filter(g => g.kind !== "other");
  const other = (data?.games ?? []).filter(g => g.kind === "other");
  const visibleOther = showAll ? other : other.slice(0, OTHER_PREVIEW);

  return (
    <div className="max-w-5xl space-y-8" data-testid="games-tab">
      {/* Вводный блок с акцентом на симуляторы и 3D */}
      <div className="glass rounded-2xl border border-border p-6 flex gap-5">
        <div className="shrink-0 w-12 h-12 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center">
          <Box className="w-6 h-6 text-primary" />
        </div>
        <div className="space-y-2">
          <h3 className="font-display text-2xl font-bold text-text-primary">{t("model.gamesTitle")}</h3>
          <p className="text-text-secondary">{t("model.gamesLead", { model: modelName })}</p>
          {data?.available && (
            <p className="text-sm text-text-muted flex items-center gap-2">
              <Gamepad2 className="w-4 h-4" />
              {t("model.gamesStats", { total: data.counts.total, racing: data.counts.sim + data.counts.racing })}
            </p>
          )}
        </div>
      </div>

      {!data?.available && (
        <div className="glass rounded-2xl border border-border p-10 text-center text-text-muted">
          <Gamepad2 className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="text-text-secondary mb-1">{data?.covered === false ? t("model.gamesPending") : t("model.gamesEmpty")}</p>
          <p className="text-sm">{data?.covered === false ? t("model.gamesPendingHint") : t("model.gamesEmptyHint")}</p>
        </div>
      )}

      {racing.length > 0 && (
        <section>
          <h3 className="flex items-center gap-2 font-display text-lg font-bold text-text-primary mb-4">
            <Flag className="w-5 h-5 text-primary" />
            {t("model.gamesSectionRacing")}
            <span className="text-sm font-normal text-text-muted">{racing.length}</span>
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {racing.map(g => <GameCard key={`${g.title}|${g.year}`} g={g} showGen={!!data?.multiGeneration} />)}
          </div>
        </section>
      )}

      {other.length > 0 && (
        <section>
          <h3 className="flex items-center gap-2 font-display text-lg font-bold text-text-primary mb-4">
            <Gamepad2 className="w-5 h-5 text-text-muted" />
            {t("model.gamesSectionOther")}
            <span className="text-sm font-normal text-text-muted">{other.length}</span>
          </h3>
          <ul className="glass rounded-2xl border border-border divide-y divide-border">
            {visibleOther.map(g => (
              <li key={`${g.title}|${g.year}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="text-text-primary">
                  {g.title}
                  {data?.multiGeneration && g.generations.length > 0 && (
                    <span className="ml-2 text-xs text-text-muted">{g.generations.map(x => x.label).join(", ")}</span>
                  )}
                </span>
                <span className="shrink-0 text-text-muted">{g.year ?? ""}</span>
              </li>
            ))}
          </ul>
          {other.length > OTHER_PREVIEW && (
            <button onClick={() => setShowAll(v => !v)} className="btn-ghost mt-3 text-sm">
              {showAll ? t("model.gamesCollapse") : t("model.gamesShowAll", { count: other.length })}
            </button>
          )}
        </section>
      )}

      {/* Честное предупреждение: список составлен автоматически и может быть неполным */}
      {data?.available && <p className="text-xs text-text-muted">{t("model.gamesNote")}</p>}
    </div>
  );
}
