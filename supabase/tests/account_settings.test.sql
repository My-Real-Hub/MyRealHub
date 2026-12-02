-- Disposable database only. No fixtures or profile changes survive this test.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values
  ('96000000-0000-4000-8000-000000000001','settings-a@example.invalid',now(),'{"full_name":"Original A","role":"user"}'),
  ('96000000-0000-4000-8000-000000000002','settings-b@example.invalid',now(),'{"full_name":"Original B","role":"provider"}'),
  ('96000000-0000-4000-8000-000000000003','settings-admin@example.invalid',now(),'{}'),
  ('96000000-0000-4000-8000-000000000004','settings-missing@example.invalid',now(),'{}'),
  ('96000000-0000-4000-8000-000000000005','settings-unconfirmed@example.invalid',null,'{}'),
  ('96000000-0000-4000-8000-000000000006','settings-banned@example.invalid',now(),'{}');
update public.profiles set role = 'admin' where id = '96000000-0000-4000-8000-000000000003';
delete from public.profiles where id = '96000000-0000-4000-8000-000000000004';
update auth.users set banned_until = now() + interval '1 day' where id = '96000000-0000-4000-8000-000000000006';

create function pg_temp.settings_fields(name text, bio text default 'Personal biography')
returns jsonb language sql as $$
  select jsonb_build_object('full_name',name,'phone',null,'bio',bio,'avatar_path',null,'avatar_url',null)
$$;
do $grant$ begin
  execute format('grant usage on schema %I to authenticated',pg_my_temp_schema()::regnamespace);
end; $grant$;
grant execute on function pg_temp.settings_fields(text,text) to authenticated;

select ok(not has_function_privilege('anon','public.save_account_profile(bigint,jsonb)','EXECUTE'), 'anonymous callers have no save grant');
select ok(not has_function_privilege('service_role','public.save_account_profile(bigint,jsonb)','EXECUTE'), 'self-service function is not a service-role API');
select ok(not has_column_privilege('authenticated','public.profiles','settings_revision','UPDATE'), 'clients cannot forge their revision');
select ok(not has_function_privilege('authenticated','public.touch_account_settings_revision()','EXECUTE'), 'internal revision trigger is not callable');

set local role anon;
select throws_ok($sql$select public.save_account_profile(1,'{}')$sql$,'42501',null,'anonymous save is denied');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','',true);
select throws_ok($sql$select public.save_account_profile(1,'{}')$sql$,'28000','not_authenticated','missing identity is denied');
select set_config('request.jwt.claim.sub','96000000-0000-4000-8000-000000000004',true);
select throws_ok($sql$select public.save_account_profile(1,'{}')$sql$,'42501','account_settings_not_allowed','missing profile is denied');
select set_config('request.jwt.claim.sub','96000000-0000-4000-8000-000000000005',true);
select throws_ok($sql$select public.save_account_profile(1,'{}')$sql$,'42501','verified_account_required','unconfirmed account is denied');
select set_config('request.jwt.claim.sub','96000000-0000-4000-8000-000000000006',true);
select throws_ok($sql$select public.save_account_profile(1,'{}')$sql$,'42501','verified_account_required','banned account is denied');
select set_config('request.jwt.claim.sub','96000000-0000-4000-8000-000000000003',true);
select throws_ok($sql$select public.save_account_profile(1,'{}')$sql$,'42501','account_settings_not_allowed','administrator cannot use customer-only account settings');

