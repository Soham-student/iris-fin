-- Fictional demonstration data, created through the same functions real use goes through.
create function ims.load_demo_data() returns void language plpgsql security definer set search_path = ims, public as
$$
declare
  m uuid[] := '{}'; v uuid; i int; nm text; fund uuid;
  names text[] := array['Aarav Sharma','Diya Nair','Kabir Mehta','Isha Reddy','Rohan Iyer','Ananya Das','Vivaan Kulkarni','Meera Joshi','Arjun Bose','Sara Thomas'];
  depts text[] := array['Mechanical','Finance','Procurement','Electronics','Software','Electrical','Mechanical','Electronics','Research and Development','Operations'];
  s_robu uuid; s_craze uuid; s_dna uuid; s_local uuid;
  p_lf uuid; p_arm uuid; p_bot uuid;
  c_motor uuid; c_driver uuid; c_nano uuid; c_ir uuid; c_screw uuid; c_bearing uuid; c_alu uuid; c_lipo uuid; c_iron uuid; c_meter uuid; c_servo uuid;
  b_motor uuid; b_driver uuid; b_nano uuid; b_ir uuid; b_servo uuid; b_bot_motor uuid; b_lipo uuid;
  po1 uuid; po2 uuid; po3 uuid; po4 uuid; po6 uuid; rc1 uuid; rc2 uuid;
  today date := (now() at time zone 'Asia/Kolkata')::date;

  lines jsonb;
