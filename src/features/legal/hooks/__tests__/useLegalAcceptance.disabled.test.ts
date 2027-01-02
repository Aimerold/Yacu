import { renderHook } from '@testing-library/react-native';

const mockGetMyLegalAcceptance = jest.fn();
const mockAcceptLegal = jest.fn();

jest.mock('@/services/legal.service', () => ({
  getMyLegalAcceptance: (...args: unknown[]) => mockGetMyLegalAcceptance(...args),
  acceptLegal: (...args: unknown[]) => mockAcceptLegal(...args),
  getLegalErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : 'An error occurred. Try again.',
}));

jest.mock('@/features/legal/config', () => ({
  LEGAL_GATE_ENABLED: false,
}));

import { useLegalAcceptance } from '@/features/legal/hooks/useLegalAcceptance';

beforeEach(() => {
  jest.clearAllMocks();
  mockGetMyLegalAcceptance.mockResolvedValue([]);
  mockAcceptLegal.mockResolvedValue(undefined);
});

it('returns accepted immediately without calling the server', async () => {
  const { result } = await renderHook(() => useLegalAcceptance());

  expect(result.current.status).toBe('accepted');
  expect(mockGetMyLegalAcceptance).not.toHaveBeenCalled();
});

it('accept is a no-op when the gate is disabled', async () => {
  const { result } = await renderHook(() => useLegalAcceptance());

  await result.current.accept();

  expect(mockAcceptLegal).not.toHaveBeenCalled();
});
