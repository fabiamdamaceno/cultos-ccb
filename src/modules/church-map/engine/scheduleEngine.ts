import {
  Church,
  DayOfWeek,
  MapFilterPreset,
  NextServiceEvaluation,
  ServiceSchedule,
  ServiceType,
  UrgencyLevel,
} from '../types';

export const DAY_SHORT_LABELS: Record<DayOfWeek, string> = {
  0: 'Dom',
  1: 'Seg',
  2: 'Ter',
  3: 'Qua',
  4: 'Qui',
  5: 'Sex',
  6: 'Sáb',
};

export const DAY_FULL_LABELS: Record<DayOfWeek, string> = {
  0: 'Domingo',
  1: 'Segunda-feira',
  2: 'Terça-feira',
  3: 'Quarta-feira',
  4: 'Quinta-feira',
  5: 'Sexta-feira',
  6: 'Sábado',
};

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  culto_oficial: 'Culto Oficial',
  rjm: 'Reunião de Jovens e Menores (RJM)',
  mocidade: 'Reunião da Mocidade',
  ensaio_local: 'Ensaio Local (Músicos)',
  ensaio_regional: 'Ensaio Regional',
  libras: 'Culto com Intérprete (Libras)',
  batismo: 'Batismo',
};

export const SERVICE_TYPE_SHORT: Record<ServiceType, string> = {
  culto_oficial: 'Culto Oficial',
  rjm: 'RJM',
  mocidade: 'Mocidade',
  ensaio_local: 'Ensaio Local',
  ensaio_regional: 'Ensaio Reg.',
  libras: 'Libras',
  batismo: 'Batismo',
};

export const URGENCY_PRIORITY: Record<UrgencyLevel, number> = {
  live: 0,
  soon: 1,
  today: 2,
  tomorrow: 3,
  later: 4,
  unconfirmed: 5,
};

const timeMinutesCache = new Map<string, number>();

function parseTimeToMinutes(hhmm: string): number {
  const cached = timeMinutesCache.get(hhmm);
  if (cached !== undefined) return cached;
  const colonIdx = hhmm.indexOf(':');
  const h = colonIdx > 0 ? Number(hhmm.slice(0, colonIdx)) || 0 : 0;
  const m = colonIdx > 0 ? Number(hhmm.slice(colonIdx + 1)) || 0 : 0;
  const mins = h * 60 + m;
  timeMinutesCache.set(hhmm, mins);
  return mins;
}

export interface ScheduleTimeContext {
  todayDow: DayOfWeek;
  tomorrowDow: DayOfWeek;
  nowMinutes: number;
  todayNth: number;
  todayIsLastWeek: boolean;
  tomorrowNth: number;
  tomorrowIsLastWeek: boolean;
  todayMidnightMs: number;
}

export function createScheduleTimeContext(now: Date = new Date()): ScheduleTimeContext {
  const todayDow = now.getDay() as DayOfWeek;
  const todayDom = now.getDate();
  const todayMonth = now.getMonth();
  const todayNextWeek = new Date(now.getFullYear(), todayMonth, todayDom + 7);

  const tomorrowDate = new Date(now.getFullYear(), todayMonth, todayDom + 1);
  const tomorrowDow = tomorrowDate.getDay() as DayOfWeek;
  const tomorrowDom = tomorrowDate.getDate();
  const tomorrowMonth = tomorrowDate.getMonth();
  const tomorrowNextWeek = new Date(tomorrowDate.getFullYear(), tomorrowMonth, tomorrowDom + 7);

  const todayMidnightMs = new Date(now.getFullYear(), todayMonth, todayDom).getTime();

  return {
    todayDow,
    tomorrowDow,
    nowMinutes: now.getHours() * 60 + now.getMinutes(),
    todayNth: Math.ceil(todayDom / 7),
    todayIsLastWeek: todayNextWeek.getMonth() !== todayMonth,
    tomorrowNth: Math.ceil(tomorrowDom / 7),
    tomorrowIsLastWeek: tomorrowNextWeek.getMonth() !== tomorrowMonth,
    todayMidnightMs,
  };
}

