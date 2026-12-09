import { formatDuration } from '@/utils/format';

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
