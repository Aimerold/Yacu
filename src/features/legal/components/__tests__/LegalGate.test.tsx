import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockSignOut = jest.fn();
const mockAcceptLegal = jest.fn();
const mockGetMyLegalAcceptance = jest.fn();
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: jest.fn(),
    replace: jest.fn(),
    navigate: jest.fn(),
  }),
}));

jest.mock('@/services/auth.service', () => ({
  signOut: (...args: unknown[]) => mockSignOut(...args),
}));

jest.mock('@/services/legal.service', () => ({
  getMyLegalAcceptance: (...args: unknown[]) => mockGetMyLegalAcceptance(...args),
  acceptLegal: (...args: unknown[]) => mockAcceptLegal(...args),
  getLegalErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : 'An error occurred. Try again.',
}));

jest.mock('@/features/legal/config', () => ({
  LEGAL_GATE_ENABLED: true,
}));

import { LegalGate } from '@/features/legal/components/LegalGate';
import { LEGAL_VERSION } from '@/features/legal/legalContent';

beforeEach(() => {
  jest.clearAllMocks();
  mockGetMyLegalAcceptance.mockResolvedValue([]);
  mockAcceptLegal.mockResolvedValue(undefined);
  mockSignOut.mockResolvedValue(undefined);
});

it('renders nothing while checking', async () => {
  mockGetMyLegalAcceptance.mockReturnValue(new Promise(() => {}));

  const { queryByText } = await render(<LegalGate />);

  expect(queryByText('Terms and Privacy')).toBeNull();
  expect(queryByText('Could not verify your agreement.')).toBeNull();
});

it('shows the required screen when acceptance is required', async () => {
  const { getByText, getByLabelText } = await render(<LegalGate />);

  await waitFor(() => {
    expect(getByText('Terms and Privacy')).toBeTruthy();
  });

  expect(getByText('Read Terms of Use')).toBeTruthy();
  expect(getByText('Read Privacy Policy')).toBeTruthy();
  expect(
    getByLabelText(
      'I have read and accept the Terms of Use and the Privacy Policy.'
    )
  ).toBeTruthy();
  expect(getByText('Accept and continue')).toBeTruthy();
  expect(getByText('Decline and sign out')).toBeTruthy();
});

it('shows the error screen when the check fails', async () => {
  mockGetMyLegalAcceptance.mockRejectedValue(new Error('network down'));

  const { getByText } = await render(<LegalGate />);

  await waitFor(() => {
    expect(getByText('Could not verify your agreement.')).toBeTruthy();
  });

  expect(getByText('network down')).toBeTruthy();
  expect(getByText('Retry')).toBeTruthy();
  expect(getByText('Sign out')).toBeTruthy();
});

it('keeps the accept button disabled until the checkbox is checked', async () => {
  const { getByText, getByLabelText } = await render(<LegalGate />);

  await waitFor(() => {
    expect(getByText('Terms and Privacy')).toBeTruthy();
  });

  const acceptButton = getByLabelText('Accept and continue');
  expect(acceptButton.props.accessibilityState.disabled).toBe(true);

  await fireEvent.press(
    getByLabelText(
      'I have read and accept the Terms of Use and the Privacy Policy.'
    )
  );

  await waitFor(() => {
    expect(acceptButton.props.accessibilityState.disabled).toBe(false);
  });
});

it('calls accept and hides the gate when accepted', async () => {
  const { getByText, getByLabelText, queryByText } = await render(<LegalGate />);

  await waitFor(() => {
    expect(getByText('Terms and Privacy')).toBeTruthy();
  });

  await fireEvent.press(
    getByLabelText(
      'I have read and accept the Terms of Use and the Privacy Policy.'
    )
  );
  await fireEvent.press(getByText('Accept and continue'));

  await waitFor(() => {
    expect(mockAcceptLegal).toHaveBeenCalledWith(LEGAL_VERSION);
  });

  expect(queryByText('Terms and Privacy')).toBeNull();
});

it('signs out when decline is pressed', async () => {
  const { getByText } = await render(<LegalGate />);

  await waitFor(() => {
    expect(getByText('Terms and Privacy')).toBeTruthy();
  });

  await fireEvent.press(getByText('Decline and sign out'));

  await waitFor(() => {
    expect(mockSignOut).toHaveBeenCalled();
  });
});

it('signs out from the error screen', async () => {
  mockGetMyLegalAcceptance.mockRejectedValue(new Error('network down'));

  const { getByText } = await render(<LegalGate />);

  await waitFor(() => {
    expect(getByText('Could not verify your agreement.')).toBeTruthy();
  });

  await fireEvent.press(getByText('Sign out'));

  await waitFor(() => {
    expect(mockSignOut).toHaveBeenCalled();
  });
});
