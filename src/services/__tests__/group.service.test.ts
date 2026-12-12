import { getAvailableUsersToAdd } from '@/services/group.service';

const mockRpc = jest.fn();

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

describe('getAvailableUsersToAdd', () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it('appelle search_available_users avec les bons paramètres', async () => {
    const users = [
      {
        id: 'aaaaaaaa-1111-1111-1111-111111111111',
        username: 'alice',
        display_name: 'Alice',
        avatar_url: null,
      },
    ];

    mockRpc.mockResolvedValue({ data: users, error: null });

    const result = await getAvailableUsersToAdd(
      'bbbbbbbb-2222-2222-2222-222222222222',
      'ali'
    );

    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('search_available_users', {
      p_conversation_id: 'bbbbbbbb-2222-2222-2222-222222222222',
      p_search: 'ali',
    });
    expect(result).toEqual(users);
  });

  it('accepte un terme vide', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });

    await getAvailableUsersToAdd(
      'bbbbbbbb-2222-2222-2222-222222222222',
      ''
    );

    expect(mockRpc).toHaveBeenCalledWith('search_available_users', {
      p_conversation_id: 'bbbbbbbb-2222-2222-2222-222222222222',
      p_search: '',
    });
  });

  it('propage une erreur Supabase', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'not_a_member' },
    });

    await expect(
      getAvailableUsersToAdd(
        'bbbbbbbb-2222-2222-2222-222222222222',
        'x'
      )
    ).rejects.toThrow('not_a_member');
  });
});
