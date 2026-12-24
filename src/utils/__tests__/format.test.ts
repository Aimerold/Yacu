import { formatDuration, formatRelativeTime } from '@/utils/format';

describe('formatDuration', () => {
  it('formate 0 seconde', () => {
    expect(formatDuration(0)).toBe('0:00');
  });

  it('formate moins de 10 secondes avec un zéro', () => {
    expect(formatDuration(5)).toBe('0:05');
  });

  it('formate une minute', () => {
    expect(formatDuration(60)).toBe('1:00');
  });

  it('formate 1 minute 23 secondes', () => {
    expect(formatDuration(83)).toBe('1:23');
  });

  it('formate 10 minutes 5 secondes', () => {
    expect(formatDuration(605)).toBe('10:05');
  });

  it('formate plus d\'une heure', () => {
    expect(formatDuration(3665)).toBe('1:01:05');
  });

  it('ignore les secondes négatives', () => {
    expect(formatDuration(-10)).toBe('0:00');
  });

  it('arrondit les décimales', () => {
    expect(formatDuration(61.6)).toBe('1:02');
  });
});

describe('formatRelativeTime', () => {
  it("retourne 'a l instant' en dessous d'une minute", () => {
    const now = new Date('2024-01-15T12:00:00Z');
    expect(formatRelativeTime('2024-01-15T11:59:30Z', now)).toBe("à l'instant");
  });

  it('formate les minutes', () => {
    const now = new Date('2024-01-15T12:00:00Z');
    expect(formatRelativeTime('2024-01-15T11:55:00Z', now)).toBe('il y a 5 min');
  });

  it('formate les heures', () => {
    const now = new Date('2024-01-15T12:00:00Z');
    expect(formatRelativeTime('2024-01-15T09:00:00Z', now)).toBe('il y a 3 h');
  });

  it('formate les jours', () => {
    const now = new Date('2024-01-15T12:00:00Z');
    expect(formatRelativeTime('2024-01-12T12:00:00Z', now)).toBe('il y a 3 j');
  });

  it('retombe sur formatCallDate au-dela de 7 jours', () => {
    const now = new Date('2024-01-15T12:00:00Z');
    const result = formatRelativeTime('2024-01-05T12:00:00Z', now);
    expect(result).toMatch(/^le 05\/01 à \d{2}:\d{2}$/);
  });

  it('retourne une chaine vide pour une date invalide', () => {
    expect(formatRelativeTime('not-a-date')).toBe('');
  });
});
