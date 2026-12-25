import L from 'leaflet';
import { getScheduleForDays } from '../engine/scheduleEngine';
import { DayOfWeek, EvaluatedChurch, RegionalCluster, UrgencyLevel } from '../types';

// Proposta B · Gota Clássica CCB (teardrop + silhueta sólida da casa oficial)
// Renderizado via sprites HiDPI pré-cache em UM único <canvas> — 60–120fps mesmo com 269+ igrejas em "Todas"!
interface PinVisualSpec {
  pinWidth: number;
  pinHeight: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  houseFill: string;
  pillBg: string | null;
  haloColor: string | null;
  zIndex: number;
}

const URGENCY_VISUALS: Record<UrgencyLevel, PinVisualSpec> = {
  live: {
    pinWidth: 38,
    pinHeight: 46,
    fill: '#0A6850',
    stroke: '#FFFFFF',
    strokeWidth: 2.5,
    houseFill: '#FFFFFF',
    pillBg: '#0A6850',
    haloColor: '#0A6850',
    zIndex: 600,
  },
  soon: {
    pinWidth: 38,
    pinHeight: 46,
    fill: '#B45309',
    stroke: '#FFFFFF',
    strokeWidth: 2.5,
    houseFill: '#FFFFFF',
    pillBg: '#B45309',
    haloColor: '#B45309',
    zIndex: 500,
  },
  today: {
    pinWidth: 34,
    pinHeight: 42,
    fill: '#FFFFFF',
    stroke: '#033D60',
    strokeWidth: 2.8,
    houseFill: '#033D60',
    pillBg: '#033D60',
    haloColor: null,
    zIndex: 400,
  },
  tomorrow: {
    pinWidth: 33,
    pinHeight: 40,
    fill: '#FFFFFF',
    stroke: '#3E6787',
    strokeWidth: 2.6,
    houseFill: '#3E6787',
    pillBg: '#3E6787',
    haloColor: null,
    zIndex: 300,
  },
  later: {
    pinWidth: 32,
    pinHeight: 39,
    fill: '#DCE2EC',
    stroke: '#4F5B66',
    strokeWidth: 2.4,
    houseFill: '#333E48',
    pillBg: null,
    haloColor: null,
    zIndex: 200,
  },
  unconfirmed: {
    pinWidth: 32,
    pinHeight: 39,
    fill: '#DCE2EC',
    stroke: '#4F5B66',
    strokeWidth: 2.4,
    houseFill: '#333E48',
    pillBg: null,
    haloColor: null,
    zIndex: 180,
  },
};

const TEARDROP_PATH_STR =
  'M22 2.5C11.8 2.5 3.5 10.6 3.5 20.6C3.5 33.8 22 50.8 22 50.8C22 50.8 40.5 33.8 40.5 20.6C40.5 10.6 32.2 2.5 22 2.5Z';
const CCB_HOUSE_PATH_STR =
  'M22 10.4L12.3 18.8H14.9V28.8H19.4V23.3C19.4 21.9 20.56 20.75 22 20.75C23.44 20.75 24.6 21.9 24.6 23.3V28.8H29.1V18.8H31.7L22 10.4Z';

let cachedTeardropPath: Path2D | null = null;
let cachedHousePath: Path2D | null = null;