export function formatCountdown(minutes: number): string {
  if (minutes <= 0) return 'agora';
  if (minutes < 60) return `em ${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `em ${h}h` : `em ${h}h${String(m).padStart(2, '0')}`;
}

export function formatCountdownLong(minutes: number): string {
  if (minutes <= 0) return 'agora';
  if (minutes < 60) return `em ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (m === 0) return h === 1 ? 'em 1 hora' : `em ${h} horas`;
  return `em ${h}h ${m}min`;
}

export function formatDaysList(days: DayOfWeek[], recurrenceNote?: string): string {
  const sorted = [...days].sort((a, b) => a - b);
  const daysText =
    sorted.length === 1
      ? DAY_FULL_LABELS[sorted[0]]
      : sorted.map((d) => DAY_SHORT_LABELS[d]).join(', ');

  const note = recurrenceNote?.trim();
  if (!note) return daysText;

  // Se a nota de recorrência já traz o dia da semana (ex.: "1º Sábado"), retorna direto;
  // se traz só ordinais (ex.: "2ª e 4ª"), combina com o dia ("2ª e 4ª Terça-feira")!
  const lower = note
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/(dom|seg|ter|qua|qui|sex|sab)/.test(lower)) {
    return note;
  }
  return daysText ? `${note} ${daysText}` : note;
}

/**
 * Converte nota de recorrência mensal em bitmask compatível com `ccb-core`:
 * `0` = toda semana; bits `0..4` = 1ª..5ª semana; bit `5` (`0x20`) = última semana.
 */
export function parseRecurrenceMask(raw?: string): number {
  if (!raw) return 0;
  const note = raw.trim().toLowerCase();
  if (!note) return 0;

  let mask = 0;
  if (note.includes('últim') || note.includes('ultim')) {
    mask |= 1 << 5;
  }
  for (const m of note.matchAll(/([1-5])[ºªo°]/g)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 5) mask |= 1 << (n - 1);
  }
  return mask;
}

export function matchesMonthlyRecurrenceFast(
  schedule: ServiceSchedule,
  nth: number,
  isLastWeek: boolean
): boolean {
  const mask = parseRecurrenceMask(schedule.recurrenceNote);
  if (mask === 0) return true;
  if ((mask & (1 << 5)) !== 0 && isLastWeek) return true;
  if (nth >= 1 && nth <= 5) {
    return (mask & (1 << (nth - 1))) !== 0;
  }
  return false;
}

const EMPTY_SCHEDULES: ServiceSchedule[] = [];

