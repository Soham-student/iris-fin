-- Projects can now also be events, and the club has one overall budget.
alter table ims.projects add column kind text not null default 'project' check (kind in ('project','event'));
alter table ims.settings add column club_budget_paise bigint not null default 0 check (club_budget_paise >= 0);
grant update (club_budget_paise) on ims.settings to authenticated;
