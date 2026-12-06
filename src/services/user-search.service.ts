import { supabase } from '@/lib/supabase';
import type { Profile } from '@/services/profile.service';

export const SEARCH_MIN_LENGTH = 2;

export type DiscoverUser = {
  id: string;
  username: string;
  avatar_url: string | null;
  isOnline: boolean;
};

/**
 * Recherche d'utilisateurs par préfixe (nom d'utilisateur ou nom d'affichage).
 * Le serveur neutralise les jokers, exclut les utilisateurs bloqués dans les deux sens
 * et limite à 20 résultats. Seuls les champs publics du profil sont renvoyés.
 */
export async function searchUsers(term: string): Promise<Profile[]> {
  const clean = term.trim();

  if (clean.length < SEARCH_MIN_LENGTH) return [];

  const { data, error } = await supabase.rpc('search_users', { p_term: clean });

  if (error) throw new Error(error.message);

  return (data ?? []) as Profile[];
}

/**
 * Récupère la liste des utilisateurs à découvrir (non-amis, sans demande en attente).
 * Appelle une RPC SQL qui filtre les relations existantes.
 */
export async function getDiscoverUsers(limit = 100): Promise<DiscoverUser[]> {
  const { data, error } = await supabase.rpc('get_discover_users', {
    p_limit: limit,
  });

  if (error) throw new Error(error.message);

  const ONLINE_THRESHOLD_MS = 2 * 60 * 1000;
  const now = Date.now();

  return ((data ?? []) as { id: string; username: string; avatar_url: string | null; last_seen_at: string | null }[]).map((user) => ({
    id: user.id,
    username: user.username,
    avatar_url: user.avatar_url,
    isOnline: user.last_seen_at
      ? now - Date.parse(user.last_seen_at) < ONLINE_THRESHOLD_MS
      : false,
  }));
}



