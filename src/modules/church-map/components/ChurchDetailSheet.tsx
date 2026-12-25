import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp, MapPin, Navigation, Share2, X } from 'lucide-react';
import { formatDistance } from '../engine/geoEngine';
import { openNativeGpsRoute, shareChurchInfo } from '../engine/nativeActions';
import { formatDaysList, SERVICE_TYPE_LABELS } from '../engine/scheduleEngine';
import { buildReturnHomeCheck } from '../engine/transitCheck';
import { EvaluatedChurch, GeoPoint } from '../types';

interface ChurchDetailSheetProps {
  item: EvaluatedChurch;
  userLocation: GeoPoint | null;
  onClose: () => void;
  /** 'sheet' = cartão inferior no celular; 'panel' = coluna lateral fixa no PC */
  variant?: 'sheet' | 'panel';
}

export const ChurchDetailSheet: React.FC<ChurchDetailSheetProps> = React.memo(({
  item,
  userLocation,
  onClose,
  variant = 'sheet',
}) => {
  const isPanel = variant === 'panel';
  const { church, evaluation, distanceMeters } = item;
  const [showFullCard, setShowFullCard] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const fullCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showFullCard) return;
    const raf = requestAnimationFrame(() => {
      fullCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => cancelAnimationFrame(raf);
  }, [showFullCard]);

  const cultos = church.schedules.filter((s) => s.type === 'culto_oficial');
  const rjm = church.schedules.filter((s) => s.type === 'rjm');
  const others = church.schedules.filter((s) => s.type !== 'culto_oficial' && s.type !== 'rjm');

  const transitCheck = showFullCard
    ? buildReturnHomeCheck(church, evaluation, userLocation)
    : null;

  const bannerPalette =
    evaluation.urgency === 'live'
      ? { bg: 'var(--ccb-cue-live-soft)', border: 'var(--ccb-cue-live)', text: 'var(--ccb-cue-live)' }
      : evaluation.urgency === 'soon'
      ? { bg: 'var(--ccb-cue-soon-soft)', border: 'var(--ccb-cue-soon)', text: 'var(--ccb-cue-soon)' }
      : evaluation.urgency === 'today'
      ? { bg: 'var(--ccb-cue-today-soft)', border: 'var(--ccb-navy)', text: 'var(--ccb-navy)' }
      : { bg: 'var(--ccb-tile-bg)', border: 'var(--ccb-border)', text: 'var(--ccb-text-secondary)' };

  const handleShare = async () => {
    const res = await shareChurchInfo(church, evaluation);
    if (res === 'copied') {
      setShareFeedback('Copiado!');
      setTimeout(() => setShareFeedback(null), 2200);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role={isPanel ? 'region' : 'dialog'}
      aria-modal={isPanel ? undefined : true}
      aria-label={`Detalhes da igreja ${church.name}`}
      style={
        isPanel
          ? {
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              backgroundColor: 'var(--ccb-card)',
              height: '100%',
            }
          : {
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 30,
              backgroundColor: 'var(--ccb-card)',
              borderTopLeftRadius: 'var(--ccb-radius-xl)',
              borderTopRightRadius: 'var(--ccb-radius-xl)',
              boxShadow: 'var(--ccb-shadow-sheet)',
              borderTop: '1px solid var(--ccb-border)',
              maxHeight: '76%',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }
      }
    >
      {isPanel ? (
        <div
          style={{
            padding: '0.5rem 1.1rem',
            borderBottom: '1px solid var(--ccb-border)',
            backgroundColor: 'var(--ccb-tile-bg)',
            display: 'flex',
            alignItems: 'center',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              minHeight: 38,
              border: 'none',
              background: 'transparent',
              color: 'var(--ccb-navy)',
              fontSize: '0.88rem',
              fontWeight: 700,
              cursor: 'pointer',
              padding: '0.25rem 0',
            }}
          >
            <ArrowLeft size={17} />
            Voltar para a lista
          </button>
        </div>
      ) : (
        /* Grab handle no mobile */
        <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 10, paddingBottom: 4, flexShrink: 0 }}>
          <div style={{ width: 42, height: 4, borderRadius: 999, backgroundColor: 'var(--ccb-border)' }} />
        </div>
      )}

      <div
        className="ccb-scroll"
        style={{
          overflowY: 'auto',
          padding: isPanel ? '1rem 1.15rem 1rem' : '0.35rem 1.1rem 0.85rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.85rem',
          flex: 1,
          minHeight: 0,
        }}
      >
        {/* Nome da igreja + distância + fechar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1 }}>
            <h2
              style={{
                margin: 0,
                fontSize: '1.2rem',
                lineHeight: 1.25,
                fontWeight: 700,
                color: 'var(--ccb-navy)',
              }}
            >
              {church.name}
            </h2>
            {distanceMeters !== null && (
              <span
                style={{
                  backgroundColor: 'var(--ccb-tile-bg)',
                  color: 'var(--ccb-text-muted)',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  padding: '0.2rem 0.55rem',
                  borderRadius: 8,
                }}
              >
                {formatDistance(distanceMeters)}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar cartão"
            style={{
              width: 38,
              height: 38,
              borderRadius: '999px',
              border: '1px solid var(--ccb-border)',
              backgroundColor: 'var(--ccb-tile-bg)',
              color: 'var(--ccb-text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={19} />
          </button>
        </div>

        {/* Faixa principal do próximo culto + endereço */}
        <div
          style={{
            backgroundColor: bannerPalette.bg,
            border: `1px solid ${bannerPalette.border}`,
            borderRadius: 'var(--ccb-radius-md)',
            padding: '0.7rem 0.85rem',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ fontSize: '0.96rem', fontWeight: 700, color: bannerPalette.text, lineHeight: 1.3 }}>
            {evaluation.statusLabel}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 5,
              fontSize: '0.84rem',
              color: 'var(--ccb-text-primary)',
              lineHeight: 1.35,
            }}
          >
            <MapPin size={15} style={{ marginTop: 2, flexShrink: 0, color: 'var(--ccb-navy)' }} />
            <span>{church.address}</span>
          </div>
        </div>

        {/* Bloco limpo de Dias de Culto */}
        <div
          style={{
            backgroundColor: 'var(--ccb-tile-bg)',
            borderRadius: 'var(--ccb-radius-md)',
            padding: '0.7rem 0.85rem',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--ccb-navy)' }}>
            Dias de Culto
          </div>

          {church.schedules.length === 0 ? (
            <div style={{ fontSize: '0.86rem', color: 'var(--ccb-text-muted)', lineHeight: 1.4 }}>
              Horários ainda não confirmados para esta igreja. Consulte o Relatório Digital oficial.
            </div>
          ) : (
            <>
              {cultos.length > 0 && (
                <div style={{ fontSize: '0.9rem', color: 'var(--ccb-text-primary)', lineHeight: 1.45 }}>
                  <strong>Cultos:</strong>{' '}
                  {cultos
                    .map((s) => `${formatDaysList(s.days, s.recurrenceNote)} às ${s.startTime}`)
                    .join(' · ')}
                </div>
              )}
              {rjm.length > 0 && (
                <div style={{ fontSize: '0.88rem', color: 'var(--ccb-text-secondary)', lineHeight: 1.4 }}>
                  <strong>Jovens e Menores (RJM):</strong>{' '}
                  {rjm
                    .map((s) => `${formatDaysList(s.days, s.recurrenceNote)} às ${s.startTime}`)
                    .join(' · ')}
                </div>
              )}
              {others.map((o) => (
                <div key={o.id} style={{ fontSize: '0.86rem', color: 'var(--ccb-text-secondary)', lineHeight: 1.4 }}>
                  <strong>{SERVICE_TYPE_LABELS[o.type]}:</strong>{' '}
                  {formatDaysList(o.days, o.recurrenceNote)} às {o.startTime}
                </div>
              ))}
            </>
          )}
        </div>

        {/* Ficha completa opcional (expandida apenas se a pessoa tocar) */}
        {showFullCard && (
          <div
            ref={fullCardRef}
            style={{
              backgroundColor: 'var(--ccb-card)',
              border: '1px solid var(--ccb-border)',
              borderRadius: 'var(--ccb-radius-md)',
              padding: '0.7rem 0.85rem',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: '0.84rem',
              color: 'var(--ccb-text-secondary)',
            }}
          >
            {church.administration && (
              <div>
                <strong>Registro:</strong> {church.administration}
              </div>
            )}
            {church.notes && (
              <div>
                <strong>Referência:</strong> {church.notes}
              </div>
            )}
            {transitCheck && (transitCheck.nearestBus || transitCheck.nearestRail) && (
              <div>
                <strong>Transporte próximo:</strong>{' '}
                {[
                  transitCheck.nearestBus
                    ? `${transitCheck.nearestBus.name} (${transitCheck.nearestBus.distanceMeters} m)`
                    : null,
                  transitCheck.nearestRail
                    ? `${transitCheck.nearestRail.name} (${transitCheck.nearestRail.walkMinutes} min a pé)`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>
        )}

      </div>

      {/* Rodapé fixo de ações: sempre visível mesmo em telas de 360px com letra máxima (A+)! */}
      <div
        style={{
          flexShrink: 0,
          borderTop: '1px solid var(--ccb-border)',
          backgroundColor: 'var(--ccb-card)',
          padding: isPanel
            ? '0.75rem 1.15rem 1rem'
            : '0.65rem 1.1rem calc(0.85rem + env(safe-area-inset-bottom, 0px))',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
          <button
            type="button"
            onClick={() => openNativeGpsRoute(church)}
            style={{
              width: '100%',
              minHeight: 46,
              backgroundColor: 'var(--ccb-navy)',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: 'var(--ccb-radius-md)',
              padding: '0.65rem 1rem',
              fontSize: '0.95rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              cursor: 'pointer',
            }}
          >
            <Navigation size={18} />
            Traçar Rota no GPS
          </button>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            <button
              type="button"
              onClick={handleShare}
              style={{
                minHeight: 42,
                backgroundColor: 'var(--ccb-card)',
                color: 'var(--ccb-navy)',
                border: '1.5px solid var(--ccb-navy)',
                borderRadius: 'var(--ccb-radius-md)',
                padding: '0.5rem 0.6rem',
                fontSize: '0.85rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                cursor: 'pointer',
              }}
            >
              <Share2 size={16} />
              {shareFeedback ?? 'Compartilhar'}
            </button>

            <button
              type="button"
              onClick={() => setShowFullCard((v) => !v)}
              style={{
                minHeight: 42,
                backgroundColor: 'var(--ccb-chrome)',
                color: 'var(--ccb-navy)',
                border: 'none',
                borderRadius: 'var(--ccb-radius-md)',
                padding: '0.5rem 0.6rem',
                fontSize: '0.85rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              {showFullCard ? 'Menos detalhes' : 'Ver ficha completa'}
              {showFullCard ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
          </div>
      </div>
    </div>
  );
});