begin
  perform ims.need('settings.manage');
  if exists (select 1 from ims.transactions) or exists (select 1 from ims.purchases) or exists (select 1 from ims.components) then
    raise exception 'Demo data can only be loaded into an empty system.';
  end if;
  update ims.settings set demo_mode = true;
  select id into fund from ims.funds order by name limit 1;

  for i in 1..10 loop
    insert into ims.members(full_name, department_id, year_of_study, club_title, batch, joined_on, is_demo)
    values (names[i], (select id from ims.lookups where kind='department' and name=depts[i]), 1 + (i % 4),
            (array['Club Lead','Treasurer','Procurement Manager','Inventory Manager','Member','Member','Member','Member','Member','Member'])[i],
            (array['2023-27','2024-28','2025-29','2026-30'])[1 + (i % 4)], today - 400 + i*10, true) returning id into v;
    m := m || v;
    insert into ims.member_private values (v, 'demo.' || lower(split_part(names[i],' ',1)) || '@example.com', '+91 00000 000' || lpad(i::text,2,'0'), 'DEMO-' || lpad(i::text,3,'0'));
  end loop;
  insert into ims.member_roles select m[1], id from ims.roles where name='Project Lead' on conflict do nothing;
  insert into ims.member_roles select m[2], id from ims.roles where name='Treasurer' on conflict do nothing;
  insert into ims.member_roles select m[3], id from ims.roles where name='Procurement Manager' on conflict do nothing;
  insert into ims.member_roles select m[4], id from ims.roles where name='Inventory Manager' on conflict do nothing;

  insert into ims.suppliers(name, website) values ('Robu.in','https://robu.in'), ('Robocraze','https://robocraze.com'), ('RoboticsDNA','https://roboticsdna.in') on conflict (name) do nothing;
  insert into ims.suppliers(name, is_demo) values ('Local Hardware Shop (demo)', true) on conflict (name) do nothing;
  select id into s_robu from ims.suppliers where name='Robu.in';
  select id into s_craze from ims.suppliers where name='Robocraze';
  select id into s_dna from ims.suppliers where name='RoboticsDNA';
  select id into s_local from ims.suppliers where name='Local Hardware Shop (demo)';

  insert into ims.projects(name, description, category, lead_id, start_date, deadline, budget_paise, is_demo)
    values ('Line Follower (demo)','Autonomous line-following robot','Competition', m[1], today-90, today+45, 1500000, true) returning id into p_lf;
  insert into ims.projects(name, description, category, lead_id, start_date, deadline, budget_paise, is_demo)
    values ('Robotic Arm (demo)','6-DOF desktop arm','Research', m[5], today-60, today+120, 2500000, true) returning id into p_arm;
  insert into ims.projects(name, description, category, lead_id, start_date, deadline, budget_paise, is_demo)
    values ('Combat Bot (demo)','15 kg class combat robot','Competition', m[7], today-30, today+90, 4000000, true) returning id into p_bot;
  insert into ims.project_members values (p_lf,m[1]),(p_lf,m[2]),(p_lf,m[6]),(p_arm,m[5]),(p_arm,m[8]),(p_bot,m[7]),(p_bot,m[9]),(p_bot,m[10]);

  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('N20 gear motor','Motors','12 V 300 RPM',22000,'Drawer 04',4,true) returning id into c_motor;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('L298N motor driver','Motor drivers','Dual H-bridge',14000,'Drawer 04',2,true) returning id into c_driver;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('Arduino Nano','Microcontrollers','ATmega328P',35000,'Box MEC-01',2,true) returning id into c_nano;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('IR sensor array','Sensors','8 channel',42000,'Shelf 02',1,true) returning id into c_ir;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('M3 x 10 screws','Fasteners','Socket head',200,'Rack A',100,true) returning id into c_screw;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('608ZZ bearing','Bearings','8x22x7 mm',3500,'Rack A',10,true) returning id into c_bearing;
  insert into ims.components(name,category,specs,unit,unit_cost_paise,location,min_stock,is_demo) values ('2020 aluminium profile','Aluminium profiles','V-slot','m',28000,'Rack A',2,true) returning id into c_alu;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('3S LiPo battery','Batteries','2200 mAh',165000,'Shelf 02',2,true) returning id into c_lipo;
  insert into ims.components(name,category,specs,unit_cost_paise,location,is_tool,is_demo) values ('Soldering iron','Tools','60 W',85000,'Shelf 02',true,true) returning id into c_iron;
  insert into ims.components(name,category,specs,unit_cost_paise,location,is_tool,is_demo) values ('Digital multimeter','Tools','Auto ranging',120000,'Shelf 02',true,true) returning id into c_meter;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('MG996R servo','Motors','Metal gear',38000,'Drawer 04',2,true) returning id into c_servo;

  perform ims.move_stock(jsonb_build_object('component_id',x.c,'type','stock_in','qty',x.q,'note','Opening balance'))
    from (values (c_motor,6),(c_driver,2),(c_nano,5),(c_ir,1),(c_screw,200),(c_bearing,8),(c_alu,5),(c_lipo,1),(c_iron,2),(c_meter,2)) x(c,q);

  b_motor := ims.add_bom_entry(jsonb_build_object('project_id',p_lf,'component_id',c_motor,'subsystem','Mechanical','required_qty',4,'est_unit_cost_paise',22000,'priority',1,'supplier_id',s_robu));
  b_driver := ims.add_bom_entry(jsonb_build_object('project_id',p_lf,'component_id',c_driver,'subsystem','Electronics','required_qty',2,'est_unit_cost_paise',14000,'supplier_id',s_robu));
  b_nano := ims.add_bom_entry(jsonb_build_object('project_id',p_lf,'component_id',c_nano,'subsystem','Control System','required_qty',1,'est_unit_cost_paise',35000));
  b_ir := ims.add_bom_entry(jsonb_build_object('project_id',p_lf,'component_id',c_ir,'subsystem','Electronics','required_qty',2,'est_unit_cost_paise',42000,'supplier_id',s_robu));
  b_servo := ims.add_bom_entry(jsonb_build_object('project_id',p_arm,'component_id',c_servo,'subsystem','Mechanical','required_qty',6,'est_unit_cost_paise',38000,'priority',1,'supplier_id',s_craze));
  perform ims.add_bom_entry(jsonb_build_object('project_id',p_arm,'component_id',c_nano,'subsystem','Control System','required_qty',2,'est_unit_cost_paise',35000));
  perform ims.add_bom_entry(jsonb_build_object('project_id',p_arm,'component_id',c_bearing,'subsystem','Mechanical','required_qty',12,'est_unit_cost_paise',3500));
  b_bot_motor := ims.add_bom_entry(jsonb_build_object('project_id',p_bot,'component_id',c_motor,'subsystem','Mechanical','required_qty',4,'est_unit_cost_paise',22000,'supplier_id',s_dna));
  b_lipo := ims.add_bom_entry(jsonb_build_object('project_id',p_bot,'component_id',c_lipo,'subsystem','Electrical','required_qty',3,'est_unit_cost_paise',165000,'priority',1,'supplier_id',s_dna));
  perform ims.add_bom_entry(jsonb_build_object('project_id',p_bot,'component_id',c_screw,'subsystem','Fabrication','required_qty',60,'est_unit_cost_paise',200,'priority',3));

  perform ims.move_stock(jsonb_build_object('component_id',c_motor,'type','allocate','qty',4,'project_id',p_lf));
  perform ims.move_stock(jsonb_build_object('component_id',c_motor,'type','allocate','qty',2,'project_id',p_bot));
  perform ims.move_stock(jsonb_build_object('component_id',c_nano,'type','allocate','qty',1,'project_id',p_lf));
  perform ims.move_stock(jsonb_build_object('component_id',c_nano,'type','allocate','qty',2,'project_id',p_arm));
  perform ims.move_stock(jsonb_build_object('component_id',c_iron,'type','borrow','qty',1,'for_member_id',m[6]));

  -- common fund: several instalments, two part-paid, one not yet paid
  for i in 1..7 loop
    perform ims.post_txn(jsonb_build_object('type','fund_deposit','sender_id',m[i],'fund_id',fund,'amount_paise',100000,'occurred_at',now()-interval '100 days'+(i||' hours')::interval,'method','UPI','reference_no','DEMO-DEP-'||i,'verified',true,'is_demo',true));
  end loop;
  perform ims.post_txn(jsonb_build_object('type','fund_deposit','sender_id',m[8],'fund_id',fund,'amount_paise',30000,'occurred_at',now()-interval '95 days','method','Cash','verified',true,'is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','fund_deposit','sender_id',m[8],'fund_id',fund,'amount_paise',20000,'occurred_at',now()-interval '40 days','method','UPI','verified',true,'is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','fund_deposit','sender_id',m[9],'fund_id',fund,'amount_paise',50000,'occurred_at',now()-interval '90 days','method','UPI','verified',true,'is_demo',true));

  -- PO 1: five of ten members, unequal amounts (Rs 5,000)
  po1 := ims.save_purchase(jsonb_build_object('purchase_date',today-75,'supplier_id',s_robu,'project_id',p_lf,'requested_by',m[1],'invoice_no','DEMO-INV-001','supplier_order_id','DEMO-ORD-1001',
    'gst_paise',70000,'shipping_paise',10000,'discount_paise',4000,'payment_method','UPI','is_demo',true,'items',jsonb_build_array(
      jsonb_build_object('name','N20 gear motor','component_id',c_motor,'bom_entry_id',b_motor,'qty',8,'unit_price_paise',22000),
      jsonb_build_object('name','L298N motor driver','component_id',c_driver,'bom_entry_id',b_driver,'qty',4,'unit_price_paise',14000),
      jsonb_build_object('name','IR sensor array','component_id',c_ir,'bom_entry_id',b_ir,'qty',2,'unit_price_paise',96000))));
  perform ims.set_purchase_status(po1,'approved'); perform ims.set_purchase_status(po1,'ordered'); perform ims.set_purchase_status(po1,'shipped');
  for i in 1..5 loop
    perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[i],'purchase_id',po1,'amount_paise',(array[200000,150000,50000,50000,50000])[i],
      'occurred_at',now()-interval '74 days','method','UPI','reference_no','DEMO-PO1-'||i,'verified',true,'is_demo',true));
  end loop;
  select jsonb_agg(jsonb_build_object('item_id',id,'qty',qty,'stock',true,'allocate',true)) into lines from ims.purchase_items where purchase_id=po1;
  perform ims.receive_items(po1, lines, today-68);

  -- PO 2: part common fund, part personal; partially delivered
  po2 := ims.save_purchase(jsonb_build_object('purchase_date',today-45,'supplier_id',s_craze,'project_id',p_arm,'requested_by',m[5],'invoice_no','DEMO-INV-002',
    'gst_paise',0,'shipping_paise',12000,'payment_method','UPI','expected_date',today+5,'is_demo',true,'items',jsonb_build_array(
      jsonb_build_object('name','MG996R servo','component_id',c_servo,'bom_entry_id',b_servo,'qty',6,'unit_price_paise',38000),
      jsonb_build_object('name','Aluminium brackets set','qty',1,'unit_price_paise',380000))));
  perform ims.set_purchase_status(po2,'approved'); perform ims.set_purchase_status(po2,'ordered');
  perform ims.post_txn(jsonb_build_object('type','fund_purchase','fund_id',fund,'purchase_id',po2,'amount_paise',300000,'occurred_at',now()-interval '44 days','method','UPI','is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[6],'purchase_id',po2,'amount_paise',220000,'occurred_at',now()-interval '44 days','method','UPI','verified',true,'is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[7],'purchase_id',po2,'amount_paise',100000,'occurred_at',now()-interval '43 days','method','Cash','verified',true,'is_demo',true));
  select jsonb_build_array(jsonb_build_object('item_id',id,'qty',4,'stock',true,'allocate',true)) into lines from ims.purchase_items where purchase_id=po2 and component_id=c_servo;
  perform ims.receive_items(po2, lines, today-30);

  -- PO 3: one member pays, another transfers a share to them
  po3 := ims.save_purchase(jsonb_build_object('purchase_date',today-35,'supplier_id',s_dna,'project_id',p_bot,'requested_by',m[7],'invoice_no','DEMO-INV-003',
    'payment_method','UPI','is_demo',true,'items',jsonb_build_array(jsonb_build_object('name','High torque drive motor','qty',2,'unit_price_paise',250000))));
  perform ims.set_purchase_status(po3,'approved'); perform ims.set_purchase_status(po3,'ordered');
  perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[1],'purchase_id',po3,'amount_paise',500000,'occurred_at',now()-interval '34 days','method','UPI','reference_no','DEMO-PO3-A','verified',true,'is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','member_transfer','sender_id',m[2],'receiver_id',m[1],'purchase_id',po3,'amount_paise',100000,'occurred_at',now()-interval '33 days','method','UPI','reference_no','DEMO-TR-1','verified',true,'is_demo',true));
  select jsonb_agg(jsonb_build_object('item_id',id,'qty',qty,'stock',true)) into lines from ims.purchase_items where purchase_id=po3;
  perform ims.receive_items(po3, lines, today-28);

  -- PO 4: cash on delivery, fully from the common fund
  po4 := ims.save_purchase(jsonb_build_object('purchase_date',today-25,'supplier_id',s_local,'mode','cod','project_id',p_lf,'requested_by',m[4],'payment_method','Cash','is_demo',true,
    'invoice_no','DEMO-INV-004','items',jsonb_build_array(jsonb_build_object('name','Wires, solder and heat shrink','qty',1,'unit_price_paise',115000))));
  perform ims.set_purchase_status(po4,'approved'); perform ims.set_purchase_status(po4,'ordered');
  perform ims.post_txn(jsonb_build_object('type','fund_purchase','fund_id',fund,'purchase_id',po4,'amount_paise',115000,'occurred_at',now()-interval '25 days','method','Cash','is_demo',true));
  select jsonb_agg(jsonb_build_object('item_id',id,'qty',qty)) into lines from ims.purchase_items where purchase_id=po4;
  perform ims.receive_items(po4, lines, today-25);

  -- PO 5: waiting for approval
  perform ims.set_purchase_status(ims.save_purchase(jsonb_build_object('supplier_id',s_dna,'project_id',p_bot,'requested_by',m[9],'is_demo',true,
    'items',jsonb_build_array(jsonb_build_object('name','3S LiPo battery','component_id',c_lipo,'bom_entry_id',b_lipo,'qty',2,'unit_price_paise',165000)))), 'awaiting_approval');

  -- PO 6: reconstructed history with no invoice or proof, payment still unverified
  po6 := ims.save_purchase(jsonb_build_object('purchase_date',today-160,'supplier_id',s_local,'mode','cod','requested_by',m[10],'is_historical',true,'is_demo',true,
    'notes','Reconstructed from memory','items',jsonb_build_array(jsonb_build_object('name','Acrylic sheets','qty',3,'unit_price_paise',25000))));
  perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[10],'purchase_id',po6,'amount_paise',75000,'occurred_at',now()-interval '160 days','method','Cash','is_historical',true,'is_demo',true,'verified',false));

  -- Claim A: partly received, members not yet repaid
  rc1 := ims.save_claim(jsonb_build_object('is_demo',true,'purchases',jsonb_build_array(jsonb_build_object('purchase_id',po1),jsonb_build_object('purchase_id',po4))));
  perform ims.set_claim_stage(jsonb_build_object('id',rc1,'stage','submitted','date',today-20,'college_ref','DEMO/REIMB/17'));
  perform ims.set_claim_stage(jsonb_build_object('id',rc1,'stage','approved','date',today-10));
  perform ims.post_txn(jsonb_build_object('type','college_receipt','claim_id',rc1,'receiver_id',m[2],'amount_paise',400000,'occurred_at',now()-interval '5 days','method','Bank transfer','is_demo',true));
  -- Claim B: received in full and distributed
  rc2 := ims.save_claim(jsonb_build_object('is_demo',true,'purchases',jsonb_build_array(jsonb_build_object('purchase_id',po3))));
  perform ims.set_claim_stage(jsonb_build_object('id',rc2,'stage','submitted','date',today-22));
  perform ims.set_claim_stage(jsonb_build_object('id',rc2,'stage','approved','date',today-15));
  perform ims.post_txn(jsonb_build_object('type','college_receipt','claim_id',rc2,'receiver_id',m[2],'amount_paise',500000,'occurred_at',now()-interval '8 days','method','Bank transfer','is_demo',true));
  select jsonb_agg(jsonb_build_object('purchase_id',d.purchase_id,'member_id',d.member_id,'fund_id',d.fund_id,'amount_paise',d.suggested)) into lines from ims.suggest_distribution(rc2) d;
  perform ims.confirm_distribution(jsonb_build_object('claim_id',rc2,'lines',lines,'occurred_at',now()-interval '6 days','method','UPI','is_demo',true));