select set_config('request.jwt.claim.sub','96000000-0000-4000-8000-000000000001',true);
select is(public.save_account_profile(1,pg_temp.settings_fields('Saved by A'))->>'settings_revision','2','customer receives the new revision as text');
select is((select full_name from public.profiles where id=auth.uid()),'Saved by A','customer personal name is saved');
select is((select bio from public.profiles where id=auth.uid()),'Personal biography','related personal fields are saved together');
select is(public.save_account_profile(2,pg_temp.settings_fields('Saved by A'))->>'settings_revision','2','unchanged save retains its revision');
select throws_ok($sql$select public.save_account_profile(1,pg_temp.settings_fields('Stale tab B'))$sql$,'PT409','account_settings_changed','outdated form is rejected');
select is((select full_name from public.profiles where id=auth.uid()),'Saved by A','stale tab cannot overwrite the saved name');
select throws_ok($sql$select public.save_account_profile(null,pg_temp.settings_fields('Missing version'))$sql$,'PT409','account_settings_changed','missing version fails safely');
select throws_ok($sql$select public.save_account_profile(2,pg_temp.settings_fields('Invalid',repeat('x',601)))$sql$,'22023','invalid_profile_fields','invalid bio rejects the whole save');
select throws_ok($sql$select public.save_account_profile(2,pg_temp.settings_fields('Invalid') || '{"role":"admin"}')$sql$,'22023','invalid_profile_fields','caller cannot add an administrator role');
select throws_ok($sql$select public.save_account_profile(2,pg_temp.settings_fields('Invalid') || '{"email":"other@example.invalid"}')$sql$,'22023','invalid_profile_fields','caller cannot write an unverified account email');
select throws_ok($sql$select public.save_account_profile(2,pg_temp.settings_fields('Invalid') || '{"avatar_path":"96000000-0000-4000-8000-000000000002/photo.png"}')$sql$,'22023','invalid_profile_image','another account image path is denied');
select throws_ok($sql$select public.save_account_profile(2,pg_temp.settings_fields('Invalid') || '{"full_name":12}')$sql$,'22023','invalid_profile_fields','wrong field types are denied');
select is((select settings_revision from public.profiles where id=auth.uid()),2::bigint,'rejected writes leave the version unchanged');
select is((select role::text from public.profiles where id=auth.uid()),'user','personal save cannot change role');
reset role;
select is((select raw_user_meta_data->>'full_name' from auth.users where id='96000000-0000-4000-8000-000000000001'),'Saved by A','Auth display name follows successful save only');
select is((select full_name from public.profiles where id='96000000-0000-4000-8000-000000000002'),'Original B','other account remains unchanged');

-- A failure after the profile update must undo the profile, metadata and version.
create function pg_temp.fail_metadata_save() returns trigger language plpgsql as $$
begin
  if new.raw_user_meta_data->>'full_name' = 'Fail atomically' then
    raise exception 'simulated_auth_failure';
  end if;
  return new;
end;
$$;
create trigger audit_settings_failure before update on auth.users for each row execute function pg_temp.fail_metadata_save();
set local role authenticated;
select set_config('request.jwt.claim.sub','96000000-0000-4000-8000-000000000001',true);
select throws_ok($sql$select public.save_account_profile(2,pg_temp.settings_fields('Fail atomically','Should roll back'))$sql$,'P0001','simulated_auth_failure','downstream failure rolls back the operation');
select is((select full_name from public.profiles where id=auth.uid()),'Saved by A','failed transaction preserves the profile name');
select is((select bio from public.profiles where id=auth.uid()),'Personal biography','failed transaction preserves related fields');
select is((select settings_revision from public.profiles where id=auth.uid()),2::bigint,'failed transaction preserves version');
reset role;
select is((select raw_user_meta_data->>'full_name' from auth.users where id='96000000-0000-4000-8000-000000000001'),'Saved by A','failed transaction preserves Auth metadata');

-- Trusted external writes invalidate existing forms as well.
update public.profiles set phone='555-0199' where id='96000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','96000000-0000-4000-8000-000000000001',true);
select throws_ok($sql$select public.save_account_profile(2,pg_temp.settings_fields('Outdated after trusted write'))$sql$,'PT409','account_settings_changed','trusted changes invalidate stale forms');
select is(public.save_account_profile(3,pg_temp.settings_fields('Saved again'))->>'settings_revision','4','reloaded form can save successfully');
select set_config('request.jwt.claim.sub','96000000-0000-4000-8000-000000000002',true);
select is(public.save_account_profile(1,pg_temp.settings_fields('Provider personal name'))->>'settings_revision','2','provider may save its own personal account');

reset role;
select * from finish();
rollback;
