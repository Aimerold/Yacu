-- =============================================================================
-- SEC-3.2 : sécurisation des privilèges des RPC de gestion des groupes
-- =============================================================================
-- Problème : plusieurs fonctions RPC de gestion des groupes avaient reçu des
-- privilèges EXECUTE sur le rôle PostgreSQL 'anon' (soit par GRANT explicite,
-- soit par héritage des DEFAULT PRIVILEGES définies dans le schéma public).
-- Bien qu'aucun flux utilisateur normal ne s'authentifie en tant qu'anon, ces
-- privilèges élargissent la surface d'attaque en cas de fuite de clé anon,
-- de contournement d'authentification ou d'appel erroné depuis une fonction
-- Edge/externe.
--
-- Cette migration révoque EXECUTE à 'anon' et à 'public' sur les fonctions
-- suivantes, tout en conservant les droits pour 'authenticated' et
-- 'service_role'.
--
-- Fonctions concernées :
--   - promote_to_admin(uuid, uuid)
--   - demote_from_admin(uuid, uuid)
--   - add_group_members(uuid, uuid[])
--   - remove_group_member(uuid, uuid)
--   - update_group(uuid, text, text)
--   - is_conversation_admin(uuid)
--   - is_group_avatar_admin(text)
--   - get_group_members(uuid)
--   - leave_group(uuid)
-- =============================================================================

-- Révocation explicite du rôle 'anon' sur les fonctions sensibles.
revoke all on function public.promote_to_admin(uuid, uuid) from anon;
revoke all on function public.demote_from_admin(uuid, uuid) from anon;
revoke all on function public.add_group_members(uuid, uuid[]) from anon;
revoke all on function public.remove_group_member(uuid, uuid) from anon;
revoke all on function public.update_group(uuid, text, text) from anon;
revoke all on function public.is_conversation_admin(uuid) from anon;
revoke all on function public.is_group_avatar_admin(text) from anon;
revoke all on function public.get_group_members(uuid) from anon;
revoke all on function public.leave_group(uuid) from anon;

-- Révocation du pseudo-rôle PUBLIC afin d'empêcher l'héritage indirect d'un
-- privilège EXECUTE via ALTER DEFAULT PRIVILEGES.
revoke all on function public.promote_to_admin(uuid, uuid) from public;
revoke all on function public.demote_from_admin(uuid, uuid) from public;
revoke all on function public.add_group_members(uuid, uuid[]) from public;
revoke all on function public.remove_group_member(uuid, uuid) from public;
revoke all on function public.update_group(uuid, text, text) from public;
revoke all on function public.is_conversation_admin(uuid) from public;
revoke all on function public.is_group_avatar_admin(text) from public;
revoke all on function public.get_group_members(uuid) from public;
revoke all on function public.leave_group(uuid) from public;

-- Révocation du rôle 'anon' sur les helpers indirects utilisés par les
-- politiques storage, car leur exécution par anon n'est pas nécessaire.
revoke all on function public.is_group_avatar_admin(text) from anon;

-- Conservation des permissions pour 'authenticated' et 'service_role'.
-- Les fonctions métier restent accessibles au client authentifié.
grant execute on function public.promote_to_admin(uuid, uuid) to authenticated;
grant execute on function public.demote_from_admin(uuid, uuid) to authenticated;
grant execute on function public.add_group_members(uuid, uuid[]) to authenticated;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;
grant execute on function public.update_group(uuid, text, text) to authenticated;
grant execute on function public.is_conversation_admin(uuid) to authenticated;
grant execute on function public.is_group_avatar_admin(text) to authenticated;
grant execute on function public.get_group_members(uuid) to authenticated;
grant execute on function public.leave_group(uuid) to authenticated;

grant execute on function public.promote_to_admin(uuid, uuid) to service_role;
grant execute on function public.demote_from_admin(uuid, uuid) to service_role;
grant execute on function public.add_group_members(uuid, uuid[]) to service_role;
grant execute on function public.remove_group_member(uuid, uuid) to service_role;
grant execute on function public.update_group(uuid, text, text) to service_role;
grant execute on function public.is_conversation_admin(uuid) to service_role;
grant execute on function public.is_group_avatar_admin(text) to service_role;
grant execute on function public.get_group_members(uuid) to service_role;
grant execute on function public.leave_group(uuid) to service_role;

-- Suppression de l'héritage par défaut des privilèges de fonctions pour anon
-- sur le schéma public. Cela empêche que toute future fonction créée par
-- postgres soit automatiquement accessible à anon.
alter default privileges in schema public revoke all on functions from anon;
alter default privileges in schema public revoke execute on functions from anon;
