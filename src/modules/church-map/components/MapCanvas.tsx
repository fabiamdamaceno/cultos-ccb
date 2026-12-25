import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Minus, Plus } from 'lucide-react';
import { BoundingBox, DayOfWeek, EvaluatedChurch, GeoPoint, RegionalCluster } from '../types';
import { ChurchSpriteLayer } from './ChurchSpriteLayer';

interface MapCanvasProps {
  churches: EvaluatedChurch[];
  clusters?: RegionalCluster[];
  showClusters?: boolean;
  selectedChurchId: string | null;
  onSelectChurch: (churchId: string | null) => void;
  onSelectCluster?: (cluster: RegionalCluster) => void;
  userLocation: GeoPoint | null;
  focusTarget?: (GeoPoint & { zoom?: number }) | null;
  isVisible?: boolean;
  /** Em mobile desloca o pino para cima do cartão inferior; no PC centraliza livremente */
  hasBottomSheet?: boolean;
  /** Dias escolhidos quando o filtro "Dias" está ativo */
  selectedDays?: DayOfWeek[];
  /** Posição dos botões de zoom (+ / −): topo-direita no PC, rodapé-direita compacto no mobile */
  zoomControlPosition?: 'top-right' | 'bottom-right' | 'hidden';
  /** Distância do rodapé quando zoomControlPosition === 'bottom-right' */
  zoomControlBottomOffset?: number;
  /** Callback quando o usuário toca no mapa fora de pinos (ex.: fechar popover de legenda) */
  onMapTap?: () => void;
  onBoundsChange?: (bounds: BoundingBox, zoom: number) => void;
}

function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `
      <div style="position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
        <div style="position:absolute;width:34px;height:34px;border-radius:50%;background:rgba(29,114,232,0.18);"></div>
        <div style="position:relative;width:14px;height:14px;border-radius:50%;background:#1D72E8;border:2.5px solid #FFFFFF;box-shadow:0 1px 4px rgba(0,0,0,0.28);"></div>
      </div>
    `,
  });
}

