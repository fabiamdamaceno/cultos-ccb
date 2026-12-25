import React, { useDeferredValue, useMemo, useState } from 'react';
import { Home, Search, X } from 'lucide-react';
import {
  Church,
  DAY_SHORT_LABELS,
  DayOfWeek,
  EvaluatedChurch,
  formatDistance,
  getScheduleForDays,
  isRustWasmReady,
  MapFilterPreset,
  matchesFilterPreset,
  searchTodayIdsWithRust,
  SERVICE_TYPE_LABELS,
} from '../modules/church-map';

interface TodayFeedViewProps {
  churches: Church[];
  items: EvaluatedChurch[];
  onOpenOnMap: (churchId: string) => void;
  /** 'page' = cartão completo (desktop/aba); 'sheet' = encaixado na gaveta mobile sem borda dupla */
  variant?: 'page' | 'sheet';
  /** Nome opcional da cidade explorada para deixar clara a referência de distância */
  locationLabel?: string | null;
  /** Atalho opcional para fechar a lista e ver outros dias no mapa quando os cultos de hoje encerraram */
  onExploreOtherDays?: () => void;
  /** Filtro sincronizado com os chips do mapa (Hoje / Dias / Todas) */
  filter?: MapFilterPreset;
  selectedDays?: DayOfWeek[];
  referenceNow?: Date;
}

const PAGE_SIZE = 10;

