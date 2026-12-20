-- Allow users to resume their own previously saved partial inventory reports.
drop policy if exists "SBI users update own stock inventory drafts" on public.stock_inventory_history;
drop policy if exists "SBI users continue own partial stock inventories" on public.stock_inventory_history;
create policy "SBI users continue own partial stock inventories"
  on public.stock_inventory_history for update to authenticated
  using (
    auth.uid() = created_by
    and (status = 'draft' or (status = 'completed' and present_count + absent_count < total_count))
  )
  with check (auth.uid() = created_by and status in ('draft','completed'));
grant update on public.stock_inventory_history to authenticated;