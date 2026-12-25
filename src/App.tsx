import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AppHeader, TextScale } from './components/AppHeader';
import { useIsDesktop } from './hooks/useIsDesktop';
import {
  Church,
  ChurchDetailSheet,
  ChurchMapModule,
  createScheduleTimeContext,
  DAY_SHORT_LABELS,
  DayOfWeek,
  defaultChurchProvider,
  evaluateChurchesWithRust,
  evaluateChurchSchedules,
  EvaluatedChurch,
  GeoPoint,
  getLastRustEvalMs,
  haversineMeters,
  initRustWasmEngine,
  loadLastKnownLocation,
  MapFilterPreset,
  saveLastKnownLocation,
  URGENCY_PRIORITY,
} from './modules/church-map';
import { TodayFeedView } from './views/TodayFeedView';

const DEFAULT_SP_LOCATION: GeoPoint = {
  lat: -23.5986,
  lng: -46.6056,
  label: 'São Paulo, SP',
};

const SCALES: TextScale[] = ['normal', 'maior', 'grande'];

export const App: React.FC = () => {
  const isDesktop = useIsDesktop();
  const [showMobileListSheet, setShowMobileListSheet] = useState(false);
  const sheetTouchStartYRef = useRef<number | null>(null);
  // Boot instantâneo a partir do cache local do navegador (zero lista chumbada no código do site!)
  const [churches, setChurches] = useState<Church[]>(() =>
    defaultChurchProvider.getBundledChurchesSync()
  );
  const [isLoadingData, setIsLoadingData] = useState<boolean>(() =>
    defaultChurchProvider.getBundledChurchesSync().length === 0
  );
  const [selectedChurchId, setSelectedChurchId] = useState<string | null>(null);
  const [mapFilter, setMapFilter] = useState<MapFilterPreset>('today');
  const [mapSelectedDays, setMapSelectedDays] = useState<DayOfWeek[]>([]);
  // Só guarda localização REAL (GPS ou última posição real salva) — evita "ponto azul falso" em SP!
  const [userLocation, setUserLocation] = useState<GeoPoint | null>(
    () => loadLastKnownLocation()
  );
  const [exploredLocation, setExploredLocation] = useState<GeoPoint | null>(null);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [liveNow, setLiveNow] = useState<Date>(() => new Date());
  const [rustReady, setRustReady] = useState<boolean>(false);
  const [textScale, setTextScale] = useState<TextScale>(() => {
    try {
      const saved = localStorage.getItem('ccb_text_scale') as TextScale | null;
      return saved === 'maior' || saved === 'grande' ? saved : 'normal';
    } catch {
      return 'normal';
    }
  });

  const lastGpsRef = useRef<GeoPoint | null>(null);
  const gpsNoticeTimerRef = useRef<number | null>(null);

  const showTempGpsNotice = useCallback((msg: string) => {
    setGpsNotice(msg);
    if (gpsNoticeTimerRef.current) window.clearTimeout(gpsNoticeTimerRef.current);
    gpsNoticeTimerRef.current = window.setTimeout(() => setGpsNotice(null), 4800);
  }, []);

  useEffect(() => {
    return () => {
      if (gpsNoticeTimerRef.current) window.clearTimeout(gpsNoticeTimerRef.current);
    };
  }, []);

  // ESC fecha a gaveta da Lista de Hoje no mobile
  useEffect(() => {
    if (!showMobileListSheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowMobileListSheet(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showMobileListSheet]);

  useEffect(() => {
    document.documentElement.setAttribute('data-text-scale', textScale);
    try {
      localStorage.setItem('ccb_text_scale', textScale);
    } catch {
      // ignore
    }
  }, [textScale]);

  const decreaseText = useCallback(() => {
    setTextScale((prev) => SCALES[Math.max(0, SCALES.indexOf(prev) - 1)]);
  }, []);

  const increaseText = useCallback(() => {
    setTextScale((prev) => SCALES[Math.min(SCALES.length - 1, SCALES.indexOf(prev) + 1)]);
  }, []);

  // Motor compilado Rust/WASM (~49 KB)
  useEffect(() => {
    let active = true;
    initRustWasmEngine().then((ok) => {
      if (active && ok) setRustReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Atualiza relógio a cada 60s apenas quando a aba está visível (economiza CPU/bateria!)
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) setLiveNow(new Date());
    };
    const onVisibility = () => {
      if (!document.hidden) setLiveNow(new Date());
    };
    const id = window.setInterval(tick, 60000);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Carrega grade espacial 3×3 (~80 km) ao redor da última localização conhecida em ~50ms via Edge Cache!
  useEffect(() => {
    let cancelled = false;
    const bootCenter = loadLastKnownLocation() ?? DEFAULT_SP_LOCATION;
    defaultChurchProvider
      .getInitialChurchesForLocation(bootCenter)
      .then((loaded) => {
        if (!cancelled && loaded.length > 0) {
          setChurches(loaded);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingData(false);
      });

    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<Church[]>).detail;
      if (Array.isArray(detail)) setChurches(detail);
    };
    window.addEventListener('ccb-churches-updated', onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('ccb-churches-updated', onUpdated);
    };
  }, []);

  // GPS em 2 estágios: resposta rápida + refino silencioso (salva última localização para próximo boot em 0ms!)
  const requestGps = useCallback(
    (interactive = false) => {
      if (!('geolocation' in navigator)) {
        if (interactive) {
          showTempGpsNotice('Localização indisponível neste aparelho. Escolha sua cidade no topo.');
        }
        return;
      }

      const applyPos = (pos: GeolocationPosition) => {
        const next: GeoPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Minha localização',
        };
        setExploredLocation(null);
        setGpsNotice(null);
        const prev = lastGpsRef.current;
        if (prev && haversineMeters(prev, next) < 60) return;
        lastGpsRef.current = next;
        saveLastKnownLocation(next);
        setUserLocation(next);
      };

      const onError = (err: GeolocationPositionError) => {
        if (!interactive) return;
        if (err.code === err.PERMISSION_DENIED) {
          showTempGpsNotice('Localização bloqueada no navegador. Ative o GPS ou escolha sua cidade no topo.');
        } else {
          showTempGpsNotice('Não foi possível obter o GPS agora. Escolha sua cidade no topo.');
        }
      };

      navigator.geolocation.getCurrentPosition(applyPos, onError, {
        enableHighAccuracy: false,
        timeout: 3000,
        maximumAge: 300000,
      });

      navigator.geolocation.getCurrentPosition(applyPos, () => {}, {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 60000,
      });
    },
    [showTempGpsNotice]
  );

  const handleRequestGpsInteractive = useCallback(() => {
    requestGps(true);
  }, [requestGps]);

  useEffect(() => {
    requestGps(false);
    const onPermReady = () => requestGps(false);
    window.addEventListener('ccb-location-ready', onPermReady);
    return () => window.removeEventListener('ccb-location-ready', onPermReady);
  }, [requestGps]);

  // Usa a cidade explorada (ou GPS real, ou SP padrão só para ordenação inicial) como âncora de distância
  const distanceAnchor = exploredLocation ?? userLocation ?? DEFAULT_SP_LOCATION;
  const exploredLabel = exploredLocation?.label?.split('·')[0].split(',')[0].trim() || null;

  // Avaliação única em Rust/WASM
  const evaluatedItems = useMemo<EvaluatedChurch[]>(() => {
    if (rustReady) {
      const rustResult = evaluateChurchesWithRust(churches, distanceAnchor, liveNow);
      if (rustResult) {
        if (import.meta.env.DEV) {
          console.info(
            `[CCB Rust/WASM] ${rustResult.length} igrejas avaliadas em ${getLastRustEvalMs().toFixed(2)} ms`
          );
        }
        return rustResult;
      }
    }

    const timeCtx = createScheduleTimeContext(liveNow);
    return churches
      .map((church) => ({
        church,
        evaluation: evaluateChurchSchedules(church, timeCtx),
        distanceMeters: distanceAnchor
          ? haversineMeters(distanceAnchor, { lat: church.lat, lng: church.lng })
          : null,
      }))
      .sort((a, b) => {
        const uDiff = URGENCY_PRIORITY[a.evaluation.urgency] - URGENCY_PRIORITY[b.evaluation.urgency];
        if (uDiff !== 0) return uDiff;
        if (a.distanceMeters !== null && b.distanceMeters !== null) {
          return a.distanceMeters - b.distanceMeters;
        }
        return a.church.name.localeCompare(b.church.name);
      });
  }, [churches, liveNow, distanceAnchor, rustReady]);

  const selectedItem = useMemo(
    () => (selectedChurchId ? evaluatedItems.find((e) => e.church.id === selectedChurchId) ?? null : null),
    [evaluatedItems, selectedChurchId]
  );

  const handleOpenOnMap = useCallback((churchId: string) => {
    setShowMobileListSheet(false);
    setSelectedChurchId(churchId);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedChurchId(null);
  }, []);

  const handleOpenTodayList = useCallback(() => {
    setSelectedChurchId(null);
    setShowMobileListSheet(true);
  }, []);

  const handleFocusLocationChange = useCallback((pt: GeoPoint) => {
    setExploredLocation(pt);
    setGpsNotice(null);
  }, []);

  const listSheetTitle = useMemo(() => {
    if (mapFilter === 'all') return 'Todas as Comuns';
    if (mapFilter === 'days' && mapSelectedDays.length > 0) {
      const tomorrowDow = ((liveNow.getDay() + 1) % 7) as DayOfWeek;
      if (mapSelectedDays.length === 1 && mapSelectedDays[0] === tomorrowDow) {
        return 'Cultos de Amanhã';
      }
      return `Cultos (${mapSelectedDays.map((d) => DAY_SHORT_LABELS[d]).join(', ')})`;
    }
    return 'Cultos de Hoje';
  }, [mapFilter, mapSelectedDays, liveNow]);

  // LAYOUT DESKTOP (>= 860px): 2 colunas confortáveis (Lista / Ficha à esquerda + Mapa panorâmico à direita)
  if (isDesktop) {
    return (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'var(--ccb-canvas)',
          overflow: 'hidden',
        }}
      >
        <AppHeader
          title="Cultos CCB · Mapa de Cultos"
          textScale={textScale}
          onDecreaseText={decreaseText}
          onIncreaseText={increaseText}
          showBrandIcon
        />

        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'row' }}>
          {/* Barra lateral esquerda fixa (Lista de Hoje OU Ficha da Comum selecionada) */}
          <aside
            aria-label="Lista de comuns e detalhes"
            style={{
              width: 405,
              maxWidth: '42vw',
              flexShrink: 0,
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              borderRight: '1px solid var(--ccb-border)',
              backgroundColor: 'var(--ccb-canvas)',
              overflow: 'hidden',
              zIndex: 25,
            }}
          >
            {selectedItem ? (
              <ChurchDetailSheet
                item={selectedItem}
                userLocation={userLocation}
                onClose={handleCloseDetail}
                variant="panel"
              />
            ) : (
              <TodayFeedView
                churches={churches}
                items={evaluatedItems}
                onOpenOnMap={handleOpenOnMap}
                locationLabel={exploredLabel}
                filter={mapFilter}
                selectedDays={mapSelectedDays}
                referenceNow={liveNow}
              />
            )}
          </aside>

          {/* Mapa ocupando toda a área restante do monitor */}
          <main style={{ flex: 1, minWidth: 0, height: '100%', position: 'relative' }}>
            <ChurchMapModule
              provider={defaultChurchProvider}
              churches={churches}
              evaluatedChurches={evaluatedItems}
              isVisible
              layoutMode="desktop"
              isLoading={isLoadingData}
              referenceNow={liveNow}
              userLocation={userLocation}
              onRequestLocation={handleRequestGpsInteractive}
              selectedChurchId={selectedChurchId}
              onSelectChurch={setSelectedChurchId}
              filter={mapFilter}
              onFilterChange={setMapFilter}
              selectedDays={mapSelectedDays}
              onSelectedDaysChange={setMapSelectedDays}
              onFocusLocationChange={handleFocusLocationChange}
              statusNotice={gpsNotice}
            />
          </main>
        </div>
      </div>
    );
  }

  // LAYOUT MOBILE (< 860px) — Proposta 2: Mapa de ponta a ponta + topo flutuante + gaveta puxável!
  return (
    <div
      style={{
        height: '100%',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--ccb-canvas)',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      <h1 className="ccb-sr-only">Cultos CCB · Mapa de Cultos</h1>
      <main style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' }}>
        <ChurchMapModule
          provider={defaultChurchProvider}
          churches={churches}
          evaluatedChurches={evaluatedItems}
          isVisible
          layoutMode="mobile"
          isLoading={isLoadingData}
          referenceNow={liveNow}
          userLocation={userLocation}
          onRequestLocation={handleRequestGpsInteractive}
          selectedChurchId={selectedChurchId}
          onSelectChurch={setSelectedChurchId}
          filter={mapFilter}
          onFilterChange={setMapFilter}
          selectedDays={mapSelectedDays}
          onSelectedDaysChange={setMapSelectedDays}
          textScale={textScale}
          onDecreaseText={decreaseText}
          onIncreaseText={increaseText}
          onOpenTodayList={handleOpenTodayList}
          onFocusLocationChange={handleFocusLocationChange}
          statusNotice={gpsNotice}
        />

        {/* Gaveta expandida da Lista (sincronizada com Hoje / Dias / Todas) */}
        {showMobileListSheet && (
          <div
            onClick={() => setShowMobileListSheet(false)}
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 45,
              backgroundColor: 'rgba(26, 29, 32, 0.38)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-label={listSheetTitle}
              onClick={(e) => e.stopPropagation()}
              style={{
                height: '84%',
                maxHeight: '86dvh',
                backgroundColor: 'var(--ccb-card)',
                borderTopLeftRadius: 'var(--ccb-radius-xl)',
                borderTopRightRadius: 'var(--ccb-radius-xl)',
                boxShadow: 'var(--ccb-shadow-sheet)',
                borderTop: '1px solid var(--ccb-border)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                paddingBottom: 'env(safe-area-inset-bottom, 0px)',
              }}
            >
              {/* Alça de puxar para baixo + cabeçalho limpo */}
              <div
                onTouchStart={(e) => {
                  sheetTouchStartYRef.current = e.touches[0]?.clientY ?? null;
                }}
                onTouchEnd={(e) => {
                  const startY = sheetTouchStartYRef.current;
                  sheetTouchStartYRef.current = null;
                  const endY = e.changedTouches[0]?.clientY;
                  if (startY !== null && endY !== undefined && endY - startY > 42) {
                    setShowMobileListSheet(false);
                  }
                }}
                style={{
                  padding: '8px 14px 10px',
                  borderBottom: '1px solid var(--ccb-border)',
                  backgroundColor: 'var(--ccb-card)',
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}>
                  <div
                    style={{
                      width: 42,
                      height: 4,
                      borderRadius: 999,
                      backgroundColor: 'var(--ccb-border)',
                    }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <h2
                    style={{
                      margin: 0,
                      fontSize: '1.1rem',
                      fontWeight: 700,
                      color: 'var(--ccb-navy)',
                    }}
                  >
                    {listSheetTitle}
                  </h2>

                  <button
                    type="button"
                    onClick={() => setShowMobileListSheet(false)}
                    aria-label="Voltar ao mapa"
                    style={{
                      minHeight: 36,
                      padding: '0 10px',
                      borderRadius: '999px',
                      border: '1px solid var(--ccb-border)',
                      backgroundColor: 'var(--ccb-tile-bg)',
                      color: 'var(--ccb-navy)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <X size={16} />
                    Mapa
                  </button>
                </div>
              </div>

              <TodayFeedView
                churches={churches}
                items={evaluatedItems}
                onOpenOnMap={handleOpenOnMap}
                variant="sheet"
                locationLabel={exploredLabel}
                onExploreOtherDays={() => setShowMobileListSheet(false)}
                filter={mapFilter}
                selectedDays={mapSelectedDays}
                referenceNow={liveNow}
              />
            </section>
          </div>
        )}
      </main>
    </div>
  );
};
