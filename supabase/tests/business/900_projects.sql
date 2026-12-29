begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-0000-0000-0000000000c1', 'authenticated', 'authenticated', 'pj-owner@example.test'),
  ('a0000000-0000-0000-0000-0000000000c2', 'authenticated', 'authenticated', 'pj-wh@example.test'),
  ('b0000000-0000-0000-0000-0000000000c4', 'authenticated', 'authenticated', 'pj-other@example.test');

set local role service_role;
select public.create_organization('PJ A', 'pj-a', 'dealer', 'a0000000-0000-0000-0000-0000000000c1', true, '{"quoteValidityDays": 7, "whatsappNumber": "+971500000051"}'::jsonb) as org_a \gset
select public.create_organization('PJ B', 'pj-b', 'dealer', 'b0000000-0000-0000-0000-0000000000c4', true, '{}'::jsonb) as org_b \gset
select public.add_organization_member(:'org_a', 'a0000000-0000-0000-0000-0000000000c2', 'warehouse');
reset role;

insert into public.product_specifications (organization_id, product_code, nominal_width_mm, nominal_height_mm, supplied_by) values (:'org_a', 'PJ-1', 600, 1200, 'seller') returning id as prod_a \gset
insert into public.product_specifications (organization_id, product_code, nominal_width_mm, nominal_height_mm, supplied_by) values (:'org_b', 'PJ-B', 600, 1200, 'seller') returning id as prod_b \gset

select tl_test.as_user('a0000000-0000-0000-0000-0000000000c1');
select public.save_project(:'org_a', null, 'Villa 12', 'Ras Al Khaimah', 'REF-1', '{"strategy": "minimum"}'::jsonb,
  format('[{"name": "Living", "widthMm": 4200, "lengthMm": 5300, "productId": "%s"}, {"name": "Hall", "widthMm": 1500, "lengthMm": 4300, "productId": "%s"}]', :'prod_a', :'prod_a')::jsonb) as pid \gset
select tl_test.ok(tl_test.count('select 1 from public.project_rooms') = 2, 'a saved project keeps its rooms');
select tl_test.ok((select settings ->> 'strategy' from public.business_projects where id = :'pid') = 'minimum', 'planning settings are kept');
select tl_test.ok((select customer_id from public.business_projects where id = :'pid') is null, 'a project can exist before a customer');

-- Saving again replaces the rooms, in one step.
select public.save_project(:'org_a', :'pid', 'Villa 12', null, null, '{}'::jsonb, format('[{"name": "Only", "widthMm": 3000, "lengthMm": 3000, "productId": "%s"}]', :'prod_a')::jsonb);
select tl_test.ok(tl_test.count('select 1 from public.project_rooms') = 1 and (select name from public.project_rooms) = 'Only', 'saving replaces the room list');

-- A failed save leaves the project as it was.
select tl_test.throws(format($$select public.save_project(%L, %L, 'Villa 12', null, null, '{}', '[{"name":"X","widthMm":3000,"lengthMm":3000,"productId":null},{"name":"Bad","widthMm":10,"lengthMm":3000,"productId":null}]')$$, :'org_a', :'pid'), '23514', 'an invalid room is refused');
select tl_test.ok(tl_test.count('select 1 from public.project_rooms') = 1 and (select name from public.project_rooms) = 'Only', 'a failed save changes nothing');
select tl_test.throws(format($$select public.save_project(%L, %L, 'Villa 12', null, null, '{}', '[{"name":"X","widthMm":3000,"lengthMm":3000,"productId":"%s"}]')$$, :'org_a', :'pid', :'prod_b'), '22023', 'another showroom''s tile is refused');
select tl_test.throws(format($$select public.save_project(%L, null, '', null, null, '{}', '[]')$$, :'org_a'), '22023', 'a project needs a name');
reset role;

-- Another showroom sees and changes nothing.
select tl_test.as_user('b0000000-0000-0000-0000-0000000000c4');
select tl_test.ok(tl_test.count('select 1 from public.business_projects') = 0 and tl_test.count('select 1 from public.project_rooms') = 0, 'another showroom sees no projects or rooms');
select tl_test.throws(format($$select public.save_project(%L, %L, 'Hijack', null, null, '{}', '[]')$$, :'org_b', :'pid'), 'P0002', 'cannot save over another showroom''s project');
select tl_test.throws(format($$select public.save_project(%L, null, 'Mine', null, null, '{}', '[]')$$, :'org_a'), '42501', 'cannot save into another showroom');
select tl_test.throws(format($$select public.delete_project(%L, %L)$$, :'org_b', :'pid'), 'P0002', 'cannot delete another showroom''s project');
reset role;

-- Warehouse staff do not sell.
select tl_test.as_user('a0000000-0000-0000-0000-0000000000c2');
select tl_test.ok(tl_test.count('select 1 from public.project_rooms') = 0, 'warehouse sees no rooms');
select tl_test.throws(format($$select public.save_project(%L, null, 'W', null, null, '{}', '[]')$$, :'org_a'), '42501', 'warehouse cannot save projects');
reset role;

select tl_test.as_user('a0000000-0000-0000-0000-0000000000c1');
select tl_test.throws(format($$insert into public.project_rooms (organization_id, project_id, position, name, width_mm, length_mm) values (%L, %L, 5, 'x', 3000, 3000)$$, :'org_a', :'pid'), '42501', 'rooms have no direct writes');

-- Sending a quote for a project attaches the quote and the customer to it, atomically, and leaves no stray project.
select encode(sha256('pj-token'::bytea), 'hex') as h1 \gset
select public.send_project_quote(:'pid', :'org_a', 'f0000000-0000-0000-0000-0000000000b1', '{"name": "Pat", "whatsapp": "+971501212301", "consent": true}'::jsonb, null,
  '{"rooms": []}'::jsonb, repeat('b', 64), '{"totalMinor": 100, "lines": []}'::jsonb, '{}'::jsonb, :'h1') as sent \gset
select tl_test.ok((select project_id from public.quotes) = :'pid'::uuid, 'the quote belongs to the saved project');
select tl_test.ok(tl_test.count('select 1 from public.business_projects') = 1, 'no extra project is left behind');
select tl_test.ok((select customer_id from public.business_projects where id = :'pid') is not null, 'the project gets the customer');
select tl_test.throws(format($$select public.delete_project(%L, %L)$$, :'org_a', :'pid'), '55000', 'a project with quotes cannot be deleted');
select public.send_project_quote(:'pid', :'org_a', 'f0000000-0000-0000-0000-0000000000b1', '{}'::jsonb, null, '{}'::jsonb, repeat('b', 64), '{}'::jsonb, '{}'::jsonb, :'h1') as again \gset
select tl_test.ok((:'again'::jsonb ->> 'replayed')::boolean and tl_test.count('select 1 from public.quotes') = 1, 'a retried send does not create a second quote');
reset role;

rollback;
