alter table public.chariots
  add column observation_items jsonb not null default '[]'::jsonb
  constraint chariots_observation_items_array check (jsonb_typeof(observation_items) = 'array');
notify pgrst, 'reload schema';
