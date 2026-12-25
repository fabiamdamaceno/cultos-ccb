import React from 'react';
import { Clock, Radio } from 'lucide-react';
import { UrgencyLevel } from '../types';

interface UrgencyBadgeProps {
  urgency: UrgencyLevel;
  label: string;
  compact?: boolean;
}

const STYLE_MAP: Record<
  UrgencyLevel,
  { bg: string; color: string; border?: string }
> = {
  live: {
    bg: 'var(--ccb-urgency-live-soft)',
    color: 'var(--ccb-urgency-live)',
    border: 'rgba(11, 110, 85, 0.25)',
  },
  soon: {
    bg: 'var(--ccb-urgency-soon-soft)',
    color: 'var(--ccb-urgency-soon)',
    border: 'rgba(184, 98, 7, 0.28)',
  },
  today: {
    bg: 'var(--ccb-brand-primary-soft)',
    color: 'var(--ccb-brand-primary)',
    border: 'rgba(3, 61, 96, 0.16)',
  },
  tomorrow: {
    bg: 'var(--ccb-urgency-tomorrow-soft)',
    color: 'var(--ccb-urgency-tomorrow)',
    border: 'rgba(74, 117, 150, 0.22)',
  },
  later: {
    bg: 'var(--ccb-bg-subtle)',
    color: 'var(--ccb-text-muted)',
  },
  unconfirmed: {
    bg: 'var(--ccb-bg-subtle)',
    color: 'var(--ccb-text-muted)',
  },
};

export const UrgencyBadge: React.FC<UrgencyBadgeProps> = ({
  urgency,
  label,
  compact = false,
}) => {
  const palette = STYLE_MAP[urgency];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        backgroundColor: palette.bg,
        color: palette.color,
        border: palette.border ? `1px solid ${palette.border}` : '1px solid transparent',
        borderRadius: 'var(--ccb-radius-sm)',
        padding: compact ? '0.2rem 0.5rem' : '0.3rem 0.6rem',
        fontSize: compact ? '0.74rem' : '0.78rem',
        fontWeight: 700,
        lineHeight: 1.25,
        maxWidth: '100%',
      }}
    >
      {urgency === 'live' && <Radio size={13} strokeWidth={2.4} style={{ flexShrink: 0 }} />}
      {urgency === 'soon' && <Clock size={13} strokeWidth={2.4} style={{ flexShrink: 0 }} />}
      <span>{label}</span>
    </span>
  );
};
