-- Pointage Benbow — annuler une demande de signature (bouton « Annuler la demande », code Didier requis).
-- À coller dans Supabase > SQL Editor > Run, après migration-signatures.sql.

create or replace function cancel_signature_requests(p_boss_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_err text := _verify_pin('boss', p_boss_pin);
  v_month text;
begin
  if v_err is not null then return jsonb_build_object('ok', false, 'error', v_err); end if;
  select month into v_month from signature_requests order by created_at desc limit 1;
  delete from signature_requests where true;
  insert into history (actor_name, action, details) values ('Didier', 'annulation', jsonb_build_object('month', v_month));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function cancel_signature_requests(text) from public;
grant execute on function cancel_signature_requests(text) to anon;
