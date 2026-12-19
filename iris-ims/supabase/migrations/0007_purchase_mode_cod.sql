-- Add COD as a selectable purchase mode. Keep offline accepted for existing records.
alter table ims.purchases drop constraint if exists purchases_mode_check;
alter table ims.purchases
  add constraint purchases_mode_check check (mode in ('online','cod','offline'));
