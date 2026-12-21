drop trigger if exists check_private_call_allowed_trigger on public.calls;

create trigger check_private_call_allowed_trigger
before insert on public.calls
for each row execute function public.check_private_call_allowed();