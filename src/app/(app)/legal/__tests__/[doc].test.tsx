import { render } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockUseLocalSearchParams = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockUseLocalSearchParams(),
  useRouter: () => ({
    back: mockBack,
    push: jest.fn(),
  }),
}));

import LegalDocumentScreen from '@/app/(app)/legal/[doc]';

beforeEach(() => {
  jest.clearAllMocks();
});

it('renders the terms document', async () => {
  mockUseLocalSearchParams.mockReturnValue({ doc: 'terms' });

  const { getByText, getAllByText } = await render(<LegalDocumentScreen />);

  expect(getAllByText('Terms of Use').length).toBeGreaterThanOrEqual(1);
  expect(getByText('1. Who we are')).toBeTruthy();
});

it('renders the privacy document', async () => {
  mockUseLocalSearchParams.mockReturnValue({ doc: 'privacy' });

  const { getByText, getAllByText } = await render(<LegalDocumentScreen />);

  expect(getAllByText('Privacy Policy').length).toBeGreaterThanOrEqual(1);
  expect(getByText('1. Who is responsible')).toBeTruthy();
});

it('shows a message for unknown documents', async () => {
  mockUseLocalSearchParams.mockReturnValue({ doc: 'unknown' });

  const { getByText, queryByText } = await render(<LegalDocumentScreen />);

  expect(getByText('Document not found.')).toBeTruthy();
  expect(queryByText('Terms of Use')).toBeNull();
  expect(queryByText('Privacy Policy')).toBeNull();
});
