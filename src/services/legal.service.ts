import { supabase } from '@/lib/supabase';

export type LegalAcceptance = {
  document: 'terms' | 'privacy';
  version: string;
  acceptedAt: string;
};

export class LegalError extends Error {
  public readonly code: 'not_authenticated' | 'invalid_version' | 'unknown';

  constructor(
    code: 'not_authenticated' | 'invalid_version' | 'unknown',
    message: string
  ) {
    super(message);
    this.name = 'LegalError';
    this.code = code;
    Object.setPrototypeOf(this, LegalError.prototype);
  }
}

function mapLegalError(error: { message?: string }): LegalError {
  const message = error.message ?? '';
  const normalized = message.toLowerCase();

  if (
    normalized.includes('not_authenticated') ||
    normalized.includes('auth') ||
    normalized.includes('session')
  ) {
    return new LegalError(
      'not_authenticated',
      'Your session has expired. Sign in again.'
    );
  }

  if (normalized.includes('invalid_version')) {
    return new LegalError(
      'invalid_version',
      'The legal document version is not valid. Please restart the app.'
    );
  }

  return new LegalError('unknown', 'An error occurred. Try again.');
}

function getLegalErrorMessage(error: unknown): string {
  if (error instanceof LegalError) {
    return error.message;
  }

  if (error instanceof Error) {
    return mapLegalError(error).message;
  }

  return 'An error occurred. Try again.';
}

export { getLegalErrorMessage };

export async function acceptLegal(version: string): Promise<void> {
  const { error } = await supabase.rpc('accept_legal', {
    p_version: version,
  });

  if (error) {
    throw mapLegalError(error);
  }
}

export async function getMyLegalAcceptance(): Promise<LegalAcceptance[]> {
  const { data, error } = await supabase.rpc('get_my_legal_acceptance');

  if (error) {
    throw mapLegalError(error);
  }

  const rows = Array.isArray(data) ? data : [];

  return rows.map((row) => ({
    document: row.document,
    version: row.version,
    acceptedAt: row.accepted_at,
  }));
}
