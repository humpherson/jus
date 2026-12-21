-- Archived prototype draft. Do not apply. Production schema is in migrations/.
create table if not exists public.mood_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  mood text not null check (mood in ('green','amber','red')),
  note text not null default '' check (char_length(note) <= 280),
  created_at timestamptz not null default now(),
  primary key (user_id,day)
);
alter table public.mood_entries enable row level security;
create policy "Users can read their entries" on public.mood_entries for select to authenticated using ((select auth.uid())=user_id);
create policy "Users can create their entries" on public.mood_entries for insert to authenticated with check ((select auth.uid())=user_id);
create policy "Users can edit their entries" on public.mood_entries for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy "Users can delete their entries" on public.mood_entries for delete to authenticated using ((select auth.uid())=user_id);