export function evaluateChurchSchedules(
  church: Church,
  nowOrCtx: Date | ScheduleTimeContext = new Date()
): NextServiceEvaluation {
  if (!church.schedules || church.schedules.length === 0) {
    return {
      urgency: 'unconfirmed',
      schedule: null,
      minutesUntilStart: null,
      minutesRemaining: null,
      nextDate: null,
      pinBadgeText: null,
      statusLabel: 'Horários não confirmados · consulte o Relatório Digital',
      todayServices: EMPTY_SCHEDULES,
      tomorrowServices: EMPTY_SCHEDULES,
    };
  }

  const ctx: ScheduleTimeContext =
    nowOrCtx instanceof Date ? createScheduleTimeContext(nowOrCtx) : nowOrCtx;

  const { todayDow, tomorrowDow, nowMinutes, todayMidnightMs } = ctx;

  const todayServices: ServiceSchedule[] = [];
  const tomorrowServices: ServiceSchedule[] = [];

  for (let i = 0; i < church.schedules.length; i++) {
    const s = church.schedules[i];
    if (s.days.includes(todayDow) && matchesMonthlyRecurrenceFast(s, ctx.todayNth, ctx.todayIsLastWeek)) {
      todayServices.push(s);
    }
    if (
      s.days.includes(tomorrowDow) &&
      matchesMonthlyRecurrenceFast(s, ctx.tomorrowNth, ctx.tomorrowIsLastWeek)
    ) {
      tomorrowServices.push(s);
    }
  }

  if (todayServices.length > 1) {
    todayServices.sort((a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime));
  }
  if (tomorrowServices.length > 1) {
    tomorrowServices.sort((a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime));
  }

  // 1. Check if any service is LIVE right now
  for (let i = 0; i < todayServices.length; i++) {
    const s = todayServices[i];
    const startMin = parseTimeToMinutes(s.startTime);
    const dur = s.durationMinutes ?? 75;
    if (nowMinutes >= startMin && nowMinutes < startMin + dur) {
      return {
        urgency: 'live',
        schedule: s,
        minutesUntilStart: startMin - nowMinutes,
        minutesRemaining: startMin + dur - nowMinutes,
        nextDate: new Date(todayMidnightMs + startMin * 60000),
        pinBadgeText: 'AGORA',
        statusLabel: `${SERVICE_TYPE_SHORT[s.type]} acontecendo agora · ${s.startTime}`,
        todayServices,
        tomorrowServices,
      };
    }
  }

  // 2. Check upcoming services TODAY
  for (let i = 0; i < todayServices.length; i++) {
    const upcomingToday = todayServices[i];
    const startMin = parseTimeToMinutes(upcomingToday.startTime);
    if (startMin <= nowMinutes) continue;

    const diff = startMin - nowMinutes;
    const nextDate = new Date(todayMidnightMs + startMin * 60000);

    if (diff <= 120) {
      return {
        urgency: 'soon',
        schedule: upcomingToday,
        minutesUntilStart: diff,
        minutesRemaining: null,
        nextDate,
        pinBadgeText: formatCountdown(diff),
        statusLabel: `${SERVICE_TYPE_SHORT[upcomingToday.type]} começa ${formatCountdownLong(diff)} · ${upcomingToday.startTime}`,
        todayServices,
        tomorrowServices,
      };
    }

    return {
      urgency: 'today',
      schedule: upcomingToday,
      minutesUntilStart: diff,
      minutesRemaining: null,
      nextDate,
      pinBadgeText: upcomingToday.startTime,
      statusLabel: `${SERVICE_TYPE_SHORT[upcomingToday.type]} hoje às ${upcomingToday.startTime}`,
      todayServices,
      tomorrowServices,
    };
  }

  // 3. Check TOMORROW
  if (tomorrowServices.length > 0) {
    const firstTomorrow = tomorrowServices[0];
    const startMin = parseTimeToMinutes(firstTomorrow.startTime);
    const diff = 24 * 60 - nowMinutes + startMin;
    return {
      urgency: 'tomorrow',
      schedule: firstTomorrow,
      minutesUntilStart: diff,
      minutesRemaining: null,
      nextDate: new Date(todayMidnightMs + (24 * 60 + startMin) * 60000),
      pinBadgeText: 'Amanhã',
      statusLabel: `Amanhã (${DAY_SHORT_LABELS[tomorrowDow]}) às ${firstTomorrow.startTime} · ${SERVICE_TYPE_SHORT[firstTomorrow.type]}`,
      todayServices,
      tomorrowServices,
    };
  }

  // 4. Find next service within next 2..7 days
  for (let offset = 2; offset <= 7; offset++) {
    const targetDow = ((todayDow + offset) % 7) as DayOfWeek;
    let best: ServiceSchedule | null = null;
    let bestMin = Infinity;
    for (let i = 0; i < church.schedules.length; i++) {
      const s = church.schedules[i];
      if (!s.days.includes(targetDow)) continue;
      const m = parseTimeToMinutes(s.startTime);
      if (m < bestMin) {
        bestMin = m;
        best = s;
      }
    }
    if (best) {
      return {
        urgency: 'later',
        schedule: best,
        minutesUntilStart: offset * 24 * 60 - nowMinutes + bestMin,
        minutesRemaining: null,
        nextDate: new Date(todayMidnightMs + (offset * 24 * 60 + bestMin) * 60000),
        pinBadgeText: null,
        statusLabel: `Próximo: ${DAY_SHORT_LABELS[targetDow]} às ${best.startTime} · ${SERVICE_TYPE_SHORT[best.type]}`,
        todayServices,
        tomorrowServices,
      };
    }
  }

  return {
    urgency: 'later',
    schedule: church.schedules[0] ?? null,
    minutesUntilStart: null,
    minutesRemaining: null,
    nextDate: null,
    pinBadgeText: null,
    statusLabel: 'Cultos em outros dias',
    todayServices,
    tomorrowServices,
  };
}

