export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

/**
 * Normalise ce que l'utilisateur tape : minuscules, sans accents,
 * espaces remplacés par « _ », caractères non autorisés retirés, 20 maximum.
 */
export function normalizeUsername(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, USERNAME_MAX_LENGTH);
}

/** Message d'erreur précis, ou null si le nom d'utilisateur est valide. */
export function usernameError(value: string): string | null {
  if (value.length < USERNAME_MIN_LENGTH) {
    return `Username must be at least ${USERNAME_MIN_LENGTH} characters.`;
  }

  if (value.length > USERNAME_MAX_LENGTH) {
    return `Username must be no more than ${USERNAME_MAX_LENGTH} characters.`;
  }

  if (!USERNAME_PATTERN.test(value)) {
    return 'Use only lowercase letters, numbers, and _ (no spaces or accents).';
  }

  return null;
}

