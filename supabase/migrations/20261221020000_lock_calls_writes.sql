-- Ancienne version, remplacée par mark_call_missed(uuid, text)
drop function public.mark_call_missed(uuid);

-- Les écritures passent désormais uniquement par les fonctions serveur
drop policy "Users can create calls in their conversations" on public.calls;
drop policy "Participants can update their calls" on public.calls;
drop policy "Only caller can delete ringing call" on public.calls;

