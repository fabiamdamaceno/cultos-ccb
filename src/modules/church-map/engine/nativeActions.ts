import { Church, NextServiceEvaluation } from '../types';
import { formatDaysList, SERVICE_TYPE_SHORT } from './scheduleEngine';

declare global {
  interface Window {
    CCBAndroid?: {
      openGps: (lat: number, lng: number, label: string) => void;
      shareText: (title: string, text: string) => void;
    };
  }
}

/**
 * Abre o GPS nativo do aparelho (`geo:` intent no Android -> Google Maps ou Waze escolhido pelo usuário),
 * ou Google Maps universal quando rodando no navegador / iOS.
 */
export function openNativeGpsRoute(church: Church): void {
  const label = `CCB — ${church.name}`;
  if (window.CCBAndroid?.openGps) {
    window.CCBAndroid.openGps(church.lat, church.lng, label);
    return;
  }
  const url = `https://www.google.com/maps/dir/?api=1&destination=${church.lat},${church.lng}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Monta mensagem limpa para enviar no WhatsApp / menu de compartilhamento do celular.
 */
export function buildChurchShareText(
  church: Church,
  evaluation: NextServiceEvaluation
): string {
  const lines: string[] = [`CCB — ${church.name}`];
  if (evaluation.statusLabel) {
    lines.push(evaluation.statusLabel);
  }
  if (church.schedules.length > 0) {
    const cultos = church.schedules.filter((s) => s.type === 'culto_oficial');
    const rjm = church.schedules.filter((s) => s.type === 'rjm');
    if (cultos.length > 0) {
      lines.push(
        `Cultos: ${cultos
          .map((c) => `${formatDaysList(c.days, c.recurrenceNote)} ${c.startTime}`)
          .join(' · ')}`
      );
    }
    if (rjm.length > 0) {
      lines.push(
        `RJM: ${rjm
          .map((c) => `${formatDaysList(c.days, c.recurrenceNote)} ${c.startTime}`)
          .join(' · ')}`
      );
    }
    const others = church.schedules.filter(
      (s) => s.type !== 'culto_oficial' && s.type !== 'rjm'
    );
    for (const o of others) {
      lines.push(
        `${SERVICE_TYPE_SHORT[o.type]}: ${formatDaysList(o.days, o.recurrenceNote)} ${o.startTime}`
      );
    }
  }
  lines.push('');
  lines.push(`Endereço: ${church.address}`);
  lines.push(`Abrir no mapa: https://maps.google.com/?q=${church.lat},${church.lng}`);
  return lines.join('\n');
}

/**
 * Abre a folha nativa de compartilhamento (WhatsApp, SMS, etc.) ou copia para a área de transferência.
 * Retorna `'shared'` ou `'copied'`.
 */
export async function shareChurchInfo(
  church: Church,
  evaluation: NextServiceEvaluation
): Promise<'shared' | 'copied'> {
  const title = `CCB — ${church.name}`;
  const text = buildChurchShareText(church, evaluation);

  if (window.CCBAndroid?.shareText) {
    window.CCBAndroid.shareText(title, text);
    return 'shared';
  }

  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return 'shared';
    } catch {
      // user cancelled or unsupported — fall through to copy
    }
  }

  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // ignore clipboard errors on restricted contexts
  }
  return 'copied';
}
