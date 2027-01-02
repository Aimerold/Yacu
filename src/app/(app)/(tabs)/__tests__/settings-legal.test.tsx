import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockSignOut = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: jest.fn(),
    replace: jest.fn(),
  }),
}));

jest.mock('@/hooks/useMyProfile', () => ({
  useMyProfile: jest.fn(() => ({
    id: 'user-me',
    username: 'me',
    display_name: 'Me',
    avatar_url: null,
  })),
  invalidateMyProfile: jest.fn(),
}));

jest.mock('@/hooks/useUserSettings', () => ({
  useUserSettings: jest.fn(() => ({
    settings: {
      show_last_seen: true,
      show_online_status: true,
      typing_indicator_enabled: true,
      read_receipts_enabled: true,
      push_notifications_enabled: true,
    },
    loading: false,
    error: '',
    update: jest.fn(),
    reload: jest.fn(),
  })),
}));

jest.mock('@/services/auth.service', () => ({
  ...jest.requireActual('@/services/auth.service'),
  signOut: (...args: unknown[]) => mockSignOut(...args),
  getCurrentEmail: jest.fn().mockResolvedValue('me@example.com'),
}));

jest.mock('@/services/profile-meta.service', () => ({
  getMemberSince: jest.fn().mockResolvedValue('2026-01-01'),
}));

import SettingsScreen from '@/app/(app)/(tabs)/settings';

beforeEach(() => {
  jest.clearAllMocks();
});

it('shows Terms of Use and Privacy Policy rows', async () => {
  const { getByText } = await render(<SettingsScreen />);

  await waitFor(() => {
    expect(getByText('Legal')).toBeTruthy();
  });

  expect(getByText('Terms of Use')).toBeTruthy();
  expect(getByText('Privacy Policy')).toBeTruthy();
});

it('opens the terms screen when Terms of Use is pressed', async () => {
  const { getByText } = await render(<SettingsScreen />);

  await waitFor(() => {
    expect(getByText('Legal')).toBeTruthy();
  });

  await fireEvent.press(getByText('Terms of Use'));

  expect(mockPush).toHaveBeenCalledWith('/(app)/legal/terms');
});

it('opens the privacy screen when Privacy Policy is pressed', async () => {
  const { getByText } = await render(<SettingsScreen />);

  await waitFor(() => {
    expect(getByText('Legal')).toBeTruthy();
  });

  await fireEvent.press(getByText('Privacy Policy'));

  expect(mockPush).toHaveBeenCalledWith('/(app)/legal/privacy');
});
