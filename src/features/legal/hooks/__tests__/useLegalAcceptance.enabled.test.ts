import { act, renderHook, waitFor } from '@testing-library/react-native';

const mockGetMyLegalAcceptance = jest.fn();
const mockAcceptLegal = jest.fn();

jest.mock('@/services/legal.service', () => ({
  getMyLegalAcceptance: (...args: unknown[]) => mockGetMyLegalAcceptance(...args),
  acceptLegal: (...args: unknown[]) => mockAcceptLegal(...args),
  getLegalErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : 'An error occurred. Try again.',
}));

jest.mock('@/features/legal/config', () => ({
  LEGAL_GATE_ENABLED: true,
}));

import { useLegalAcceptance } from '@/features/legal/hooks/useLegalAcceptance';
import { LEGAL_VERSION } from '@/features/legal/legalContent';

beforeEach(() => {
  jest.clearAllMocks();
  mockGetMyLegalAcceptance.mockResolvedValue([]);
  mockAcceptLegal.mockResolvedValue(undefined);
});

it('starts as checking', async () => {
  mockGetMyLegalAcceptance.mockReturnValue(new Promise(() => {}));

  const { result } = await renderHook(() => useLegalAcceptance());

  expect(result.current.status).toBe('checking');
});

it('returns accepted when both documents are accepted', async () => {
  mockGetMyLegalAcceptance.mockResolvedValue([
    { document: 'terms', version: LEGAL_VERSION, acceptedAt: '2026-01-01' },
    { document: 'privacy', version: LEGAL_VERSION, acceptedAt: '2026-01-01' },
  ]);

  const { result } = await renderHook(() => useLegalAcceptance());

  await waitFor(() => {
    expect(result.current.status).toBe('accepted');
  });

  expect(mockGetMyLegalAcceptance).toHaveBeenCalledTimes(1);
});

it('returns required when one document is missing', async () => {
  mockGetMyLegalAcceptance.mockResolvedValue([
    { document: 'terms', version: LEGAL_VERSION, acceptedAt: '2026-01-01' },
  ]);

  const { result } = await renderHook(() => useLegalAcceptance());

  await waitFor(() => {
    expect(result.current.status).toBe('required');
  });
});

it('returns error when the check fails', async () => {
  mockGetMyLegalAcceptance.mockRejectedValue(new Error('network down'));

  const { result } = await renderHook(() => useLegalAcceptance());

  await waitFor(() => {
    expect(result.current.status).toBe('error');
  });

  expect(result.current.message).toBe('network down');
});

it('accept updates status to accepted', async () => {
  mockGetMyLegalAcceptance.mockResolvedValue([]);

  const { result } = await renderHook(() => useLegalAcceptance());

  await waitFor(() => {
    expect(result.current.status).toBe('required');
  });

  await act(async () => {
    await result.current.accept();
  });

  expect(mockAcceptLegal).toHaveBeenCalledWith(LEGAL_VERSION);
  expect(result.current.status).toBe('accepted');
});

it('keeps required with a message when accept fails', async () => {
  mockGetMyLegalAcceptance.mockResolvedValue([]);
  mockAcceptLegal.mockRejectedValue(new Error('server error'));

  const { result } = await renderHook(() => useLegalAcceptance());

  await waitFor(() => {
    expect(result.current.status).toBe('required');
  });

  await act(async () => {
    await result.current.accept();
  });

  expect(result.current.status).toBe('required');
  expect(result.current.message).toBe('server error');
});

it('ignores double taps on accept', async () => {
  mockGetMyLegalAcceptance.mockResolvedValue([]);

  let resolveAccept: (() => void) | null = null;
  mockAcceptLegal.mockImplementation(
    () => new Promise<void>((resolve) => {
      resolveAccept = resolve;
    })
  );

  const { result } = await renderHook(() => useLegalAcceptance());

  await waitFor(() => {
    expect(result.current.status).toBe('required');
  });

  await act(async () => {
    const first = result.current.accept();
    const second = result.current.accept();
    resolveAccept?.();
    await first;
    await second;
  });

  expect(mockAcceptLegal).toHaveBeenCalledTimes(1);
  expect(result.current.status).toBe('accepted');
});

it('retry refreshes the status', async () => {
  mockGetMyLegalAcceptance
    .mockRejectedValueOnce(new Error('network down'))
    .mockResolvedValueOnce([
      { document: 'terms', version: LEGAL_VERSION, acceptedAt: '2026-01-01' },
      { document: 'privacy', version: LEGAL_VERSION, acceptedAt: '2026-01-01' },
    ]);

  const { result } = await renderHook(() => useLegalAcceptance());

  await waitFor(() => {
    expect(result.current.status).toBe('error');
  });

  await act(async () => {
    await result.current.retry();
  });

  await waitFor(() => {
    expect(result.current.status).toBe('accepted');
  });

  expect(mockGetMyLegalAcceptance).toHaveBeenCalledTimes(2);
});
