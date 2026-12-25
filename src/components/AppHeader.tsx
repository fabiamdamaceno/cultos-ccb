import React from 'react';

export type TextScale = 'normal' | 'maior' | 'grande';

interface AppHeaderProps {
  title: string;
  textScale: TextScale;
  onDecreaseText: () => void;
  onIncreaseText: () => void;
  showBrandIcon?: boolean;
}

export const AppHeader: React.FC<AppHeaderProps> = React.memo(({
  title,
  textScale,
  onDecreaseText,
  onIncreaseText,
  showBrandIcon = false,
}) => {
  const canDec = textScale !== 'normal';
  const canInc = textScale !== 'grande';

  return (
    <header
      style={{
        backgroundColor: 'var(--ccb-chrome)',
        color: 'var(--ccb-navy)',
        padding: showBrandIcon ? '0.6rem 1.15rem' : '0.65rem 0.9rem 0.72rem',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '0.6rem',
        flexShrink: 0,
        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.08)',
        zIndex: 40,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
        {showBrandIcon && (
          <img
            src="/icon.svg"
            alt="Cultos CCB"
            width={30}
            height={30}
            style={{ borderRadius: 7, flexShrink: 0 }}
          />
        )}
        <h1
          style={{
            margin: 0,
            fontSize: '1.15rem',
            lineHeight: 1.25,
            fontWeight: 600,
            color: 'var(--ccb-navy)',
            minWidth: 0,
            flex: 1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {title}
        </h1>
      </div>

      {/* Padrão oficial do Estatuto CCB: botões A- / A+ */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <button
          type="button"
          onClick={onDecreaseText}
          disabled={!canDec}
          aria-label="Diminuir tamanho da letra"
          title="Diminuir letra"
          style={{
            backgroundColor: 'var(--ccb-navy)',
            color: '#FFFFFF',
            opacity: canDec ? 1 : 0.45,
            border: 'none',
            borderRadius: 6,
            minWidth: 38,
            minHeight: 34,
            padding: '0 0.55rem',
            fontSize: '0.82rem',
            fontWeight: 700,
            cursor: canDec ? 'pointer' : 'default',
          }}
        >
          A-
        </button>
        <button
          type="button"
          onClick={onIncreaseText}
          disabled={!canInc}
          aria-label="Aumentar tamanho da letra"
          title="Aumentar letra"
          style={{
            backgroundColor: 'var(--ccb-navy)',
            color: '#FFFFFF',
            opacity: canInc ? 1 : 0.45,
            border: 'none',
            borderRadius: 6,
            minWidth: 38,
            minHeight: 34,
            padding: '0 0.55rem',
            fontSize: '0.82rem',
            fontWeight: 700,
            cursor: canInc ? 'pointer' : 'default',
          }}
        >
          A+
        </button>
      </div>
    </header>
  );
});