export function getScheduleForDays(
  church: Church,
  selectedDays: DayOfWeek[]
): ServiceSchedule | null {
  if (selectedDays.length === 0 || church.schedules.length === 0) return null;
  let best: ServiceSchedule | null = null;
  let bestMin = Infinity;
  for (let i = 0; i < church.schedules.length; i++) {
    const s = church.schedules[i];
    let matches = false;
    for (let d = 0; d < selectedDays.length; d++) {
      if (s.days.includes(selectedDays[d])) {
        matches = true;
        break;
      }
    }
    if (!matches) continue;
    // Prioriza Culto Oficial antes de RJM/Ensaio, depois menor horário
    const priorityBoost = s.type === 'culto_oficial' ? 0 : 2000;
    const score = priorityBoost + parseTimeToMinutes(s.startTime);
    if (score < bestMin) {
      bestMin = score;
      best = s;
    }
  }
  return best;
}

export function matchesSelectedDays(church: Church, selectedDays: DayOfWeek[]): boolean {
  return getScheduleForDays(church, selectedDays) !== null;
}

export function matchesFilterPreset(
  church: Church,
  evaluation: NextServiceEvaluation,
  filter: MapFilterPreset,
  selectedDays: DayOfWeek[] = []
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'now_or_soon':
      return evaluation.urgency === 'live' || evaluation.urgency === 'soon';
    case 'today':
      return (
        evaluation.urgency === 'live' ||
        evaluation.urgency === 'soon' ||
        evaluation.urgency === 'today'
      );
    case 'days':
      return selectedDays.length === 0 ? true : matchesSelectedDays(church, selectedDays);
    case 'tomorrow':
      return evaluation.tomorrowServices.length > 0;
    case 'rjm':
      return church.schedules.some((s) => s.type === 'rjm' || s.type === 'mocidade');
    case 'ensaio':
      return church.schedules.some(
        (s) => s.type === 'ensaio_local' || s.type === 'ensaio_regional'
      );
  }
}

export function summarizeSchedulesCompact(schedules: ServiceSchedule[]): string {
  if (!schedules.length) return 'Horários não confirmados · consulte o Relatório Digital';
  const oficial = schedules.find((s) => s.type === 'culto_oficial');
  const rjm = schedules.find((s) => s.type === 'rjm');
  const parts: string[] = [];
  if (oficial) {
    parts.push(`Culto: ${formatDaysList(oficial.days, oficial.recurrenceNote)} ${oficial.startTime}`);
  }
  if (rjm) {
    parts.push(`RJM: ${formatDaysList(rjm.days, rjm.recurrenceNote)} ${rjm.startTime}`);
  }
  if (parts.length === 0) {
    const first = schedules[0];
    parts.push(
      `${SERVICE_TYPE_SHORT[first.type]}: ${formatDaysList(first.days, first.recurrenceNote)} ${first.startTime}`
    );
  }
  return parts.join(' · ');
}