const MapCanvasInner: React.FC<MapCanvasProps> = ({
  churches,
  clusters = [],
  showClusters = false,
  selectedChurchId,
  onSelectChurch,
  onSelectCluster,
  userLocation,
  focusTarget,
  isVisible = true,
  hasBottomSheet = true,
  selectedDays = [],
  zoomControlPosition = 'top-right',
  zoomControlBottomOffset = 142,
  onMapTap,
  onBoundsChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const spriteLayerRef = useRef<ChurchSpriteLayer | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const onBoundsChangeRef = useRef(onBoundsChange);
  const onSelectChurchRef = useRef(onSelectChurch);
  const onSelectClusterRef = useRef(onSelectCluster);
  const onMapTapRef = useRef(onMapTap);
  const churchesRef = useRef(churches);
  const selectedIdRef = useRef(selectedChurchId);

  onBoundsChangeRef.current = onBoundsChange;
  onSelectChurchRef.current = onSelectChurch;
  onSelectClusterRef.current = onSelectCluster;
  onMapTapRef.current = onMapTap;
  churchesRef.current = churches;
  selectedIdRef.current = selectedChurchId;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = userLocation
      ? [userLocation.lat, userLocation.lng]
      : [-23.5986, -46.6056];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: 14,
      zoomControl: false,
      preferCanvas: true,
      fadeAnimation: false,
      zoomAnimation: true,
      inertia: true,
      inertiaDeceleration: 3000,
      bounceAtZoomLimits: false,
      tapTolerance: 18,
    });

    // Tiles Esri: no mobile (hasBottomSheet) economiza 3G/RAM com keepBuffer=1 e updateWhenIdle=true
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
        updateWhenIdle: hasBottomSheet,
        updateWhenZooming: false,
        keepBuffer: hasBottomSheet ? 1 : 2,
      }
    ).addTo(map);

    const spriteLayer = new ChurchSpriteLayer(
      (id) => {
        onSelectChurchRef.current(id);
      },
      (cluster) => {
        // Estado -> abre cidades do estado (zoom 8); Cidade -> abre pinos individuais da cidade (zoom 12)!
        const targetZoom = cluster.level === 'state' ? 8 : Math.max(map.getZoom() + 3, 12);
        map.setView([cluster.lat, cluster.lng], targetZoom, { animate: true, duration: 0.35 });
        onSelectClusterRef.current?.(cluster);
      }
    );
    spriteLayer.addTo(map);
    spriteLayer.setData(churchesRef.current, selectedIdRef.current);
    spriteLayerRef.current = spriteLayer;

    const emitBounds = () => {
      if (!onBoundsChangeRef.current) return;
      const b = map.getBounds();
      onBoundsChangeRef.current(
        {
          south: b.getSouth(),
          west: b.getWest(),
          north: b.getNorth(),
          east: b.getEast(),
        },
        map.getZoom()
      );
    };

    // Leaflet já dispara `moveend` ao fim de todo zoom; ouvir só `moveend` evita chamadas duplicadas!
    map.on('moveend', emitBounds);
    map.on('click', () => {
      onMapTapRef.current?.();
    });
    map.whenReady(() => {
      window.setTimeout(emitBounds, 80);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      spriteLayerRef.current = null;
      userMarkerRef.current = null;
    };
  }, []);

  // Reajusta tamanho instantaneamente ao voltar de aba ou redimensionar tela (mobile <-> desktop)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isVisible) return;
    const raf = requestAnimationFrame(() => {
      map.invalidateSize({ animate: false, pan: false });
      spriteLayerRef.current?.redrawNow();
    });
    return () => cancelAnimationFrame(raf);
  }, [isVisible, hasBottomSheet]);

  // Move quando houver foco explícito; em mobile desloca para cima do cartão inferior, no PC centraliza livre
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    const zoom = focusTarget.zoom ?? Math.max(map.getZoom(), 14);
    if (hasBottomSheet && selectedIdRef.current) {
      const size = map.getSize();
      const targetPt = map.project([focusTarget.lat, focusTarget.lng], zoom);
      const offsetCenter = map.unproject(targetPt.add([0, Math.round(size.y * 0.28)]), zoom);
      map.setView(offsetCenter, zoom, { animate: true, duration: 0.28 });
    } else {
      map.setView([focusTarget.lat, focusTarget.lng], zoom, {
        animate: true,
        duration: 0.28,
      });
    }
  }, [focusTarget, hasBottomSheet]);

  // Atualiza ponto azul do usuário sem recriar o marcador; oculta no zoom regional para não tampar selos numéricos!
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!userLocation || showClusters) {
      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
        userMarkerRef.current = null;
      }
      return;
    }
    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng([userLocation.lat, userLocation.lng]);
    } else {
      userMarkerRef.current = L.marker([userLocation.lat, userLocation.lng], {
        icon: createUserLocationIcon(),
        zIndexOffset: 100,
        interactive: false,
      }).addTo(map);
    }
  }, [userLocation, showClusters]);

  // Redesenha UM único <canvas> em <0.6ms (zero criação/destruição de DOM!)
  useEffect(() => {
    spriteLayerRef.current?.setData(churches, selectedChurchId, selectedDays);
  }, [churches, selectedChurchId, selectedDays]);

  useEffect(() => {
    spriteLayerRef.current?.setClusters(clusters, showClusters);
  }, [clusters, showClusters]);

  // Em mobile, se o pino selecionado ficaria encoberto pelo cartão inferior, sobe suavemente só o necessário
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedChurchId || !hasBottomSheet) return;
    const found = churchesRef.current.find((c) => c.church.id === selectedChurchId);
    if (!found) return;
    const pt = map.latLngToContainerPoint([found.church.lat, found.church.lng]);
    const size = map.getSize();
    if (size.y > 0 && pt.y > size.y * 0.46) {
      map.panBy([0, Math.round(pt.y - size.y * 0.30)], { animate: true, duration: 0.22 });
    }
  }, [selectedChurchId, hasBottomSheet]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <div
        ref={containerRef}
        style={{ width: '100%', height: '100%', position: 'relative', zIndex: 1 }}
      />

      {/* Botões de Zoom (+ / −): grandes no topo (PC) ou compactos acima do GPS (Mobile) */}
      {zoomControlPosition !== 'hidden' && (
        <div
          style={{
            position: 'absolute',
            right: 12,
            top: zoomControlPosition === 'top-right' ? 12 : undefined,
            bottom:
              zoomControlPosition === 'bottom-right'
                ? `calc(${zoomControlBottomOffset}px + env(safe-area-inset-bottom, 0px))`
                : undefined,
            zIndex: 16,
            display: 'flex',
            flexDirection: 'column',
            borderRadius: zoomControlPosition === 'bottom-right' ? 10 : 12,
            overflow: 'hidden',
            border: '1px solid var(--ccb-border)',
            backgroundColor: 'rgba(255, 255, 255, 0.96)',
            boxShadow: 'var(--ccb-shadow-card)',
          }}
        >
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="Aproximar mapa"
            title="Aproximar mapa"
            style={{
              width: zoomControlPosition === 'bottom-right' ? 40 : 48,
              height: zoomControlPosition === 'bottom-right' ? 40 : 48,
              border: 'none',
              borderBottom: '1px solid var(--ccb-border)',
              background: 'transparent',
              color: 'var(--ccb-navy)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Plus size={zoomControlPosition === 'bottom-right' ? 19 : 22} strokeWidth={2.5} />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="Afastar mapa"
            title="Afastar mapa"
            style={{
              width: zoomControlPosition === 'bottom-right' ? 40 : 48,
              height: zoomControlPosition === 'bottom-right' ? 40 : 48,
              border: 'none',
              background: 'transparent',
              color: 'var(--ccb-navy)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Minus size={zoomControlPosition === 'bottom-right' ? 19 : 22} strokeWidth={2.5} />
          </button>
        </div>
      )}
    </div>
  );
};

export const MapCanvas = React.memo(MapCanvasInner);