end $$;

create function ims.purge_demo_data(p_confirm text) returns jsonb language plpgsql security definer set search_path = ims, public as
$$
declare v_paths jsonb; v_users jsonb;
begin
  perform ims.need('settings.manage');
  if not (select demo_mode from ims.settings) then raise exception 'There is no demo data to remove.'; end if;
  if p_confirm is distinct from 'DELETE DEMO DATA' then raise exception 'Type DELETE DEMO DATA to confirm.'; end if;
  perform set_config('ims.purging','on', true);
  select coalesce(jsonb_agg(x.p),'[]') into v_paths from (select path p from ims.documents union all select thumb_path from ims.documents where thumb_path is not null) x;
  select coalesce(jsonb_agg(auth_user_id),'[]') into v_users from ims.members where is_demo and auth_user_id is not null and auth_user_id is distinct from auth.uid();
  update ims.members set photo_doc_id = null where photo_doc_id is not null;
  update ims.components set photo_doc_id = null where photo_doc_id is not null;
  delete from ims.document_links where true;
  delete from ims.documents where true;
  delete from ims.postings where true;
  delete from ims.transactions where true;
  delete from ims.claim_purchases where true;
  delete from ims.claims where true;
  delete from ims.stock_movements where true;
  delete from ims.tool_loans where true;
  delete from ims.project_allocations where true;
  delete from ims.purchase_items where true;
  delete from ims.purchases where true;
  delete from ims.bom_entries where true;
  update ims.funds set project_id = null where project_id is not null;
  delete from ims.projects where true;
  delete from ims.components where true;
  delete from ims.members where is_demo and (auth_user_id is null or auth_user_id is distinct from auth.uid());
  delete from ims.suppliers where is_demo;
  update ims.settings set demo_mode = false where true;
  delete from ims.audit_log where true;
  perform setval('ims.po_seq', 1, false), setval('ims.claim_seq', 1, false), setval('ims.txn_seq', 1, false), setval('ims.part_seq', 1, false), setval('ims.project_seq', 1, false);
  perform setval('ims.member_seq', greatest((select coalesce(max(substring(code from '\d+$')::int),0) from ims.members),1), (select count(*)>0 from ims.members));
  insert into ims.audit_log(actor_id, action, entity, label) values (ims.me(), 'delete', 'demo_data', 'All demonstration data removed');
  return jsonb_build_object('paths', v_paths, 'users', v_users);
end $$;

revoke all on function ims.load_demo_data(), ims.purge_demo_data(text) from public;
grant execute on function ims.load_demo_data(), ims.purge_demo_data(text) to authenticated;
