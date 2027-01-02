
import { supabase } from '@/lib/supabase';

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string;
  created_at: string;
  updated_at: string;
}

/** Erreur métier du profil, porte un code stable pour les consommateurs. */
export class ProfileError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'ProfileError';
  }
}

/**
 * Récupérer le profil de l'utilisateur connecté.
 */
export async function getMyProfile(): Promise<Profile> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) throw authError;
  if (!user) throw new Error('Not signed in.');

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error) throw error;

  return data as Profile;
}

/**
 * Récupérer un profil à partir de son identifiant.
 */
export async function getProfileById(
  userId: string
): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();

  if (error) throw error;

  return data as Profile;
}

/**
 * Modifier le profil de l'utilisateur connecté.
 */
export async function updateMyProfile(
  updates: Partial<
    Pick<Profile, 'username' | 'display_name' | 'bio' | 'avatar_url'>
  >
): Promise<Profile> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) throw authError;
  if (!user) throw new Error('Not signed in.');

  const { data, error } = await supabase
    .from('profiles')
    .update({
      ...updates,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id)
    .select('*')
    .single();

  if (error) {
    const code =
      error.code === '23505' ||
      /duplicate|unique/i.test(error.message ?? '')
        ? 'username_taken'
        : error.code ?? 'unknown_error';

    throw new ProfileError(
      code,
      code === 'username_taken'
        ? 'This username is already taken.'
        : error.message
    );
  }

  return data as Profile;
}
