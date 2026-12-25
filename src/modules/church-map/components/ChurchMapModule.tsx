import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ChevronUp, Crosshair, HelpCircle, List, MapPin, Search, X } from 'lucide-react';
import { defaultChurchProvider } from '../data/compositeProvider';
import { BRAZIL_CITY_PRESETS } from '../data/curatedChurches';
import { geocodePlaceBrazil } from '../data/overpassProvider';
import { formatDistance, haversineMeters } from '../engine/geoEngine';
import {
  createScheduleTimeContext,
  DAY_FULL_LABELS,
  DAY_SHORT_LABELS,
  evaluateChurchSchedules,
  getScheduleForDays,
  matchesFilterPreset,
  matchesSelectedDays,
  URGENCY_PRIORITY,
} from '../engine/scheduleEngine';
import {
  BoundingBox,
  Church,
  ChurchMapModuleProps,
  DayOfWeek,
  EvaluatedChurch,
  GeoPoint,
  MapFilterPreset,
  RegionalCluster,
} from '../types';
import { ChurchDetailSheet } from './ChurchDetailSheet';
import { MapCanvas } from './MapCanvas';

const ALL_WEEK_DAYS: DayOfWeek[] = [0, 1, 2, 3, 4, 5, 6];

function formatDaysPillLabel(days: DayOfWeek[], tomorrowDow: DayOfWeek): string {
  if (days.length === 0) return 'Dias ▾';
  if (days.length === 1) {
    if (days[0] === tomorrowDow) return 'Amanhã ▾';
    return `${DAY_SHORT_LABELS[days[0]]} ▾`;
  }
  if (days.length === 2) {
    const sorted = [...days].sort((a, b) => a - b);
    return `${DAY_SHORT_LABELS[sorted[0]]}, ${DAY_SHORT_LABELS[sorted[1]]} ▾`;
  }
  return `${days.length} dias ▾`;
}

/**
 * Módulo de Mapa CCB v2 (Simplificado, Sóbrio e Ultra-Leve).
 * Funciona tanto standalone quanto encaixado dentro do app CCB Relatório Digital.
 */
