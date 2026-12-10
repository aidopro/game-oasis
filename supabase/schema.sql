-- Game Oasis: run once in Supabase → SQL Editor.
-- Anyone (anon key) may insert scores/reports and read scores; nobody can edit or delete through the API.

create table if not exists public.scores (
  id bigint generated always as identity primary key,
  board text not null check (board ~ '^[a-z0-9-]{2,40}$'),
  name text not null check (char_length(name) between 1 and 12),
  score double precision not null check (score > 0 and score < 100000000),
  created_at timestamptz not null default now()
);
create index if not exists scores_board_score on public.scores (board, score);
create index if not exists scores_created on public.scores (created_at desc);

alter table public.scores enable row level security;
drop policy if exists "scores read" on public.scores;
drop policy if exists "scores insert" on public.scores;
create policy "scores read" on public.scores for select to anon using (true);
create policy "scores insert" on public.scores for insert to anon with check (true);

-- Inbox for contact / bug reports: write-only from the site, read it in the Supabase dashboard.
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('bug', 'question', 'suggest')),
  game text not null check (char_length(game) <= 40),
  name text check (char_length(name) <= 12),
  contact text check (char_length(contact) <= 80),
  message text not null check (char_length(message) between 1 and 2000),
  page text check (char_length(page) <= 300),
  ua text check (char_length(ua) <= 200),
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
drop policy if exists "reports insert" on public.reports;
create policy "reports insert" on public.reports for insert to anon with check (true);
