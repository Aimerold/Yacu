-- Les fonctions create_group et create_direct_conversation
-- ajoutent déjà les membres : cette règle est inutile et dangereuse.
drop policy "Creators can add themselves to new conversations"
  on public.conversation_members;

-- Les droits d'admin n'existent que dans les groupes.
create or replace function public.is_conversation_admin(p_conversation_id uuid)
returns boolean
language sql
security definer
set search_path to ''
as $$
  select exists (
    select 1
    from public.conversation_members cm
    join public.conversations c on c.id = cm.conversation_id
    where cm.conversation_id = p_conversation_id
      and cm.user_id = auth.uid()
      and cm.role = 'admin'
      and c.type = 'group'
  );
$$;