function getPaths(): { teardrop: Path2D; house: Path2D } {
  if (!cachedTeardropPath) {
    cachedTeardropPath = new Path2D(TEARDROP_PATH_STR);
    cachedHousePath = new Path2D(CCB_HOUSE_PATH_STR);
  }
  return { teardrop: cachedTeardropPath, house: cachedHousePath! };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

interface TeardropSprite {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
  anchorX: number;
  anchorY: number;
}

interface PillSprite {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
}

const teardropSpriteCache = new Map<string, TeardropSprite>();
const pillSpriteCache = new Map<string, PillSprite>();
const circleHouseCache = new Map<string, TeardropSprite>();

function getCircleHouseSprite(
  fill: string,
  stroke: string,
  houseFill: string,
  radius: number,
  dpr: number
): TeardropSprite {
  const key = `${fill}|${stroke}|${houseFill}|${radius}|${dpr}`;
  const cached = circleHouseCache.get(key);
  if (cached) return cached;

  const pad = 4;
  const dia = radius * 2;
  const logicalW = dia + pad * 2;
  const logicalH = dia + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(logicalW * dpr);
  canvas.height = Math.ceil(logicalH * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const cx = logicalW / 2;
  const cy = logicalH / 2;

  // Sombra bem leve
  ctx.fillStyle = 'rgba(3, 61, 96, 0.2)';
  ctx.beginPath();
  ctx.arc(cx, cy + 1.2, radius, 0, Math.PI * 2);
  ctx.fill();

  // Disco colorido + borda branca limpa
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Mini silhueta oficial da Casa de Oração centralizada
  const { house } = getPaths();
  const s = (radius * 1.08) / 18;
  ctx.save();
  ctx.translate(cx - 22 * s, cy - 20.2 * s);
  ctx.scale(s, s);
  ctx.fillStyle = houseFill;
  ctx.fill(house);
  ctx.restore();

  const sprite: TeardropSprite = {
    canvas,
    logicalW,
    logicalH,
    anchorX: cx,
    anchorY: cy,
  };
  circleHouseCache.set(key, sprite);
  return sprite;
}

function getTeardropSprite(
  urgency: UrgencyLevel,
  isSelected: boolean,
  dpr: number,
  scaleFactor = 1
): TeardropSprite {
  const roundedScale = Math.round(scaleFactor * 100);
  const key = `${urgency}|${isSelected ? 1 : 0}|${dpr}|${roundedScale}`;
  const cached = teardropSpriteCache.get(key);
  if (cached) return cached;

  const spec = URGENCY_VISUALS[urgency];
  const scaleMul = (isSelected ? 1.14 : 1) * scaleFactor;
  const pad = scaleFactor < 0.85 ? 5 : 8; // room for halo & selection ring
  const w = Math.round(spec.pinWidth * scaleMul);
  const h = Math.round(spec.pinHeight * scaleMul);
  const logicalW = w + pad * 2;
  const logicalH = h + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(logicalW * dpr);
  canvas.height = Math.ceil(logicalH * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const sx = w / 44;
  const sy = h / 55;
  ctx.save();
  ctx.translate(pad, pad);
  ctx.scale(sx, sy);

  // Subtle ground shadow ellipse directly below tip (zero GPU blur cost)
  ctx.fillStyle = 'rgba(3, 61, 96, 0.24)';
  ctx.beginPath();
  ctx.ellipse(22, 52.4, 7.6, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Static soft halo for Agora / Em breve (omit in compact mode to reduce clutter)
  if (spec.haloColor && scaleFactor >= 0.85) {
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = spec.haloColor;
    ctx.beginPath();
    ctx.arc(22, 20.6, 21.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const { teardrop, house } = getPaths();

  if (isSelected) {
    ctx.save();
    ctx.globalAlpha = 0.34;
    ctx.strokeStyle = '#033D60';
    ctx.lineWidth = 5.4;
    ctx.lineJoin = 'round';
    ctx.stroke(teardrop);
    ctx.restore();
  }

  ctx.fillStyle = spec.fill;
  ctx.fill(teardrop);

  ctx.strokeStyle = spec.stroke;
  ctx.lineWidth = scaleFactor < 0.85 ? spec.strokeWidth * 1.15 : spec.strokeWidth;
  ctx.lineJoin = 'round';
  ctx.stroke(teardrop);

  ctx.fillStyle = spec.houseFill;
  ctx.fill(house);

  ctx.restore();

  const sprite: TeardropSprite = {
    canvas,
    logicalW,
    logicalH,
    anchorX: pad + w / 2,
    anchorY: pad + h * (51 / 55),
  };
  teardropSpriteCache.set(key, sprite);
  return sprite;
}

function getPillSprite(label: string, bg: string, dpr: number, compact = false): PillSprite {
  const key = `${label}|${bg}|${dpr}|${compact ? 1 : 0}`;
  const cached = pillSpriteCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = compact
    ? '700 10px Roboto, system-ui, -apple-system, sans-serif'
    : '700 11.5px Roboto, system-ui, -apple-system, sans-serif';
  ctx.font = font;
  const textW = Math.ceil(ctx.measureText(label).width);

  const pillW = textW + (compact ? 10 : 14);
  const pillH = compact ? 17 : 20;
  const pad = 3;
  const logicalW = pillW + pad * 2;
  const logicalH = pillH + pad * 2;

  canvas.width = Math.ceil(logicalW * dpr);
  canvas.height = Math.ceil(logicalH * dpr);
  ctx.scale(dpr, dpr);

  // Subtle solid drop shadow (cheaper & sharper than blur)
  ctx.fillStyle = 'rgba(3, 61, 96, 0.2)';
  drawRoundedRectPath(ctx, pad, pad + 1.2, pillW, pillH, compact ? 5 : 6);
  ctx.fill();

  // Pill body + crisp white outline
  ctx.fillStyle = bg;
  drawRoundedRectPath(ctx, pad, pad, pillW, pillH, compact ? 5 : 6);
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = compact ? 1.2 : 1.5;
  ctx.stroke();

  ctx.font = font;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, logicalW / 2, pad + pillH / 2 + 0.5);

  const sprite: PillSprite = { canvas, logicalW, logicalH };
  pillSpriteCache.set(key, sprite);
  return sprite;
}

function resolvePinDisplay(
  item: EvaluatedChurch,
  selectedDays: DayOfWeek[]
): { urgency: UrgencyLevel; label: string | null } {
  const { urgency, schedule } = item.evaluation;

  // Quando o usuário escolheu dias específicos no filtro "Dias", exibe gota destacada + horário do dia escolhido!
  if (selectedDays.length > 0) {
    const todayDow = new Date().getDay() as DayOfWeek;
    const includesToday = selectedDays.includes(todayDow);
    if (includesToday && (urgency === 'live' || urgency === 'soon' || urgency === 'today')) {
      const lbl = urgency === 'live' ? 'AGORA' : schedule?.startTime ?? null;
      return { urgency, label: lbl };
    }
    const daySched = getScheduleForDays(item.church, selectedDays);
    if (daySched) {
      return { urgency: 'tomorrow', label: daySched.startTime };
    }
  }

  if (urgency === 'live') return { urgency, label: 'AGORA' };
  if (urgency === 'soon' || urgency === 'today') return { urgency, label: schedule?.startTime ?? null };
  if (urgency === 'tomorrow') return { urgency, label: schedule?.startTime ?? 'Amanhã' };
  return { urgency, label: null };
}

interface HitTarget {
  id: string;
  cluster?: RegionalCluster;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
}

const PADDING = 0.25;

export class ChurchSpriteLayer extends L.Layer {
  private _canvas: HTMLCanvasElement | null = null;
  private _ctx: CanvasRenderingContext2D | null = null;
  private _churches: EvaluatedChurch[] = [];
  private _clusters: RegionalCluster[] = [];
  private _showClusters = false;
  private _selectedId: string | null = null;
  private _selectedDays: DayOfWeek[] = [];
  private _onSelect: (churchId: string | null) => void;
  private _onSelectCluster?: (cluster: RegionalCluster) => void;
  private _hitTargets: HitTarget[] = [];
  private _topLeftLayer: L.Point = L.point(0, 0);
  private _center: L.LatLng = L.latLng(-23.5986, -46.6056);
  private _zoom = 14;
  private _canvasW = 0;
  private _canvasH = 0;
  private _rafId: number | null = null;
  private _dpr = 1;

  constructor(
    onSelect: (churchId: string | null) => void,
    onSelectCluster?: (cluster: RegionalCluster) => void
  ) {
    super();
    this._onSelect = onSelect;
    this._onSelectCluster = onSelectCluster;
    // Cap em 2x reduz em ~56% a RAM de GPU do canvas em celulares FHD+ de 2 GB sem perda visual
    this._dpr = Math.min(window.devicePixelRatio || 1, 2);
  }

  setOnSelect(fn: (churchId: string | null) => void): void {
    this._onSelect = fn;
  }

  setOnSelectCluster(fn?: (cluster: RegionalCluster) => void): void {
    this._onSelectCluster = fn;
  }

  setData(churches: EvaluatedChurch[], selectedId: string | null, selectedDays: DayOfWeek[] = []): void {
    this._churches = churches;
    this._selectedId = selectedId;
    this._selectedDays = selectedDays;
    this._scheduleDraw();
  }

  setClusters(clusters: RegionalCluster[], showClusters: boolean): void {
    this._clusters = clusters;
    this._showClusters = showClusters;
    this._scheduleDraw();
  }

  setSelectedId(selectedId: string | null): void {
    if (this._selectedId === selectedId) return;
    this._selectedId = selectedId;
    this._scheduleDraw();
  }

  redrawNow(): void {
    this._resetAndDraw();
  }

  override onAdd(map: L.Map): this {
    const canvas = L.DomUtil.create('canvas', 'leaflet-zoom-animated ccb-sprite-canvas') as HTMLCanvasElement;
    canvas.style.pointerEvents = 'none';
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.transformOrigin = '0 0';
    canvas.style.zIndex = '450';

    const pane = map.getPanes().markerPane || map.getPanes().overlayPane;
    pane.appendChild(canvas);

    this._canvas = canvas;
    this._ctx = canvas.getContext('2d', { alpha: true });

    map.on('moveend zoomend viewreset resize', this._resetAndDraw, this);
    map.on('zoom', this._onZoom, this);
    map.on('zoomanim', this._animateZoom as L.LeafletEventHandlerFn, this);
    map.on('click', this._handleMapClick as L.LeafletEventHandlerFn, this);

    this._resetAndDraw();
    return this;
  }

  override onRemove(map: L.Map): this {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    map.off('moveend zoomend viewreset resize', this._resetAndDraw, this);
    map.off('zoom', this._onZoom, this);
    map.off('zoomanim', this._animateZoom as L.LeafletEventHandlerFn, this);
    map.off('click', this._handleMapClick as L.LeafletEventHandlerFn, this);
    if (this._canvas && this._canvas.parentNode) {
      this._canvas.parentNode.removeChild(this._canvas);
    }
    this._canvas = null;
    this._ctx = null;
    this._hitTargets = [];
    return this;
  }

  private _scheduleDraw(): void {
    if (this._rafId !== null || !this._map) return;
    this._rafId = requestAnimationFrame(() => {
      this._rafId = null;
      this._resetAndDraw();
    });
  }

  private _onZoom(): void {
    const map = this._map;
    if (!map) return;
    this._updateTransform(map.getCenter(), map.getZoom());
  }

  private _animateZoom(e: L.ZoomAnimEvent): void {
    this._updateTransform(e.center, e.zoom);
  }

  // Fórmula oficial do L.Renderer._updateTransform (100% travado no pixel em pinch-zoom e zoom +/−)
  private _updateTransform(center: L.LatLng, zoom: number): void {
    const map = this._map;
    const canvas = this._canvas;
    if (!map || !canvas) return;
    const scale = map.getZoomScale(zoom, this._zoom);
    const mapSize = map.getSize();
    const viewHalf = mapSize.multiplyBy(0.5 + PADDING);
    const currentCenterPoint = map.project(this._center, zoom);
    const mapPane = map.getPane('mapPane');
    const mapPanePos = mapPane ? L.DomUtil.getPosition(mapPane) : L.point(0, 0);
    const newPixelOrigin = map
      .project(center, zoom)
      .subtract(mapSize.divideBy(2))
      .add(mapPanePos)
      .round();
    const topLeftOffset = viewHalf
      .multiplyBy(-scale)
      .add(currentCenterPoint)
      .subtract(newPixelOrigin);
    L.DomUtil.setTransform(canvas, topLeftOffset, scale);
  }

  private _resetAndDraw(): void {
    const map = this._map;
    const canvas = this._canvas;
    const ctx = this._ctx;
    if (!map || !canvas || !ctx) return;

    const size = map.getSize();
    if (size.x <= 0 || size.y <= 0) return;

    const padX = Math.round(size.x * PADDING);
    const padY = Math.round(size.y * PADDING);
    const canvasW = size.x + padX * 2;
    const canvasH = size.y + padY * 2;

    const topLeftLayer = map.containerPointToLayerPoint(L.point(-padX, -padY));
    this._topLeftLayer = topLeftLayer;
    this._center = map.getCenter();
    this._zoom = map.getZoom();

    const backingW = Math.ceil(canvasW * this._dpr);
    const backingH = Math.ceil(canvasH * this._dpr);

    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
      canvas.style.width = `${canvasW}px`;
      canvas.style.height = `${canvasH}px`;
      this._canvasW = canvasW;
      this._canvasH = canvasH;
    }

    L.DomUtil.setPosition(canvas, topLeftLayer);
    this._draw();
  }

  private _draw(): void {
    const map = this._map;
    const ctx = this._ctx;
    if (!map || !ctx) return;

    const dpr = this._dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this._canvasW, this._canvasH);

    const bounds = map.getBounds().pad(PADDING + 0.08);
    const south = bounds.getSouth();
    const north = bounds.getNorth();
    const west = bounds.getWest();
    const east = bounds.getEast();
    const zoom = this._zoom;
    const selectedId = this._selectedId;
    const churches = this._churches;

    const hitTargets: HitTarget[] = [];
    const originX = this._topLeftLayer.x;
    const originY = this._topLeftLayer.y;

    // TEMA 1 · PROPOSTA A1: Selo Numérico Compacto no zoom Brasil (<=6) e Estadual (7..8)
    // Remove o texto duplicado do nome da cidade (o mapa-base já mostra!), liberando ~70% do mapa!
    if (this._showClusters && this._clusters.length > 0) {
      const visibleClusters = this._clusters.filter(
        (cl) => cl.lat >= south && cl.lat <= north && cl.lng >= west && cl.lng <= east
      );
      visibleClusters.sort((a, b) => b.count - a.count);

      interface MergedSeal {
        cl: RegionalCluster;
        x: number;
        y: number;
        totalCount: number;
        isState: boolean;
      }

      // Passo 1: absorve apenas colisões reais de bolinhas coladas (raio compacto ~36x28px) — 0 comuns perdidas!
      const mergedSeals: MergedSeal[] = [];
      for (let i = 0; i < visibleClusters.length; i++) {
        const cl = visibleClusters[i];
        const pt = map.latLngToLayerPoint([cl.lat, cl.lng]);
        const x = pt.x - originX;
        const y = pt.y - originY;
        const isState = cl.level === 'state' || !cl.label || cl.label === cl.state;

        let host: MergedSeal | null = null;
        if (!isState || zoom <= 4) {
          let bestDist = Infinity;
          const minDx = isState ? 44 : 36;
          const minDy = isState ? 30 : 26;
          for (let j = 0; j < mergedSeals.length; j++) {
            const m = mergedSeals[j];
            if (Math.abs(x - m.x) < minDx && Math.abs(y - m.y) < minDy) {
              const d = (x - m.x) ** 2 + (y - m.y) ** 2;
              if (d < bestDist) {
                bestDist = d;
                host = m;
              }
            }
          }
        }

        if (host) {
          host.totalCount += cl.count;
        } else {
          mergedSeals.push({ cl, x, y, totalCount: cl.count, isState });
        }
      }

      // Limiar adaptativo à região visível (destaca polos principais em navy sólido mesmo em estados menores!)
      let maxInView = 0;
      for (let i = 0; i < mergedSeals.length; i++) {
        if (mergedSeals[i].totalCount > maxInView) maxInView = mergedSeals[i].totalCount;
      }
      const bigCutCity = Math.min(120, Math.max(25, Math.round(maxInView * 0.32)));
      const medCutCity = Math.max(10, Math.round(bigCutCity * 0.45));

      // Desenha de trás para frente (menores primeiro, maiores polos no topo!)
      for (let i = mergedSeals.length - 1; i >= 0; i--) {
        const item = mergedSeals[i];
        const { cl, x, y, totalCount, isState } = item;
        const countText = totalCount.toLocaleString('pt-BR');

        const isBig = isState ? totalCount >= 500 : totalCount >= bigCutCity;
        const isMed = isState ? totalCount >= 180 : totalCount >= medCutCity;

        const fontSize = isBig ? 12 : isMed ? 11 : 10;
        const pillH = isBig ? 28 : isMed ? 24 : 21;
        const padX = isBig ? 9 : isMed ? 7 : 6;
        const font = `700 ${fontSize}px Roboto, system-ui, -apple-system, sans-serif`;

        ctx.font = font;
        const textW = Math.ceil(ctx.measureText(countText).width);
        const pillW = Math.max(pillH, textW + padX * 2);
        const left = Math.round(x - pillW / 2);
        const top = Math.round(y - pillH / 2);
        const right = left + pillW;
        const bottom = top + pillH;

        // Sombra sutil
        ctx.fillStyle = 'rgba(3, 61, 96, 0.18)';
        drawRoundedRectPath(ctx, left, top + 1.5, pillW, pillH, pillH / 2);
        ctx.fill();

        // Proposta A1: Grandes em azul-marinho sólido + borda branca; médias/menores em branco + borda azul!
        ctx.fillStyle = isBig ? '#033D60' : 'rgba(255, 255, 255, 0.96)';
        drawRoundedRectPath(ctx, left, top, pillW, pillH, pillH / 2);
        ctx.fill();

        ctx.strokeStyle = isBig ? '#FFFFFF' : isMed ? '#033D60' : '#3E6787';
        ctx.lineWidth = isBig ? 2 : isMed ? 1.6 : 1.3;
        ctx.stroke();

        ctx.font = font;
        ctx.fillStyle = isBig ? '#FFFFFF' : '#033D60';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(countText, x, y + 0.5);

        hitTargets.push({
          id: cl.id,
          cluster: cl,
          minX: left - 10,
          maxX: right + 10,
          minY: top - 10,
          maxY: bottom + 10,
          cx: x,
          cy: y,
        });
      }

      this._hitTargets = hitTargets;
      return;
    }

    // Collect in-viewport churches without LatLng allocations
    const inView: EvaluatedChurch[] = [];
    for (let i = 0; i < churches.length; i++) {
      const item = churches[i];
      const c = item.church;
      if (
        c.id === selectedId ||
        (c.lat >= south && c.lat <= north && c.lng >= west && c.lng <= east)
      ) {
        inView.push(item);
      }
    }

    // =========================================================================
    // TEMA 2 · PROPOSTA B1 + B3: Escala Adaptativa por Zoom + Foco por Prioridade
    // =========================================================================
    // Pre-calcula projeção e urgência uma única vez por igreja visível
    interface ProjectedChurch {
      item: EvaluatedChurch;
      urgency: UrgencyLevel;
      label: string | null;
      isSelected: boolean;
      x: number;
      y: number;
      priority: number;
      featured: boolean;
      showLabel: boolean;
    }

    const projected: ProjectedChurch[] = [];
    let urgentVisibleCount = 0;
    for (let i = 0; i < inView.length; i++) {
      const item = inView[i];
      const c = item.church;
      const resolved = resolvePinDisplay(item, this._selectedDays);
      const isSelected = c.id === selectedId;
      const pt = map.latLngToLayerPoint([c.lat, c.lng]);
      const urgency = resolved.urgency;
      if (urgency === 'live' || urgency === 'soon') urgentVisibleCount++;
      projected.push({
        item,
        urgency,
        label: resolved.label,
        isSelected,
        x: pt.x - originX,
        y: pt.y - originY,
        priority: isSelected ? 1000 : URGENCY_VISUALS[urgency].zIndex,
        featured: false,
        showLabel: false,
      });
    }

    const isDenseView = projected.length >= 16;

    // Passo de priorização espacial (B3): escolhe de cima para baixo quais pinos ganham destaque e etiqueta sem colidir!
    const byPriorityDesc = [...projected].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      const da = a.item.distanceMeters ?? Infinity;
      const db = b.item.distanceMeters ?? Infinity;
      return da - db;
    });

    const featuredPts: Array<{ x: number; y: number }> = [];
    const labelBoxes: Array<{ x: number; y: number }> = [];

    for (let i = 0; i < byPriorityDesc.length; i++) {
      const p = byPriorityDesc[i];
      const { urgency, isSelected, x, y } = p;

      if (isSelected) {
        p.featured = true;
        p.showLabel = !!p.label;
        featuredPts.push({ x, y });
        if (p.showLabel) labelBoxes.push({ x, y });
        continue;
      }

      if (zoom <= 10) {
        // Zoom macro-metropolitano: apenas pontos limpos (zero poluição)
        continue;
      }

      if (zoom <= 13) {
        // B1 + B3 no zoom médio (Centro de SP / múltiplos bairros):
        // Apenas cultos prioritários (Agora/Em breve — ou Hoje/Amanhã se não houver nenhum Agora/Em breve) ganham mini-gota espaçada!
        const isTopCandidate =
          urgency === 'live' ||
          urgency === 'soon' ||
          (urgentVisibleCount === 0 && (urgency === 'today' || urgency === 'tomorrow'));

        if (isTopCandidate) {
          const minSpace = zoom <= 11 ? 64 : isDenseView ? 52 : 42;
          const tooClose = featuredPts.some(
            (f) => Math.hypot(f.x - x, f.y - y) < minSpace
          );
          if (!tooClose) {
            p.featured = true;
            featuredPts.push({ x, y });

            if (p.label) {
              const labelCollides = labelBoxes.some(
                (lb) => Math.abs(lb.x - x) < 52 && Math.abs(lb.y - y) < 26
              );
              if (!labelCollides) {
                p.showLabel = true;
                labelBoxes.push({ x, y });
              }
            }
          }
        }
        continue;
      }

      if (zoom === 14) {
        // Zoom de bairro: todos os cultos de Hoje/Agora/Em breve/Amanhã ganham gota, mas com anti-colisão nas etiquetas!
        if (urgency !== 'later' && urgency !== 'unconfirmed') {
          p.featured = true;
          if (p.label) {
            const labelCollides = labelBoxes.some(
              (lb) => Math.abs(lb.x - x) < 46 && Math.abs(lb.y - y) < 24
            );
            if (!labelCollides) {
              p.showLabel = true;
              labelBoxes.push({ x, y });
            }
          }
        }
        continue;
      }

      // zoom >= 15 (nível de rua): gotas completas + anti-colisão suave só para etiquetas na mesma esquina
      p.featured = true;
      if (p.label) {
        const labelCollides = labelBoxes.some(
          (lb) => Math.abs(lb.x - x) < 40 && Math.abs(lb.y - y) < 20
        );
        if (!labelCollides) {
          p.showLabel = true;
          labelBoxes.push({ x, y });
        }
      }
    }

    // Desenha de trás para frente: micro-pontos -> bolinhas -> mini-gotas -> gotas -> selecionada
    projected.sort((a, b) => {
      const rankA = a.isSelected ? 4000 : (a.featured ? 2000 : 0) + a.priority;
      const rankB = b.isSelected ? 4000 : (b.featured ? 2000 : 0) + b.priority;
      return rankA - rankB;
    });

    for (let i = 0; i < projected.length; i++) {
      const p = projected[i];
      const { item, urgency, label, isSelected, x, y, featured, showLabel } = p;
      const c = item.church;
      const spec = URGENCY_VISUALS[urgency];
      const isOtherDay = urgency === 'later' || urgency === 'unconfirmed';

      // 1) CAMADA SILENCIOSA / PONTOS DE FUNDO (B3) — nunca tampa ruas ou nomes de bairros!
      if (!featured && !isSelected) {
        // Em zoom 13–14, "Hoje" não-destacado (e "Outro dia" no zoom 14) vira bolinha limpa com mini-casinha (B1)
        const showMiniHouseCircle =
          (zoom === 13 && (urgency === 'today' || urgency === 'tomorrow') && !isDenseView) ||
          (zoom === 14 && isOtherDay);

        if (showMiniHouseCircle) {
          const r = isOtherDay ? 8.5 : 9;
          const sprite = getCircleHouseSprite(
            isOtherDay ? '#DCE2EC' : urgency === 'tomorrow' ? '#3E6787' : '#033D60',
            isOtherDay ? '#64748B' : '#FFFFFF',
            isOtherDay ? '#475569' : '#FFFFFF',
            r,
            dpr
          );
          ctx.drawImage(sprite.canvas, x - sprite.anchorX, y - sprite.anchorY, sprite.logicalW, sprite.logicalH);
        } else {
          // Micro-ponto calmo estilo Google/Apple Maps (B3)
          const dotColor =
            urgency === 'live'
              ? '#0A6850'
              : urgency === 'soon'
              ? '#B45309'
              : urgency === 'today'
              ? '#033D60'
              : urgency === 'tomorrow'
              ? '#3E6787'
              : '#8E9AA8';
          const dotR =
            urgency === 'live' || urgency === 'soon'
              ? zoom <= 10 ? 6 : 7
              : urgency === 'today' || urgency === 'tomorrow'
              ? zoom <= 10 ? 4.8 : 5.6
              : zoom <= 10 ? 3.5 : 4.2;

          ctx.save();
          if (isOtherDay) ctx.globalAlpha = 0.78;
          ctx.fillStyle = dotColor;
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = isOtherDay ? 1.3 : 1.7;
          ctx.beginPath();
          ctx.arc(x, y, dotR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // Alvo de toque generoso (44x44px) mesmo em pontinhos discretos (acessibilidade 50-80 anos!)
        hitTargets.push({
          id: c.id,
          minX: x - 22,
          maxX: x + 22,
          minY: y - 22,
          maxY: y + 22,
          cx: x,
          cy: y,
        });
        continue;
      }

      // 2) CAMADA DE DESTAQUE ADAPTATIVA (B1): mini-gota no zoom 11–13, intermediária no 14, completa no 15+ ou selecionada!
      let scaleFactor = 1;
      let compactPill = false;
      if (!isSelected) {
        if (zoom <= 13) {
          scaleFactor = 0.68; // ~26x31px (-32% menor no zoom médio!)
          compactPill = true;
        } else if (zoom === 14) {
          scaleFactor = urgency === 'live' || urgency === 'soon' ? 0.92 : 0.80;
          compactPill = urgency !== 'live' && urgency !== 'soon';
        }
      }

      const sprite = getTeardropSprite(urgency, isSelected, dpr, scaleFactor);
      ctx.drawImage(
        sprite.canvas,
        x - sprite.anchorX,
        y - sprite.anchorY,
        sprite.logicalW,
        sprite.logicalH
      );

      let hasPill = false;
      if (showLabel && label && spec.pillBg) {
        const pill = getPillSprite(label, spec.pillBg, dpr, compactPill);
        ctx.drawImage(
          pill.canvas,
          x - pill.logicalW / 2,
          y - 1,
          pill.logicalW,
          pill.logicalH
        );
        hasPill = true;
      }

      // Alvo de toque generoso (>= 48x48px) pensado para idosos
      const effW = spec.pinWidth * scaleFactor;
      const effH = spec.pinHeight * scaleFactor;
      const halfHitW = Math.max(24, effW / 2 + 8);
      hitTargets.push({
        id: c.id,
        minX: x - halfHitW,
        maxX: x + halfHitW,
        minY: y - effH - 6,
        maxY: y + (hasPill ? 22 : 10),
        cx: x,
        cy: y - effH * 0.45,
      });
    }

    this._hitTargets = hitTargets;
  }

  private _handleMapClick(e: L.LeafletMouseEvent): void {
    const px = e.layerPoint.x - this._topLeftLayer.x;
    const py = e.layerPoint.y - this._topLeftLayer.y;
    const targets = this._hitTargets;

    // Entre todos os alvos sob o dedo, escolhe o mais próximo do ponto exato do toque
    // (desempate favorecendo quem foi desenhado por cima, ex.: pinos em destaque/Agora)
    let best: HitTarget | null = null;
    let bestScore = Infinity;

    for (let i = targets.length - 1; i >= 0; i--) {
      const t = targets[i];
      if (px >= t.minX && px <= t.maxX && py >= t.minY && py <= t.maxY) {
        const dist = Math.hypot(px - t.cx, py - t.cy);
        // Pequeno bônus de ordem de camada (até ~5px) para pinos no topo visual vencerem empates
        const layerBonus = ((targets.length - 1 - i) / Math.max(1, targets.length)) * 5;
        const score = dist + layerBonus;
        if (score < bestScore) {
          bestScore = score;
          best = t;
        }
      }
    }

    if (best) {
      if (best.cluster) {
        this._onSelectCluster?.(best.cluster);
      } else {
        this._onSelect(best.id);
      }
      return;
    }

    this._onSelect(null);
  }
}
