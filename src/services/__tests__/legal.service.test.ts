import {
  acceptLegal,
  getMyLegalAcceptance,
  LegalError,
} from '@/services/legal.service';

const mockRpc = jest.fn();

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

describe('legal.service', () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  describe('acceptLegal', () => {
    it('calls accept_legal with the provided version', async () => {
      mockRpc.mockResolvedValue({ data: null, error: null });

      await acceptLegal('2026-12-27');

      expect(mockRpc).toHaveBeenCalledTimes(1);
      expect(mockRpc).toHaveBeenCalledWith('accept_legal', {
        p_version: '2026-12-27',
      });
    });

    it('throws not_authenticated on auth error', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'not_authenticated' },
      });

      await expect(acceptLegal('2026-12-27')).rejects.toThrow(LegalError);
      await expect(acceptLegal('2026-12-27')).rejects.toThrow(
        'Your session has expired. Sign in again.'
      );
    });

    it('throws invalid_version on invalid version', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'invalid_version' },
      });

      await expect(acceptLegal('bad-version')).rejects.toThrow(LegalError);
      await expect(acceptLegal('bad-version')).rejects.toThrow(
        'The legal document version is not valid. Please restart the app.'
      );
    });

    it('throws unknown on unexpected errors', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'database exploded' },
      });

      await expect(acceptLegal('2026-12-27')).rejects.toThrow(LegalError);
      await expect(acceptLegal('2026-12-27')).rejects.toThrow(
        'An error occurred. Try again.'
      );
    });
  });

  describe('getMyLegalAcceptance', () => {
    it('returns mapped acceptance rows', async () => {
      mockRpc.mockResolvedValue({
        data: [
          { document: 'terms', version: '2026-12-27', accepted_at: '2026-01-01' },
          { document: 'privacy', version: '2026-12-27', accepted_at: '2026-01-02' },
        ],
        error: null,
      });

      const result = await getMyLegalAcceptance();

      expect(mockRpc).toHaveBeenCalledTimes(1);
      expect(mockRpc).toHaveBeenCalledWith('get_my_legal_acceptance');
      expect(result).toEqual([
        { document: 'terms', version: '2026-12-27', acceptedAt: '2026-01-01' },
        { document: 'privacy', version: '2026-12-27', acceptedAt: '2026-01-02' },
      ]);
    });

    it('returns an empty array when the rpc returns null', async () => {
      mockRpc.mockResolvedValue({ data: null, error: null });

      const result = await getMyLegalAcceptance();

      expect(result).toEqual([]);
    });

    it('throws not_authenticated on auth error', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'not_authenticated' },
      });

      await expect(getMyLegalAcceptance()).rejects.toThrow(LegalError);
    });

    it('throws unknown on unexpected errors', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'network request failed' },
      });

      await expect(getMyLegalAcceptance()).rejects.toThrow(LegalError);
      await expect(getMyLegalAcceptance()).rejects.toThrow(
        'An error occurred. Try again.'
      );
    });
  });
});
