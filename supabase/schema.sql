-- Схема для викторины. Выполнить один раз в Supabase → SQL Editor.

create table if not exists public.quiz_games (
  id text primary key,
  phase text not null default 'lobby',
  question_index int not null default 0,
  deadline timestamptz,
  midpoint_shown boolean not null default false,
  started_at timestamptz,
  round int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.quiz_players (
  id text primary key,
  game_id text not null references public.quiz_games(id) on delete cascade,
  name text not null,
  avatar int not null default 0,
  joined_at timestamptz not null default now()
);
create unique index if not exists quiz_players_name_uniq on public.quiz_players (game_id, lower(name));

create table if not exists public.quiz_answers (
  game_id text not null references public.quiz_games(id) on delete cascade,
  question_index int not null,
  player_id text not null references public.quiz_players(id) on delete cascade,
  option int not null,
  answered_at timestamptz not null default now(),
  primary key (game_id, question_index, player_id)
);

insert into public.quiz_games (id) values ('main') on conflict do nothing;

-- Читать можно всем, писать только через функции ниже.
alter table public.quiz_games enable row level security;
alter table public.quiz_players enable row level security;
alter table public.quiz_answers enable row level security;
drop policy if exists quiz_games_read on public.quiz_games;
drop policy if exists quiz_players_read on public.quiz_players;
drop policy if exists quiz_answers_read on public.quiz_answers;
create policy quiz_games_read on public.quiz_games for select to anon, authenticated using (true);
create policy quiz_players_read on public.quiz_players for select to anon, authenticated using (true);
create policy quiz_answers_read on public.quiz_answers for select to anon, authenticated using (true);
grant select on public.quiz_games, public.quiz_players, public.quiz_answers to anon, authenticated;

-- Время сервера, чтобы таймеры на всех устройствах совпадали.
create or replace function public.quiz_now() returns bigint
language sql stable as $$ select (extract(epoch from now()) * 1000)::bigint $$;

create or replace function public.quiz_join(p_game text, p_player text, p_name text, p_avatar int)
returns json language plpgsql security definer set search_path = public as $$
declare r public.quiz_players;
begin
  if length(trim(p_name)) < 2 or length(p_name) > 40 then
    return json_build_object('ok', false, 'error', 'Некорректное имя');
  end if;
  if exists (select 1 from quiz_players where game_id = p_game and lower(name) = lower(trim(p_name)) and id <> p_player) then
    return json_build_object('ok', false, 'error', 'Такое имя уже занято. Добавьте другую букву или уточнение.');
  end if;
  insert into quiz_players (id, game_id, name, avatar)
  values (p_player, p_game, trim(p_name), p_avatar)
  on conflict (id) do update set name = excluded.name, game_id = excluded.game_id
  returning * into r;
  return json_build_object('ok', true);
exception when unique_violation then
  return json_build_object('ok', false, 'error', 'Такое имя уже занято. Добавьте другую букву или уточнение.');
end $$;

create or replace function public.quiz_answer(p_game text, p_player text, p_question int, p_option int)
returns json language plpgsql security definer set search_path = public as $$
declare g public.quiz_games;
begin
  select * into g from quiz_games where id = p_game;
  if g.id is null or g.phase <> 'question' or g.question_index <> p_question or g.deadline is null or now() >= g.deadline then
    return json_build_object('ok', false, 'error', 'Время ответа закончилось');
  end if;
  if not exists (select 1 from quiz_players where id = p_player and game_id = p_game) then
    return json_build_object('ok', false, 'error', 'Участник не найден');
  end if;
  insert into quiz_answers (game_id, question_index, player_id, option)
  values (p_game, p_question, p_player, p_option)
  on conflict do nothing;
  if not found then
    return json_build_object('ok', false, 'error', 'Ответ уже зафиксирован');
  end if;
  return json_build_object('ok', true);
end $$;

-- Команды пульта. p_seconds: null — без таймера; p_clear: 'none' | 'answers' | 'all'.
create or replace function public.quiz_host(p_game text, p_phase text, p_question int, p_seconds int,
  p_midpoint boolean, p_started boolean, p_clear text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_clear = 'all' then
    delete from quiz_players where game_id = p_game;
  end if;
  if p_clear in ('answers', 'all') then
    delete from quiz_answers where game_id = p_game;
  end if;
  update quiz_games set
    phase = p_phase,
    question_index = p_question,
    deadline = case when p_seconds is null then null else now() + make_interval(secs => p_seconds) end,
    midpoint_shown = p_midpoint,
    started_at = case when p_clear = 'all' then null when p_started then now() else started_at end,
    round = round + case when p_clear in ('answers', 'all') then 1 else 0 end,
    updated_at = now()
  where id = p_game;
end $$;

grant execute on function public.quiz_now(), public.quiz_join(text, text, text, int),
  public.quiz_answer(text, text, int, int), public.quiz_host(text, text, int, int, boolean, boolean, text)
  to anon, authenticated;

-- Мгновенные обновления на всех устройствах.
do $$ begin
  begin alter publication supabase_realtime add table public.quiz_games; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.quiz_players; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.quiz_answers; exception when duplicate_object then null; end;
end $$;
