function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

/** Heure d'un message : 14:05 */
export function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Date courte pour la liste des conversations : heure, « Hier » ou 03/11 */
export function formatListTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return formatMessageTime(iso);
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return 'Hier';
  }

  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

/**
 * Date relative courte pour un appel :
 * « il y a 5 min », « il y a 2 h », « Hier à 18:30 », « Aujourd'hui à 14:05 »,
 * « le 03/11 à 14:05 ».
 */
export function formatCallDate(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const minutes = Math.floor((now.getTime() - date.getTime()) / 60000);

  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24 && date.toDateString() === now.toDateString()) {
    return `il y a ${hours} h`;
  }

  const time = formatMessageTime(iso);

  if (date.toDateString() === now.toDateString()) {
    return `aujourd'hui à ${time}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return `hier à ${time}`;
  }

  return `le ${pad(date.getDate())}/${pad(date.getMonth() + 1)} à ${time}`;
}

/** Dernière activité : « vu à l'instant », « vu il y a 5 min », « vu hier à 18:30 »… */
export function formatLastSeen(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const minutes = Math.floor((now.getTime() - date.getTime()) / 60000);

  if (minutes < 1) return "vu à l'instant";
  if (minutes < 60) return `vu il y a ${minutes} min`;

  const time = formatMessageTime(iso);

  if (date.toDateString() === now.toDateString()) {
    return `vu aujourd'hui à ${time}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return `vu hier à ${time}`;
  }

  return `vu le ${pad(date.getDate())}/${pad(date.getMonth() + 1)} à ${time}`;
}

/** Date d'inscription : « Membre depuis novembre 2026 » */
export function formatMemberSince(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `Membre depuis ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** Date relative pour le fil d'actualité : « à l'instant », « il y a 5 min », « il y a 3 h », « il y a 2 j ». */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const diffSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffSeconds < 60) return "à l'instant";

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `il y a ${diffMinutes} min`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `il y a ${diffHours} h`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `il y a ${diffDays} j`;

  return formatCallDate(iso, now);
}

/** Durée en secondes formatée : 0:05, 1:23, 10:05 */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  const remainingSeconds = seconds % 60;

  const mm = pad(remainingMinutes);
  const ss = pad(remainingSeconds);

  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }

  return `${minutes}:${ss}`;
}