export const ChurchMapModule: React.FC<ChurchMapModuleProps> = ({
  provider = defaultChurchProvider,
  churches: controlledChurches,
  evaluatedChurches: controlledEvaluated,
  isVisible = true,
  layoutMode = 'mobile',
  isLoading = false,
  referenceNow,
  userLocation = null,
  onRequestLocation,
  selectedChurchId: controlledSelectedId,
  onSelectChurch,
  filter: controlledFilter,
  onFilterChange,
  selectedDays: controlledSelectedDays,
  onSelectedDaysChange,
  textScale = 'normal',
  onDecreaseText,
  onIncreaseText,
  onOpenTodayList,
  onFocusLocationChange,
  statusNotice = null,
  height = '100%',
}) => {
  const isDesktop = layoutMode === 'desktop';
  const [internalChurches, setInternalChurches] = useState<Church[]>(() =>
    controlledChurches ?? defaultChurchProvider.getBundledChurchesSync()
  );
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const [internalFilter, setInternalFilter] = useState<MapFilterPreset>('today');
  const [internalSelectedDays, setInternalSelectedDays] = useState<DayOfWeek[]>([]);
  const filter = controlledFilter !== undefined ? controlledFilter : internalFilter;
  const selectedDays =
    controlledSelectedDays !== undefined ? controlledSelectedDays : internalSelectedDays;
  const setFilter = useCallback(
    (next: MapFilterPreset) => {
      if (onFilterChange) onFilterChange(next);
      else setInternalFilter(next);
    },
    [onFilterChange]
  );
  const setSelectedDays = useCallback(
    (next: DayOfWeek[]) => {
      if (onSelectedDaysChange) onSelectedDaysChange(next);
      else setInternalSelectedDays(next);
    },
    [onSelectedDaysChange]
  );
  const [showDaysModal, setShowDaysModal] = useState(false);
  const [draftDays, setDraftDays] = useState<DayOfWeek[]>([]);
  const [activeCityLabel, setActiveCityLabel] = useState<string>('São Paulo');
  const [focusTarget, setFocusTarget] = useState<(GeoPoint & { zoom?: number }) | null>(null);
  const [showCityModal, setShowCityModal] = useState(false);
  const [showLegend, setShowLegend] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [cityQuery, setCityQuery] = useState('');
  const [searchingCity, setSearchingCity] = useState(false);
  const [cityError, setCityError] = useState<string | null>(null);
  const [regionalClusters, setRegionalClusters] = useState<RegionalCluster[]>([]);
  const [showClusters, setShowClusters] = useState(false);
  const [isFetchingViewport, setIsFetchingViewport] = useState(false);

  const drawerTouchStartYRef = useRef<number | null>(null);
  const viewportSeqRef = useRef<number>(0);

  // Monitora conectividade para exibir aviso calmo no modo offline
  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Acessibilidade de teclado: ESC fecha modais abertos e legenda
  useEffect(() => {
    if (!showDaysModal && !showCityModal && !showLegend) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showDaysModal) setShowDaysModal(false);
      else if (showCityModal) setShowCityModal(false);
      else if (showLegend) setShowLegend(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showDaysModal, showCityModal, showLegend]);

  const prevViewportCenterRef = useRef<GeoPoint | null>(null);
  const viewportDebounceRef = useRef<number | null>(null);
  const viewportSpinTimerRef = useRef<number | null>(null);

  const churches = controlledChurches ?? internalChurches;
  const selectedId =
    controlledSelectedId !== undefined ? controlledSelectedId : internalSelectedId;

  // Distingue seleção direta no mapa (sem recenter forçado) de seleção externa (Lista de Hoje)
  const mapSelectedRef = useRef<string | null>(null);

  const setSelectedId = useCallback(
    (id: string | null) => {
      if (onSelectChurch) onSelectChurch(id);
      else setInternalSelectedId(id);
    },
    [onSelectChurch]
  );

  const handleMapSelectChurch = useCallback(
    (id: string | null) => {
      mapSelectedRef.current = id;
      setSelectedId(id);
    },
    [setSelectedId]
  );

  const handleCloseDetail = useCallback(() => {
    mapSelectedRef.current = null;
    setSelectedId(null);
  }, [setSelectedId]);

  useEffect(() => {
    if (controlledChurches || controlledEvaluated) return;
    provider.getInitialChurches().then(setInternalChurches);
  }, [controlledChurches, controlledEvaluated, provider]);

  // Centraliza no GPS quando disponível e pré-carrega grade 3×3 (~80 km) ao redor em ~50ms!
  const lastCenteredLocRef = useRef<string>('');
  const churchesRef = useRef(churches);
  churchesRef.current = churches;

  useEffect(() => {
    if (!userLocation) return;
    const locKey = `${userLocation.lat.toFixed(3)},${userLocation.lng.toFixed(3)}`;
    if (lastCenteredLocRef.current === locKey) return;
    lastCenteredLocRef.current = locKey;
    setFocusTarget({ ...userLocation });
    if (userLocation.label && userLocation.label !== 'Minha localização') {
      setActiveCityLabel(userLocation.label.split(',')[0].trim());
    } else {
      setActiveCityLabel('Perto de mim');
    }

    if (provider.getInitialChurchesForLocation) {
      provider
        .getInitialChurchesForLocation(userLocation)
        .then((merged) => {
          if (!controlledChurches) setInternalChurches(merged);
          window.dispatchEvent(new CustomEvent('ccb-churches-updated', { detail: merged }));
          // Se o rótulo ainda for genérico ("Perto de mim"), descobre o nome real da cidade mais próxima!
          if (!userLocation.label || userLocation.label === 'Minha localização') {
            let bestCity = '';
            let bestD = Infinity;
            for (let i = 0; i < merged.length; i++) {
              const c = merged[i];
              if (!c.city) continue;
              const d = (c.lat - userLocation.lat) ** 2 + (c.lng - userLocation.lng) ** 2;
              if (d < bestD) {
                bestD = d;
                bestCity = c.city;
              }
            }
            if (bestCity && bestD < 0.08) setActiveCityLabel(bestCity);
          }
        })
        .catch(() => {});
    } else if (provider.fetchByBounds) {
      const pad = 0.04;
      provider
        .fetchByBounds({
          south: userLocation.lat - pad,
          west: userLocation.lng - pad,
          north: userLocation.lat + pad,
          east: userLocation.lng + pad,
        })
        .then((merged) => {
          if (!controlledChurches) setInternalChurches(merged);
          window.dispatchEvent(new CustomEvent('ccb-churches-updated', { detail: merged }));
        })
        .catch(() => {});
    }
  }, [userLocation, provider, controlledChurches]);

  // Limpa timers ao desmontar
  useEffect(() => {
    return () => {
      if (viewportDebounceRef.current) window.clearTimeout(viewportDebounceRef.current);
      if (viewportSpinTimerRef.current) window.clearTimeout(viewportSpinTimerRef.current);
    };
  }, []);

  // Carregamento progressivo no arraste/zoom com controle de sequência (zero race condition no zoom rápido!)
  const handleViewportBoundsChange = useCallback(
    (bounds: BoundingBox, zoom: number) => {
      const seq = ++viewportSeqRef.current;
      if (viewportDebounceRef.current) {
        window.clearTimeout(viewportDebounceRef.current);
      }

      const center: GeoPoint = {
        lat: (bounds.north + bounds.south) / 2,
        lng: (bounds.east + bounds.west) / 2,
      };
      const prev = prevViewportCenterRef.current;
      const motion = prev
        ? { dLat: center.lat - prev.lat, dLng: center.lng - prev.lng }
        : null;
      prevViewportCenterRef.current = center;

      // Nível 1 (zoom <= 6): visão Brasil com selo numérico compacto por Estado
      if (zoom <= 6) {
        setShowClusters(true);
        if (provider.fetchRegionalClusters) {
          provider
            .fetchRegionalClusters('state')
            .then((items) => {
              if (viewportSeqRef.current === seq) setRegionalClusters(items);
            })
            .catch(() => {});
        }
        return;
      }

      // Nível 2 (zoom 7..8): visão Estadual com selos numéricos compactos de Cidades
      if (zoom <= 8) {
        setShowClusters(true);
        if (provider.fetchRegionalClusters) {
          provider
            .fetchRegionalClusters('city')
            .then((items) => {
              if (viewportSeqRef.current === seq) setRegionalClusters(items);
            })
            .catch(() => {});
        }
        return;
      }

      // Aproximou para zoom >= 9: remove selos imediatamente para nunca ficarem presos sobre as ruas!
      setShowClusters(false);

      viewportDebounceRef.current = window.setTimeout(async () => {
        if (viewportSeqRef.current !== seq || !provider.fetchTilesForViewport) return;

        // Só exibe aviso discreto de rede se demorar >250ms (evita piscar quando vier do Edge Cache em 20ms!)
        if (viewportSpinTimerRef.current) window.clearTimeout(viewportSpinTimerRef.current);
        viewportSpinTimerRef.current = window.setTimeout(() => {
          if (viewportSeqRef.current === seq) setIsFetchingViewport(true);
        }, 250);

        try {
          const res = await provider.fetchTilesForViewport(bounds, motion, userLocation);
          if (viewportSeqRef.current !== seq) return;
          if (res.tooWide) {
            setShowClusters(true);
            if (provider.fetchRegionalClusters) {
              provider
                .fetchRegionalClusters('city')
                .then((items) => {
                  if (viewportSeqRef.current === seq) setRegionalClusters(items);
                })
                .catch(() => {});
            }
          } else {
            setShowClusters(false);
            if (res.fetchedNew || res.churches.length !== churchesRef.current.length) {
              if (!controlledChurches) setInternalChurches(res.churches);
              window.dispatchEvent(new CustomEvent('ccb-churches-updated', { detail: res.churches }));
            }
          }
        } catch {
          // mantém dados atuais em caso de queda temporária de rede
        } finally {
          if (viewportSpinTimerRef.current) {
            window.clearTimeout(viewportSpinTimerRef.current);
            viewportSpinTimerRef.current = null;
          }
          if (viewportSeqRef.current === seq) setIsFetchingViewport(false);
        }
      }, 180);
    },
    [provider, userLocation, controlledChurches]
  );

  // Só centraliza automaticamente quando a igreja foi escolhida fora do mapa (ex.: Lista lateral/mobile)
  useEffect(() => {
    if (!selectedId) return;
    if (mapSelectedRef.current === selectedId) return;
    const found = churchesRef.current.find((c) => c.id === selectedId);
    if (found) {
      setFocusTarget({ lat: found.lat, lng: found.lng });
    }
  }, [selectedId]);

  const fallbackNowRef = useRef<Date>(new Date());
  const now = referenceNow ?? fallbackNowRef.current;
  const todayDow = now.getDay() as DayOfWeek;
  const tomorrowDow = ((todayDow + 1) % 7) as DayOfWeek;

  const evaluatedAll = useMemo<EvaluatedChurch[]>(() => {
    if (controlledEvaluated) return controlledEvaluated;
    const timeCtx = createScheduleTimeContext(now);
    return churches
      .map((church) => ({
        church,
        evaluation: evaluateChurchSchedules(church, timeCtx),
        distanceMeters: userLocation
          ? haversineMeters(userLocation, { lat: church.lat, lng: church.lng })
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
  }, [controlledEvaluated, churches, now, userLocation]);

  const activeSelectedDays = useMemo<DayOfWeek[]>(
    () => (filter === 'days' ? selectedDays : []),
    [filter, selectedDays]
  );

  const visibleChurches = useMemo(
    () =>
      evaluatedAll.filter((item) =>
        matchesFilterPreset(item.church, item.evaluation, filter, selectedDays)
      ),
    [evaluatedAll, filter, selectedDays]
  );

  const draftMatchCount = useMemo(() => {
    if (!showDaysModal) return 0;
    if (draftDays.length === 0) return evaluatedAll.length;
    let count = 0;
    for (let i = 0; i < evaluatedAll.length; i++) {
      if (matchesSelectedDays(evaluatedAll[i].church, draftDays)) count++;
    }
    return count;
  }, [showDaysModal, draftDays, evaluatedAll]);

  const openDaysPicker = () => {
    // Se ainda não tinha nenhum dia escolhido, pré-sugere amanhã para facilitar 1 toque!
    setDraftDays(selectedDays.length > 0 ? [...selectedDays] : [tomorrowDow]);
    setShowDaysModal(true);
  };

  const toggleDraftDay = (dow: DayOfWeek) => {
    setDraftDays((prev) =>
      prev.includes(dow) ? prev.filter((d) => d !== dow) : [...prev, dow].sort((a, b) => a - b)
    );
  };

  const applyDraftDays = () => {
    if (draftDays.length === 0) {
      setSelectedDays([]);
      setFilter('all');
    } else {
      setSelectedDays(draftDays);
      setFilter('days');
    }
    setShowDaysModal(false);
  };

  const selectedItem = useMemo(
    () => (selectedId ? evaluatedAll.find((e) => e.church.id === selectedId) ?? null : null),
    [evaluatedAll, selectedId]
  );

  // Busca em O(N) da igreja mais próxima + contagem de cultos hoje (para a gaveta recolhida no mobile!)
  const { nearestTodayItem, nearbyTodayCount, regionTodayCount } = useMemo(() => {
    let best: EvaluatedChurch | null = null;
    let bestDist = Infinity;
    let nearbyToday = 0;
    let regionToday = 0;

    for (let i = 0; i < evaluatedAll.length; i++) {
      const item = evaluatedAll[i];
      const u = item.evaluation.urgency;
      if (u === 'live' || u === 'soon' || u === 'today') {
        regionToday++;
        if (item.distanceMeters !== null && item.distanceMeters <= 15000) {
          nearbyToday++;
        }
      }
    }

    if (!selectedItem && visibleChurches.length > 0) {
      for (let i = 0; i < visibleChurches.length; i++) {
        const item = visibleChurches[i];
        if (filter === 'today') {
          const u = item.evaluation.urgency;
          if (u !== 'live' && u !== 'soon' && u !== 'today') continue;
        }
        const d = item.distanceMeters ?? Infinity;
        if (!best || d < bestDist) {
          best = item;
          bestDist = d;
        }
      }
    }

    return {
      nearestTodayItem: best,
      nearbyTodayCount: nearbyToday,
      regionTodayCount: regionToday,
    };
  }, [selectedItem, evaluatedAll, visibleChurches, filter]);

  // Busca silenciosa da grade 3×3 (~80 km) quando o usuário escolhe outra cidade
  const fetchQuietlyAround = useCallback(
    (pt: GeoPoint) => {
      const promise = provider.getInitialChurchesForLocation
        ? provider.getInitialChurchesForLocation(pt)
        : provider.fetchByBounds
        ? provider.fetchByBounds({
            south: pt.lat - 0.12,
            west: pt.lng - 0.12,
            north: pt.lat + 0.12,
            east: pt.lng + 0.12,
          })
        : null;
      if (!promise) return;
      promise
        .then((merged) => {
          setShowClusters(false);
          setInternalChurches(merged);
          window.dispatchEvent(new CustomEvent('ccb-churches-updated', { detail: merged }));
        })
        .catch(() => {});
    },
    [provider]
  );

  const handleCitySearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = cityQuery.trim();
    if (!q) return;
    setSearchingCity(true);
    setCityError(null);

    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
    const nq = norm(q);

    try {
      // 1º estágio (0ms, zero limite externo!): busca nos presets e na lista de cidades do nosso D1!
      const presetHit = BRAZIL_CITY_PRESETS.find((p) => {
        const clean = norm(p.label.split('·')[0]);
        return clean === nq || norm(p.label).startsWith(nq);
      });
      if (presetHit) {
        const pt: GeoPoint = { lat: presetHit.lat, lng: presetHit.lng, label: presetHit.label };
        setActiveCityLabel(presetHit.label.split('·')[0].trim());
        setFocusTarget({ ...pt, zoom: 12 });
        onFocusLocationChange?.(pt);
        setShowCityModal(false);
        setCityQuery('');
        fetchQuietlyAround(pt);
        return;
      }

      if (provider.fetchRegionalClusters) {
        const cityClusters = await provider.fetchRegionalClusters('city');
        const exactCity =
          cityClusters.find((c) => norm(c.label || '') === nq) ??
          cityClusters.find((c) => norm(`${c.label || ''} ${c.state}`) === nq) ??
          cityClusters.find((c) => norm(`${c.label || ''}, ${c.state}`) === nq);
        if (exactCity) {
          const label = exactCity.label || exactCity.state;
          const pt: GeoPoint = { lat: exactCity.lat, lng: exactCity.lng, label };
          setActiveCityLabel(label);
          setFocusTarget({ ...pt, zoom: 12 });
          onFocusLocationChange?.(pt);
          setShowCityModal(false);
          setCityQuery('');
          fetchQuietlyAround(pt);
          return;
        }
      }

      // 2º estágio (bairros, ruas ou municípios pequenos): Nominatim Brasil
      const geo = await geocodePlaceBrazil(q);
      if (!geo) {
        setCityError('Cidade ou bairro não encontrado.');
        return;
      }
      setActiveCityLabel(q);
      setFocusTarget({ ...geo, zoom: 12 });
      onFocusLocationChange?.(geo);
      setShowCityModal(false);
      setCityQuery('');
      fetchQuietlyAround(geo);
    } catch {
      setCityError('Sem conexão para buscar outra cidade agora.');
    } finally {
      setSearchingCity(false);
    }
  };

  const nearestColor =
    nearestTodayItem?.evaluation.urgency === 'live'
      ? 'var(--ccb-cue-live)'
      : nearestTodayItem?.evaluation.urgency === 'soon'
      ? 'var(--ccb-cue-soon)'
      : 'var(--ccb-navy)';

  const canDecText = textScale !== 'normal';
  const canIncText = textScale !== 'grande';
  const mobileDrawerClearance = textScale === 'grande' ? 98 : textScale === 'maior' ? 90 : 82;

  const nearestShortStatus = useMemo(() => {
    if (!nearestTodayItem) return '';
    if (filter === 'days' && selectedDays.length > 0 && !selectedDays.includes(todayDow)) {
      const sched = getScheduleForDays(nearestTodayItem.church, selectedDays);
      if (sched) return sched.startTime;
    }
    const { urgency, pinBadgeText, statusLabel } = nearestTodayItem.evaluation;
    if (urgency === 'live') return 'Agora';
    if (pinBadgeText) return pinBadgeText.replace(/^em (\d+)m$/, 'em $1 min');
    return statusLabel;
  }, [nearestTodayItem, filter, selectedDays, todayDow]);

  const clusterTotalCount = useMemo(
    () => regionalClusters.reduce((sum, cl) => sum + cl.count, 0),
    [regionalClusters]
  );

  const drawerHeadline = useMemo(() => {
    if (showClusters && clusterTotalCount > 0) {
      const isCountryView = regionalClusters[0]?.level === 'state';
      return isCountryView
        ? `${clusterTotalCount.toLocaleString('pt-BR')} comuns no Brasil`
        : `${clusterTotalCount.toLocaleString('pt-BR')} comuns no mapa`;
    }
    if (filter === 'days' && selectedDays.length > 0) {
      const daysTxt = selectedDays.map((d) => DAY_SHORT_LABELS[d]).join(', ');
      return `${visibleChurches.length} ${visibleChurches.length === 1 ? 'comum' : 'comuns'} (${daysTxt})`;
    }
    if (filter === 'all') {
      return nearbyTodayCount > 0
        ? `${visibleChurches.length} comuns · ${nearbyTodayCount} hoje perto`
        : `${visibleChurches.length} comuns na região`;
    }
    if (nearbyTodayCount > 0) {
      return `${nearbyTodayCount} ${nearbyTodayCount === 1 ? 'culto hoje perto' : 'cultos hoje perto'}`;
    }
    if (regionTodayCount > 0) {
      return `${regionTodayCount} ${regionTodayCount === 1 ? 'culto hoje na região' : 'cultos hoje na região'}`;
    }
    return 'Cultos de hoje encerrados';
  }, [
    showClusters,
    clusterTotalCount,
    regionalClusters,
    filter,
    selectedDays,
    visibleChurches.length,
    nearbyTodayCount,
    regionTodayCount,
  ]);

  const showNoVisiblePinsHint =
    !isLoading && !isFetchingViewport && !showClusters && churches.length > 0 && visibleChurches.length === 0;

  const handleOpenDrawerAction = useCallback(() => {
    if (onOpenTodayList) {
      onOpenTodayList();
      return;
    }
    if (nearestTodayItem) {
      mapSelectedRef.current = null;
      setFocusTarget({
        lat: nearestTodayItem.church.lat,
        lng: nearestTodayItem.church.lng,
      });
      setSelectedId(nearestTodayItem.church.id);
    }
  }, [onOpenTodayList, nearestTodayItem, setSelectedId]);

  const handleMapTap = useCallback(() => {
    setShowLegend(false);
  }, []);

  const legendItems =
    filter === 'days' && !selectedDays.includes(todayDow) ? (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#3E6787' }} />
        Com culto nos dias escolhidos
      </span>
    ) : (
      <>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: 'var(--ccb-cue-live)' }} />
          Agora
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: 'var(--ccb-cue-soon)' }} />
          Em breve
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: 'var(--ccb-navy)' }} />
          Hoje
        </span>
        {filter === 'all' && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                background: '#DCE2EC',
                border: '1.5px solid #4F5B66',
              }}
            />
            Outro dia
          </span>
        )}
      </>
    );

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        height,
        width: '100%',
        overflow: 'hidden',
        backgroundColor: 'var(--ccb-canvas)',
      }}
    >
      {/* DESKTOP: Faixa superior limpa [📍 Cidade ▾] + 3 pílulas [Hoje | Dias ▾ | Todas] */}
      {isDesktop && (
        <div
          className="ccb-scroll-none"
          style={{
            backgroundColor: 'var(--ccb-card)',
            borderBottom: '1px solid var(--ccb-border)',
            padding: '0.6rem 0.75rem',
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            overflowX: 'auto',
            flexShrink: 0,
            zIndex: 20,
          }}
        >
          <button
            type="button"
            onClick={() => setShowCityModal(true)}
            aria-label="Trocar cidade ou bairro"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              minHeight: 38,
              padding: '0.4rem 0.75rem',
              borderRadius: '999px',
              border: '1px solid var(--ccb-border)',
              backgroundColor: 'var(--ccb-tile-bg)',
              color: 'var(--ccb-navy)',
              fontSize: '0.84rem',
              fontWeight: 700,
              whiteSpace: 'nowrap',
              cursor: 'pointer',
            }}
          >
            <MapPin size={14} />
            {activeCityLabel} ▾
          </button>

          <button
            type="button"
            onClick={() => setFilter('today')}
            style={{
              minHeight: 38,
              padding: '0.4rem 0.9rem',
              borderRadius: '999px',
              border: filter === 'today' ? '1.2px solid var(--ccb-navy)' : '1px solid var(--ccb-border)',
              backgroundColor: filter === 'today' ? 'var(--ccb-navy)' : 'var(--ccb-card)',
              color: filter === 'today' ? '#FFFFFF' : 'var(--ccb-navy)',
              fontSize: '0.86rem',
              fontWeight: filter === 'today' ? 700 : 500,
              whiteSpace: 'nowrap',
              cursor: 'pointer',
            }}
          >
            Hoje
          </button>

          <button
            type="button"
            onClick={openDaysPicker}
            aria-label="Escolher dias da semana"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              minHeight: 38,
              padding: '0.4rem 0.85rem',
              borderRadius: '999px',
              border: filter === 'days' ? '1.2px solid var(--ccb-navy)' : '1px solid var(--ccb-border)',
              backgroundColor: filter === 'days' ? 'var(--ccb-navy)' : 'var(--ccb-card)',
              color: filter === 'days' ? '#FFFFFF' : 'var(--ccb-navy)',
              fontSize: '0.86rem',
              fontWeight: filter === 'days' ? 700 : 500,
              whiteSpace: 'nowrap',
              cursor: 'pointer',
            }}
          >
            <Calendar size={14} />
            {filter === 'days' ? formatDaysPillLabel(selectedDays, tomorrowDow) : 'Dias ▾'}
          </button>

          <button
            type="button"
            onClick={() => setFilter('all')}
            style={{
              minHeight: 38,
              padding: '0.4rem 0.9rem',
              borderRadius: '999px',
              border: filter === 'all' ? '1.2px solid var(--ccb-navy)' : '1px solid var(--ccb-border)',
              backgroundColor: filter === 'all' ? 'var(--ccb-navy)' : 'var(--ccb-card)',
              color: filter === 'all' ? '#FFFFFF' : 'var(--ccb-navy)',
              fontSize: '0.86rem',
              fontWeight: filter === 'all' ? 700 : 500,
              whiteSpace: 'nowrap',
              cursor: 'pointer',
            }}
          >
            Todas
          </button>
        </div>
      )}

      {/* Área do Mapa (no Mobile ocupa 100% da tela de ponta a ponta!) */}
      <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <MapCanvas
          churches={visibleChurches}
          clusters={regionalClusters}
          showClusters={showClusters}
          selectedChurchId={selectedId}
          onSelectChurch={handleMapSelectChurch}
          onSelectCluster={(cl) => {
            if (cl.level === 'city') {
              const label = cl.label || cl.state;
              const pt: GeoPoint = { lat: cl.lat, lng: cl.lng, label };
              setShowClusters(false);
              setActiveCityLabel(label);
              onFocusLocationChange?.(pt);
              fetchQuietlyAround(pt);
            }
          }}
          userLocation={userLocation}
          focusTarget={focusTarget}
          isVisible={isVisible}
          hasBottomSheet={!isDesktop}
          selectedDays={activeSelectedDays}
          zoomControlPosition={isDesktop ? 'top-right' : selectedItem ? 'hidden' : 'bottom-right'}
          zoomControlBottomOffset={mobileDrawerClearance + 56}
          onMapTap={handleMapTap}
          onBoundsChange={handleViewportBoundsChange}
        />

        {/* MOBILE (Proposta 2): Topo flutuante estilo Google Maps (zero header fixo!) */}
        {!isDesktop && (
          <div
            style={{
              position: 'absolute',
              top: 'max(10px, env(safe-area-inset-top, 10px))',
              left: 12,
              right: 12,
              zIndex: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              pointerEvents: 'none',
            }}
          >
            {/* Barra unificada: [🔍 Cidade ▾] | [A- A+] */}
            <div
              style={{
                pointerEvents: 'auto',
                minHeight: 48,
                backgroundColor: 'rgba(255, 255, 255, 0.97)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                borderRadius: 14,
                border: '1px solid var(--ccb-border)',
                boxShadow: '0 4px 14px rgba(3, 61, 96, 0.16)',
                padding: '6px 8px 6px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <button
                type="button"
                onClick={() => setShowCityModal(true)}
                aria-label="Trocar cidade ou bairro"
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 36,
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  color: 'var(--ccb-navy)',
                  fontSize: '0.94rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <Search size={17} strokeWidth={2.3} style={{ flexShrink: 0 }} />
                <span
                  style={{
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {activeCityLabel} ▾
                </span>
              </button>

              {onDecreaseText && onIncreaseText && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: 1,
                      height: 22,
                      backgroundColor: 'var(--ccb-border)',
                      marginRight: 2,
                    }}
                  />
                  <button
                    type="button"
                    onClick={onDecreaseText}
                    disabled={!canDecText}
                    aria-label="Diminuir tamanho da letra"
                    title="Diminuir letra"
                    style={{
                      backgroundColor: 'var(--ccb-navy)',
                      color: '#FFFFFF',
                      opacity: canDecText ? 1 : 0.45,
                      border: 'none',
                      borderRadius: 7,
                      minWidth: 38,
                      minHeight: 38,
                      padding: '0 6px',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: canDecText ? 'pointer' : 'default',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={onIncreaseText}
                    disabled={!canIncText}
                    aria-label="Aumentar tamanho da letra"
                    title="Aumentar letra"
                    style={{
                      backgroundColor: 'var(--ccb-navy)',
                      color: '#FFFFFF',
                      opacity: canIncText ? 1 : 0.45,
                      border: 'none',
                      borderRadius: 7,
                      minWidth: 38,
                      minHeight: 38,
                      padding: '0 6px',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: canIncText ? 'pointer' : 'default',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    A+
                  </button>
                </div>
              )}
            </div>

            {/* Linha 2: Chips flutuantes [Hoje | Dias ▾ | Todas] + botão [?] de legenda */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
              }}
            >
              <div
                className="ccb-scroll-none"
                style={{
                  pointerEvents: 'auto',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  overflowX: 'auto',
                  paddingBottom: 2,
                }}
              >
                <button
                  type="button"
                  aria-pressed={filter === 'today'}
                  onClick={() => setFilter('today')}
                  style={{
                    minHeight: 38,
                    padding: '0.35rem 0.85rem',
                    borderRadius: '999px',
                    border: filter === 'today' ? '1.2px solid var(--ccb-navy)' : '1px solid var(--ccb-border)',
                    backgroundColor: filter === 'today' ? 'var(--ccb-navy)' : 'rgba(255, 255, 255, 0.96)',
                    color: filter === 'today' ? '#FFFFFF' : 'var(--ccb-navy)',
                    fontSize: '0.84rem',
                    fontWeight: filter === 'today' ? 700 : 500,
                    whiteSpace: 'nowrap',
                    boxShadow: '0 2px 6px rgba(3, 61, 96, 0.14)',
                    cursor: 'pointer',
                  }}
                >
                  Hoje
                </button>

                <button
                  type="button"
                  aria-pressed={filter === 'days'}
                  onClick={openDaysPicker}
                  aria-label="Escolher dias da semana"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    minHeight: 38,
                    padding: '0.35rem 0.8rem',
                    borderRadius: '999px',
                    border: filter === 'days' ? '1.2px solid var(--ccb-navy)' : '1px solid var(--ccb-border)',
                    backgroundColor: filter === 'days' ? 'var(--ccb-navy)' : 'rgba(255, 255, 255, 0.96)',
                    color: filter === 'days' ? '#FFFFFF' : 'var(--ccb-navy)',
                    fontSize: '0.84rem',
                    fontWeight: filter === 'days' ? 700 : 500,
                    whiteSpace: 'nowrap',
                    boxShadow: '0 2px 6px rgba(3, 61, 96, 0.14)',
                    cursor: 'pointer',
                  }}
                >
                  <Calendar size={14} />
                  {filter === 'days' ? formatDaysPillLabel(selectedDays, tomorrowDow) : 'Dias ▾'}
                </button>

                <button
                  type="button"
                  aria-pressed={filter === 'all'}
                  onClick={() => setFilter('all')}
                  style={{
                    minHeight: 38,
                    padding: '0.35rem 0.85rem',
                    borderRadius: '999px',
                    border: filter === 'all' ? '1.2px solid var(--ccb-navy)' : '1px solid var(--ccb-border)',
                    backgroundColor: filter === 'all' ? 'var(--ccb-navy)' : 'rgba(255, 255, 255, 0.96)',
                    color: filter === 'all' ? '#FFFFFF' : 'var(--ccb-navy)',
                    fontSize: '0.84rem',
                    fontWeight: filter === 'all' ? 700 : 500,
                    whiteSpace: 'nowrap',
                    boxShadow: '0 2px 6px rgba(3, 61, 96, 0.14)',
                    cursor: 'pointer',
                  }}
                >
                  Todas
                </button>
              </div>

              {/* Botão discreto "?" para abrir/fechar legenda sob demanda */}
              <button
                type="button"
                onClick={() => setShowLegend((v) => !v)}
                aria-label="Ver significado das cores dos pinos"
                aria-expanded={showLegend}
                title="Legenda das cores"
                style={{
                  pointerEvents: 'auto',
                  width: 38,
                  height: 38,
                  flexShrink: 0,
                  borderRadius: '999px',
                  border: showLegend ? '1.5px solid var(--ccb-navy)' : '1px solid var(--ccb-border)',
                  backgroundColor: showLegend ? 'var(--ccb-navy)' : 'rgba(255, 255, 255, 0.96)',
                  color: showLegend ? '#FFFFFF' : 'var(--ccb-navy)',
                  boxShadow: '0 2px 6px rgba(3, 61, 96, 0.14)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <HelpCircle size={18} strokeWidth={2.2} />
              </button>
            </div>

            {/* Popover de legenda sob demanda (só aparece se tocar em ?) */}
            {showLegend && (
              <div
                style={{
                  pointerEvents: 'auto',
                  alignSelf: 'flex-start',
                  display: 'inline-flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  backgroundColor: 'rgba(255, 255, 255, 0.98)',
                  border: '1px solid var(--ccb-border)',
                  borderRadius: 12,
                  padding: '0.35rem 0.45rem 0.35rem 0.75rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  color: 'var(--ccb-text-primary)',
                  boxShadow: '0 4px 14px rgba(3, 61, 96, 0.16)',
                }}
              >
                {legendItems}
                <button
                  type="button"
                  onClick={() => setShowLegend(false)}
                  aria-label="Fechar legenda"
                  style={{
                    minWidth: 34,
                    minHeight: 34,
                    borderRadius: '999px',
                    border: 'none',
                    background: 'var(--ccb-tile-bg)',
                    color: 'var(--ccb-text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            )}

            {/* Avisos discretos alinhados dentro do stack (nunca sobrepõem os chips!) */}
            {isOffline && (
              <div
                role="status"
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: '#FEF3E2',
                  border: '1px solid var(--ccb-cue-soon)',
                  borderRadius: '999px',
                  padding: '0.32rem 0.78rem',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  color: 'var(--ccb-cue-soon)',
                  boxShadow: 'var(--ccb-shadow-card)',
                }}
              >
                Sem conexão · exibindo mapa salvo
              </div>
            )}

            {statusNotice && (
              <div
                role="status"
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: 'rgba(3, 61, 96, 0.94)',
                  borderRadius: 10,
                  padding: '0.42rem 0.78rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: '#FFFFFF',
                  boxShadow: 'var(--ccb-shadow-card)',
                }}
              >
                {statusNotice}
              </div>
            )}

            {((isLoading && churches.length === 0) || isFetchingViewport) && (
              <div
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: 'rgba(255, 255, 255, 0.96)',
                  border: '1px solid var(--ccb-border)',
                  borderRadius: '999px',
                  padding: '0.32rem 0.78rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: 'var(--ccb-navy)',
                  boxShadow: 'var(--ccb-shadow-card)',
                }}
              >
                {isFetchingViewport ? 'Carregando região…' : 'Carregando comuns…'}
              </div>
            )}

            {showClusters && !isFetchingViewport && (
              <div
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: 'rgba(255, 255, 255, 0.96)',
                  border: '1px solid var(--ccb-border)',
                  borderRadius: '999px',
                  padding: '0.32rem 0.78rem',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  color: 'var(--ccb-navy)',
                  boxShadow: 'var(--ccb-shadow-card)',
                }}
              >
                {filter === 'all'
                  ? 'Toque em um estado ou cidade para aproximar'
                  : 'Total de comuns cadastradas · aproxime para filtrar por dia'}
              </div>
            )}
          </div>
        )}

        {/* DESKTOP: Avisos e legenda fixa no canto superior esquerdo */}
        {isDesktop && (
          <>
            {isOffline && (
              <div
                role="status"
                style={{
                  position: 'absolute',
                  top: 56,
                  left: 12,
                  zIndex: 18,
                  backgroundColor: '#FEF3E2',
                  border: '1px solid var(--ccb-cue-soon)',
                  borderRadius: '999px',
                  padding: '0.36rem 0.85rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  color: 'var(--ccb-cue-soon)',
                  boxShadow: 'var(--ccb-shadow-card)',
                }}
              >
                Sem conexão · exibindo mapa salvo
              </div>
            )}

            {statusNotice && (
              <div
                role="status"
                style={{
                  position: 'absolute',
                  bottom: 24,
                  left: 16,
                  zIndex: 18,
                  backgroundColor: 'rgba(3, 61, 96, 0.94)',
                  borderRadius: 10,
                  padding: '0.48rem 0.9rem',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: '#FFFFFF',
                  boxShadow: 'var(--ccb-shadow-card)',
                }}
              >
                {statusNotice}
              </div>
            )}

            {((isLoading && churches.length === 0) || isFetchingViewport) && (
              <div
                style={{
                  position: 'absolute',
                  top: 56,
                  left: 12,
                  zIndex: 17,
                  backgroundColor: 'rgba(255, 255, 255, 0.96)',
                  border: '1px solid var(--ccb-border)',
                  borderRadius: '999px',
                  padding: '0.38rem 0.85rem',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: 'var(--ccb-navy)',
                  boxShadow: 'var(--ccb-shadow-card)',
                }}
              >
                {isFetchingViewport ? 'Carregando região…' : 'Carregando comuns…'}
              </div>
            )}

            {showClusters && !isFetchingViewport && (
              <div
                style={{
                  position: 'absolute',
                  top: 56,
                  left: 12,
                  zIndex: 17,
                  backgroundColor: 'rgba(255, 255, 255, 0.96)',
                  border: '1px solid var(--ccb-border)',
                  borderRadius: '999px',
                  padding: '0.36rem 0.85rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: 'var(--ccb-navy)',
                  boxShadow: 'var(--ccb-shadow-card)',
                }}
              >
                {filter === 'all'
                  ? 'Toque em um estado ou cidade para aproximar'
                  : 'Total de comuns cadastradas · aproxime para filtrar por dia'}
              </div>
            )}

            <div
              style={{
                position: 'absolute',
                top: 12,
                left: 12,
                zIndex: 15,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10,
                backgroundColor: 'rgba(255, 255, 255, 0.96)',
                border: '1px solid var(--ccb-border)',
                borderRadius: '999px',
                padding: '0.35rem 0.7rem',
                fontSize: '0.76rem',
                fontWeight: 700,
                color: 'var(--ccb-text-primary)',
                boxShadow: 'var(--ccb-shadow-card)',
              }}
            >
              {legendItems}
            </div>
          </>
        )}

        {/* Aviso calmo quando o filtro ativo não tem pinos (ex.: 22h45 quando os cultos de hoje encerraram!) */}
        {showNoVisiblePinsHint && !selectedItem && (
          <div
            role="status"
            style={
              isDesktop
                ? {
                    position: 'absolute',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    bottom: 28,
                    zIndex: 19,
                    width: 'min(340px, calc(100% - 24px))',
                    backgroundColor: 'rgba(255, 255, 255, 0.98)',
                    border: '1px solid var(--ccb-border)',
                    borderRadius: 14,
                    boxShadow: '0 6px 20px rgba(3, 61, 96, 0.18)',
                    padding: '0.85rem 1rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    textAlign: 'center',
                  }
                : {
                    position: 'absolute',
                    left: 12,
                    right: 68,
                    bottom: `calc(${mobileDrawerClearance + 10}px + env(safe-area-inset-bottom, 0px))`,
                    zIndex: 19,
                    backgroundColor: 'rgba(255, 255, 255, 0.98)',
                    border: '1px solid var(--ccb-border)',
                    borderRadius: 14,
                    boxShadow: '0 6px 20px rgba(3, 61, 96, 0.18)',
                    padding: '0.78rem 0.85rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 9,
                    textAlign: 'center',
                  }
            }
          >
            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--ccb-navy)', lineHeight: 1.3 }}>
              {filter === 'today'
                ? 'Os cultos de hoje já encerraram nesta região'
                : 'Nenhuma comum encontrada nos dias escolhidos'}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() => {
                  setSelectedDays([tomorrowDow]);
                  setFilter('days');
                }}
                style={{
                  flex: 1,
                  minHeight: 42,
                  borderRadius: 10,
                  border: 'none',
                  backgroundColor: 'var(--ccb-navy)',
                  color: '#FFFFFF',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Ver amanhã
              </button>
              <button
                type="button"
                onClick={() => setFilter('all')}
                style={{
                  flex: 1,
                  minHeight: 42,
                  borderRadius: 10,
                  border: '1.5px solid var(--ccb-navy)',
                  backgroundColor: 'var(--ccb-card)',
                  color: 'var(--ccb-navy)',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Ver todas
              </button>
            </div>
          </div>
        )}

        {/* Botão GPS: pílula "Onde estou" no Desktop · círculo compacto acima da gaveta no Mobile */}
        {(isDesktop || !selectedItem) && (
          <button
            type="button"
            onClick={() => {
              if (userLocation) setFocusTarget({ ...userLocation });
              onRequestLocation?.();
            }}
            aria-label="Centralizar na minha localização (Onde estou)"
            title="Onde estou"
            style={
              isDesktop
                ? {
                    position: 'absolute',
                    right: 16,
                    bottom: 24,
                    zIndex: 16,
                    minHeight: 42,
                    padding: '0.45rem 0.85rem',
                    borderRadius: '999px',
                    border: '1.5px solid var(--ccb-navy)',
                    backgroundColor: 'var(--ccb-card)',
                    color: 'var(--ccb-navy)',
                    boxShadow: 'var(--ccb-shadow-card)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }
                : {
                    position: 'absolute',
                    right: 12,
                    bottom: `calc(${mobileDrawerClearance}px + env(safe-area-inset-bottom, 0px))`,
                    zIndex: 18,
                    width: 46,
                    height: 46,
                    borderRadius: '999px',
                    border: '1.6px solid var(--ccb-navy)',
                    backgroundColor: 'rgba(255, 255, 255, 0.97)',
                    color: 'var(--ccb-navy)',
                    boxShadow: '0 3px 10px rgba(3, 61, 96, 0.18)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }
            }
          >
            <Crosshair size={isDesktop ? 16 : 20} strokeWidth={2.2} />
            {isDesktop && 'Onde estou'}
          </button>
        )}

        {/* MOBILE (Proposta 2): Gavetinha recolhida estilo Google Maps (Lista + Mais perto em ~70px!) */}
        {!isDesktop && !selectedItem && (
          <div
            role="button"
            tabIndex={0}
            aria-label={`${drawerHeadline}. Toque ou arraste para cima para abrir a lista completa`}
            onClick={handleOpenDrawerAction}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleOpenDrawerAction();
              }
            }}
            onTouchStart={(e) => {
              drawerTouchStartYRef.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              const startY = drawerTouchStartYRef.current;
              drawerTouchStartYRef.current = null;
              const endY = e.changedTouches[0]?.clientY;
              if (startY !== null && endY !== undefined && startY - endY > 28) {
                handleOpenDrawerAction();
              }
            }}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 22,
              backgroundColor: 'var(--ccb-card)',
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              borderTop: '1px solid var(--ccb-border)',
              boxShadow: 'var(--ccb-shadow-sheet)',
              padding: '7px 14px calc(10px + env(safe-area-inset-bottom, 0px))',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            {/* Alça cinza central */}
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}>
              <div
                style={{
                  width: 40,
                  height: 4,
                  borderRadius: 999,
                  backgroundColor: 'var(--ccb-border)',
                }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    color: 'var(--ccb-navy)',
                    lineHeight: 1.2,
                  }}
                >
                  <ChevronUp size={16} strokeWidth={2.5} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {drawerHeadline}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: nearestTodayItem ? 600 : 400,
                    color: nearestTodayItem ? nearestColor : 'var(--ccb-text-muted)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    lineHeight: 1.25,
                  }}
                >
                  {showClusters
                    ? 'Toque em um estado ou cidade para aproximar'
                    : nearestTodayItem
                    ? `Mais perto: ${nearestTodayItem.church.name}${
                        nearestTodayItem.distanceMeters !== null
                          ? ` (${formatDistance(nearestTodayItem.distanceMeters)})`
                          : ''
                      } · ${nearestShortStatus}`
                    : showNoVisiblePinsHint
                    ? 'Toque em «Ver amanhã» ou «Todas» para outros dias'
                    : 'Toque em qualquer igreja no mapa para ver horários'}
                </div>
              </div>

              <span
                style={{
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '6px 11px',
                  borderRadius: '999px',
                  backgroundColor: 'var(--ccb-tile-bg)',
                  border: '1px solid var(--ccb-border)',
                  color: 'var(--ccb-navy)',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                }}
              >
                <List size={14} strokeWidth={2.3} />
                Ver lista
              </span>
            </div>
          </div>
        )}

        {/* Cartão inferior da igreja selecionada (apenas mobile — no PC aparece na barra lateral!) */}
        {!isDesktop && selectedItem && (
          <ChurchDetailSheet
            item={selectedItem}
            userLocation={userLocation}
            onClose={handleCloseDetail}
          />
        )}
      </div>

      {/* Modal de escolha múltipla de dias da semana (Dom..Sáb) */}
      {showDaysModal && (
        <div
          onClick={() => setShowDaysModal(false)}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 55,
            backgroundColor: 'rgba(26, 29, 32, 0.42)',
            display: 'flex',
            alignItems: isDesktop ? 'center' : 'flex-end',
            justifyContent: 'center',
            padding: isDesktop ? '1.5rem' : 0,
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Escolher dias de culto"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: isDesktop ? 440 : undefined,
              backgroundColor: 'var(--ccb-card)',
              borderRadius: isDesktop ? 'var(--ccb-radius-xl)' : undefined,
              borderTopLeftRadius: 'var(--ccb-radius-xl)',
              borderTopRightRadius: 'var(--ccb-radius-xl)',
              boxShadow: isDesktop ? '0 18px 44px rgba(3, 61, 96, 0.24)' : undefined,
              padding: isDesktop
                ? '1rem 1.15rem 1.35rem'
                : '1rem 1.15rem calc(1.35rem + env(safe-area-inset-bottom, 0px))',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem',
              maxHeight: '82%',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: 'var(--ccb-navy)' }}>
                  Escolher dias de culto
                </h2>
                <div style={{ fontSize: '0.8rem', color: 'var(--ccb-text-muted)', marginTop: 2 }}>
                  Você pode marcar um ou mais dias da semana
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDaysModal(false)}
                aria-label="Fechar"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '999px',
                  border: '1px solid var(--ccb-border)',
                  background: 'var(--ccb-tile-bg)',
                  color: 'var(--ccb-text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ccb-scroll" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 7 }}>
              {ALL_WEEK_DAYS.map((dow) => {
                const checked = draftDays.includes(dow);
                const hint = dow === todayDow ? 'Hoje' : dow === tomorrowDow ? 'Amanhã' : null;
                return (
                  <button
                    key={dow}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleDraftDay(dow)}
                    style={{
                      minHeight: 46,
                      padding: '0.6rem 0.9rem',
                      borderRadius: 10,
                      border: checked ? '1.5px solid var(--ccb-navy)' : '1px solid var(--ccb-border)',
                      backgroundColor: checked ? 'var(--ccb-cue-today-soft)' : 'var(--ccb-card)',
                      color: 'var(--ccb-text-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: '0.94rem', fontWeight: checked ? 700 : 500, color: checked ? 'var(--ccb-navy)' : 'var(--ccb-text-primary)' }}>
                        {DAY_FULL_LABELS[dow]}
                      </span>
                      {hint && (
                        <span
                          style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: 999,
                            backgroundColor: checked ? 'var(--ccb-navy)' : 'var(--ccb-tile-bg)',
                            color: checked ? '#FFFFFF' : 'var(--ccb-text-muted)',
                          }}
                        >
                          {hint}
                        </span>
                      )}
                    </span>

                    <span
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 6,
                        border: checked ? 'none' : '1.5px solid var(--ccb-border-strong)',
                        backgroundColor: checked ? 'var(--ccb-navy)' : 'transparent',
                        color: '#FFFFFF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {checked && <Check size={14} strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 8, paddingTop: 2 }}>
              <button
                type="button"
                onClick={() => setDraftDays([])}
                style={{
                  minHeight: 46,
                  padding: '0 1rem',
                  borderRadius: 10,
                  border: '1px solid var(--ccb-border)',
                  backgroundColor: 'var(--ccb-tile-bg)',
                  color: 'var(--ccb-text-secondary)',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Limpar
              </button>
              <button
                type="button"
                onClick={applyDraftDays}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 10,
                  border: 'none',
                  backgroundColor: 'var(--ccb-navy)',
                  color: '#FFFFFF',
                  fontSize: '0.92rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {draftDays.length === 0
                  ? 'Ver todas as igrejas'
                  : `Ver no mapa (${draftMatchCount})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal simples para trocar cidade (bottom-sheet no mobile, modal centralizado no PC) */}
      {showCityModal && (
        <div
          onClick={() => setShowCityModal(false)}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 50,
            backgroundColor: 'rgba(26, 29, 32, 0.42)',
            display: 'flex',
            alignItems: isDesktop ? 'center' : 'flex-end',
            justifyContent: 'center',
            padding: isDesktop ? '1.5rem' : 0,
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Escolher cidade ou bairro"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: isDesktop ? 460 : undefined,
              backgroundColor: 'var(--ccb-card)',
              borderRadius: isDesktop ? 'var(--ccb-radius-xl)' : undefined,
              borderTopLeftRadius: 'var(--ccb-radius-xl)',
              borderTopRightRadius: 'var(--ccb-radius-xl)',
              boxShadow: isDesktop ? '0 18px 44px rgba(3, 61, 96, 0.24)' : undefined,
              padding: isDesktop
                ? '1rem 1.1rem 1.4rem'
                : '1rem 1.1rem calc(1.4rem + env(safe-area-inset-bottom, 0px))',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.8rem',
              maxHeight: '75%',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: 'var(--ccb-navy)' }}>
                Escolher cidade ou bairro
              </h2>
              <button
                type="button"
                onClick={() => setShowCityModal(false)}
                aria-label="Fechar"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '999px',
                  border: '1px solid var(--ccb-border)',
                  background: 'var(--ccb-tile-bg)',
                  color: 'var(--ccb-text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCitySearchSubmit} style={{ display: 'flex', gap: 8 }}>
              <div
                className="ccb-search-box"
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '0.55rem 0.75rem',
                  borderRadius: 10,
                  border: '1px solid var(--ccb-border)',
                  backgroundColor: 'var(--ccb-tile-bg)',
                }}
              >
                <Search size={17} color="var(--ccb-text-muted)" aria-hidden="true" />
                <input
                  aria-label="Digite a cidade ou bairro"
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  placeholder="Digite a cidade ou bairro..."
                  style={{
                    flex: 1,
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    fontSize: '0.92rem',
                    color: 'var(--ccb-text-primary)',
                  }}
                />
              </div>
              <button
                type="submit"
                disabled={searchingCity}
                style={{
                  backgroundColor: 'var(--ccb-navy)',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: 10,
                  padding: '0 1rem',
                  fontSize: '0.88rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {searchingCity ? '...' : 'Ir'}
              </button>
            </form>

            {cityError && (
              <div style={{ fontSize: '0.82rem', color: '#B91C1C', fontWeight: 600 }}>{cityError}</div>
            )}

            <button
              type="button"
              onClick={() => {
                if (userLocation) {
                  setActiveCityLabel('Perto de mim');
                  setFocusTarget({ ...userLocation });
                  onFocusLocationChange?.(userLocation);
                }
                onRequestLocation?.();
                setShowCityModal(false);
              }}
              style={{
                minHeight: 44,
                borderRadius: 10,
                border: '1.5px solid var(--ccb-navy)',
                backgroundColor: 'var(--ccb-cue-today-soft)',
                color: 'var(--ccb-navy)',
                fontSize: '0.9rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                cursor: 'pointer',
              }}
            >
              <Crosshair size={16} />
              Usar minha localização atual (GPS)
            </button>

            <div className="ccb-scroll" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {BRAZIL_CITY_PRESETS.map((city) => (
                <button
                  key={city.label}
                  type="button"
                  onClick={() => {
                    const label = city.label.split('·')[0].trim();
                    const pt: GeoPoint = { lat: city.lat, lng: city.lng, label };
                    setActiveCityLabel(label);
                    setFocusTarget({ ...pt, zoom: 12 });
                    onFocusLocationChange?.(pt);
                    setShowCityModal(false);
                    fetchQuietlyAround(pt);
                  }}
                  style={{
                    textAlign: 'left',
                    minHeight: 44,
                    padding: '0.65rem 0.85rem',
                    borderRadius: 10,
                    border: '1px solid var(--ccb-border)',
                    backgroundColor: 'var(--ccb-card)',
                    color: 'var(--ccb-text-primary)',
                    fontSize: '0.9rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  {city.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
