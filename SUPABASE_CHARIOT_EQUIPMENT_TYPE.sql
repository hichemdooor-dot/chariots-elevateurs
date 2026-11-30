-- Save the equipment category separately from the motor type.
alter table public.chariots
  add column if not exists equipment_type text;