const TodayFeedViewInner: React.FC<TodayFeedViewProps> = ({
  churches,
  items,
  onOpenOnMap,
  variant = 'page',
  locationLabel = null,
  onExploreOtherDays,
  filter = 'today',
  selectedDays = [],
  referenceNow,
}) => {
  const isSheet = variant === 'sheet';
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const todayDow = (referenceNow ?? new Date()).getDay() as DayOfWeek;
  const isTodayOnly = filter === 'today';
  const daysShortSummary = useMemo(
    () => selectedDays.map((d) => DAY_SHORT_LABELS[d]).join(', '),
    [selectedDays]
  );

  // Mapa rápido ID -> EvaluatedChurch respeitando o filtro ativo (Hoje / Dias / Todas)
  const { indexedItems, byId } = useMemo(() => {
    const useRustTodaySearch = isTodayOnly && isRustWasmReady();
    const out: Array<{ item: EvaluatedChurch; haystack: string }> = [];
    const map = new Map<string, EvaluatedChurch>();
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!matchesFilterPreset(item.church, item.evaluation, filter, selectedDays)) continue;
      const c = item.church;
      map.set(c.id, item);
      if (!useRustTodaySearch) {
        out.push({
          item,
          haystack: `${c.name} ${c.neighborhood} ${c.city} ${c.address}`
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase(),
        });
      }
    }
    if (!useRustTodaySearch) {
      out.sort((a, b) => (a.item.distanceMeters ?? Infinity) - (b.item.distanceMeters ?? Infinity));
    }
    return { indexedItems: out, byId: map };
  }, [items, filter, selectedDays, isTodayOnly]);

  // Ordenado por distância (mais perto primeiro) + busca sem acento (via Rust/WASM em Hoje, ou JS rápido em Dias/Todas)
  const filteredItems = useMemo(() => {
    const trimmed = deferredQuery.trim();
    if (isTodayOnly) {
      const rustIds = searchTodayIdsWithRust(churches, trimmed);
      if (rustIds !== null) {
        const hits: EvaluatedChurch[] = [];
        for (let i = 0; i < rustIds.length; i++) {
          const hit = byId.get(rustIds[i]);
          if (hit) hits.push(hit);
        }
        return hits;
      }
    }

    if (!trimmed) return indexedItems.map((e) => e.item);
    const q = trimmed
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const matches: EvaluatedChurch[] = [];
    for (let i = 0; i < indexedItems.length; i++) {
      if (indexedItems[i].haystack.includes(q)) {
        matches.push(indexedItems[i].item);
      }
    }
    return matches;
  }, [churches, indexedItems, byId, deferredQuery, isTodayOnly]);

  const filterContextSuffix = useMemo(() => {
    if (filter === 'days' && selectedDays.length > 0) return ` (${daysShortSummary})`;
    if (filter === 'all') return '';
    return ' com culto hoje';
  }, [filter, selectedDays.length, daysShortSummary]);

  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: isSheet ? 'var(--ccb-card)' : 'var(--ccb-canvas)',
        padding: isSheet ? 0 : '0.75rem',
      }}
    >
      {/* Cartão branco oficial com busca simples + lista paginada */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          backgroundColor: 'var(--ccb-card)',
          borderRadius: isSheet ? 0 : 12,
          border: isSheet ? 'none' : '1px solid var(--ccb-border)',
          boxShadow: isSheet ? 'none' : 'var(--ccb-shadow-card)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Caixa Pesquisar (igual ao app oficial) */}
        <div
          style={{
            padding: '0.75rem 0.85rem',
            borderBottom: '1px solid var(--ccb-tile-bg)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div
            className="ccb-search-box"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '0.35rem 0.5rem 0.35rem 0.8rem',
              borderRadius: 8,
              border: '1px solid var(--ccb-border)',
              backgroundColor: 'var(--ccb-card)',
              boxShadow: '0 1px 4px rgba(0, 0, 0, 0.06)',
            }}
          >
            <Search size={18} color="var(--ccb-text-muted)" aria-hidden="true" />
            <input
              aria-label="Buscar bairro ou igreja"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Buscar bairro ou igreja..."
              style={{
                flex: 1,
                minHeight: 36,
                border: 'none',
                outline: 'none',
                background: 'transparent',
                fontSize: '0.94rem',
                color: 'var(--ccb-text-primary)',
              }}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Limpar busca"
                style={{
                  minWidth: 36,
                  minHeight: 36,
                  borderRadius: '999px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--ccb-text-muted)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={17} />
              </button>
            )}
          </div>

          <div style={{ fontSize: '0.8rem', color: 'var(--ccb-text-muted)', fontWeight: 500 }}>
            {query.trim()
              ? `${filteredItems.length} ${filteredItems.length === 1 ? 'igreja encontrada' : 'igrejas encontradas'}${filterContextSuffix}`
              : locationLabel
              ? `Mais próximas de ${locationLabel}${filterContextSuffix} · selecione para ver no mapa`
              : `Mais próximas da região${filterContextSuffix} · selecione para ver no mapa`}
          </div>
        </div>

        {/* Lista limpa no estilo oficial CCB */}
        <div className="ccb-scroll" style={{ flex: 1, overflowY: 'auto', padding: '0.25rem 0.85rem 1rem' }}>
          {filteredItems.length === 0 ? (
            <div
              style={{
                padding: '2rem 1rem',
                textAlign: 'center',
                color: 'var(--ccb-text-muted)',
                fontSize: '0.92rem',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div>
                {query.trim()
                  ? `Nenhuma igreja${filterContextSuffix} encontrada para esta busca.`
                  : filter === 'today'
                  ? 'Os cultos de hoje já encerraram nesta região. Use «Dias ▾» ou «Todas» no mapa para ver os próximos cultos.'
                  : 'Nenhuma comum encontrada nesta região para o filtro atual.'}
              </div>
              {!query.trim() && onExploreOtherDays && (
                <button
                  type="button"
                  onClick={onExploreOtherDays}
                  style={{
                    minHeight: 42,
                    padding: '0.5rem 1rem',
                    borderRadius: 10,
                    border: '1.5px solid var(--ccb-navy)',
                    backgroundColor: 'var(--ccb-cue-today-soft)',
                    color: 'var(--ccb-navy)',
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Voltar ao mapa para ver outros dias
                </button>
              )}
            </div>
          ) : (
            <>
              {filteredItems.slice(0, visibleCount).map((item) => {
                const isLive = item.evaluation.urgency === 'live';
                const isSoon = item.evaluation.urgency === 'soon';
                const showSelectedDaySchedule =
                  filter === 'days' && selectedDays.length > 0 && !selectedDays.includes(todayDow);
                const daySched = showSelectedDaySchedule
                  ? getScheduleForDays(item.church, selectedDays)
                  : null;
                const rowSubtitle = daySched
                  ? `${SERVICE_TYPE_LABELS[daySched.type]} às ${daySched.startTime}${
                      daySched.recurrenceNote ? ` (${daySched.recurrenceNote})` : ''
                    }`
                  : item.evaluation.statusLabel;
                const iconColor = showSelectedDaySchedule
                  ? '#3E6787'
                  : isLive
                  ? 'var(--ccb-cue-live)'
                  : isSoon
                  ? 'var(--ccb-cue-soon)'
                  : '#A7B4C4';
                const statusColor = showSelectedDaySchedule
                  ? 'var(--ccb-navy)'
                  : isLive
                  ? 'var(--ccb-cue-live)'
                  : isSoon
                  ? 'var(--ccb-cue-soon)'
                  : 'var(--ccb-text-muted)';

                return (
                  <button
                    key={item.church.id}
                    type="button"
                    className="ccb-list-row"
                    onClick={() => onOpenOnMap(item.church.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      border: 'none',
                      borderBottom: '1px solid var(--ccb-tile-bg)',
                      background: 'transparent',
                      padding: '0.8rem 0.25rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <Home size={24} color={iconColor} fill={iconColor} style={{ flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'baseline',
                          gap: 8,
                        }}
                      >
                        <span
                          style={{
                            fontSize: '0.98rem',
                            fontWeight: 600,
                            color: 'var(--ccb-text-primary)',
                          }}
                        >
                          {item.church.name}
                        </span>
                        {item.distanceMeters !== null && (
                          <span
                            style={{
                              fontSize: '0.8rem',
                              fontWeight: 600,
                              color: 'var(--ccb-text-muted)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {formatDistance(item.distanceMeters)}
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: '0.84rem',
                          fontWeight: !showSelectedDaySchedule && (isLive || isSoon) ? 700 : 400,
                          color: statusColor,
                          marginTop: 2,
                        }}
                      >
                        {rowSubtitle}
                      </div>
                    </div>
                  </button>
                );
              })}

              {filteredItems.length > visibleCount && (
                <div
                  style={{
                    marginTop: 14,
                    marginBottom: 4,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: '0.78rem', color: 'var(--ccb-text-muted)', textAlign: 'center' }}>
                    Mostrando as {Math.min(visibleCount, filteredItems.length)} de {filteredItems.length} mais próximas
                  </div>
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                    style={{
                      width: '100%',
                      minHeight: 46,
                      borderRadius: 10,
                      border: 'none',
                      backgroundColor: 'var(--ccb-chrome)',
                      color: 'var(--ccb-navy)',
                      fontSize: '0.9rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Ver mais igrejas próximas ▾
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export const TodayFeedView = React.memo(TodayFeedViewInner);
