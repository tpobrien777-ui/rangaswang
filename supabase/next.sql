-- RangaSwang Next: live stats for the new one-question-per-hole game at /next/
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run.
-- It only adds new tables and functions (all named next_…). The classic game's data is untouched.
-- Safe to run again: it adds what's missing and refreshes the functions.
--
-- What it stores
--   next_shots   one row per guess: day, hole, shot number, the guess, how far off it was, where it landed.
--                Powers "your tee shot was closer than 81% of players" and the crowd chart after each hole.
--   next_rounds  one row per finished round: name, strokes per hole. Powers the daily and weekly leaderboards.
-- Players are identified only by the random device code their browser already uses. No emails, no accounts.
--
-- Moderation: to pull a name off the leaderboards, open Table Editor → next_rounds and set "hidden" to true.

-- ---------- tables ----------
create table if not exists public.next_shots (
  day        date        not null,
  device     uuid        not null,
  hole       smallint    not null check (hole between 1 and 3),
  shot       smallint    not null check (shot between 1 and 9),
  guess      double precision not null,
  err        real        not null,          -- signed miss: ln(guess ÷ answer) for numbers, guess − answer for years
  zone       text        not null check (zone in ('cup', 'green', 'fairway', 'rough', 'water')),
  created_at timestamptz not null default now(),
  primary key (day, device, hole, shot)
);
create index if not exists next_shots_hole_idx on public.next_shots (day, hole, shot);

create table if not exists public.next_rounds (
  day        date        not null,
  device     uuid        not null,
  name       text        not null default 'Rookie',
  strokes    smallint[]  not null,
  pars       smallint[]  not null,
  total      smallint    not null,
  hidden     boolean     not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (day, device)
);
create index if not exists next_rounds_board_idx on public.next_rounds (day, total, created_at);
create index if not exists next_rounds_device_idx on public.next_rounds (device, day);

alter table public.next_shots  enable row level security;
alter table public.next_rounds enable row level security;
revoke all on public.next_shots, public.next_rounds from anon, authenticated;

-- The day's par: whatever most players were shown, so one odd client can't change it.
create or replace function public.next_day_par(p_day date)
returns int
language sql stable security definer set search_path = public
as $$
  select coalesce((select mode() within group (order by p) from (
    select (pars[1] + pars[2] + pars[3])::int as p from next_rounds where day = p_day) t), 12)
$$;

-- ---------- record one guess ----------
create or replace function public.next_record_shot(
  p_day date, p_device uuid, p_hole int, p_shot int, p_guess double precision, p_err real, p_zone text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_day is null or p_device is null or p_day < current_date - 2 or p_day > current_date + 1 then
    return;
  end if;
  if p_guess is null or p_err is null or p_guess < 0 or p_guess > 1e9 or abs(p_err) > 1e6 then
    return;
  end if;
  insert into next_shots (day, device, hole, shot, guess, err, zone)
  values (p_day, p_device, p_hole, p_shot, p_guess, p_err, p_zone)
  on conflict (day, device, hole, shot) do nothing;
exception when check_violation or not_null_violation then
  return;
end
$$;

-- ---------- how everyone played one hole ----------
create or replace function public.next_hole_crowd(p_day date, p_hole int)
returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'n',     (select count(*) from next_shots where day = p_day and hole = p_hole and shot = 1),
    'tee',   coalesce((select json_agg(round(err::numeric, 3)) from (
                 select err from next_shots where day = p_day and hole = p_hole and shot = 1
                 order by created_at desc limit 4000) t), '[]'::json),
    'holed', coalesce((select json_object_agg(shot, c) from (
                 select shot, count(*) as c from next_shots
                 where day = p_day and hole = p_hole and zone = 'cup' group by shot) t), '{}'::json)
  )
$$;

-- ---------- today's leaderboard ----------
create or replace function public.next_day_board(p_day date, p_device uuid default null, p_limit int default 10)
returns json
language sql stable security definer set search_path = public
as $$
  with par as (select public.next_day_par(p_day) as p),
  r as (select * from next_rounds where day = p_day),
  ranked as (
    select r.*, rank() over (order by total) as rnk, row_number() over (order by total, created_at) as pos from r
  ),
  me as (select * from ranked where device = p_device)
  select json_build_object(
    'players',   (select count(*) from r),
    'par',       (select p from par),
    'avg_total', (select round(avg(total), 2) from r),
    'avg',       json_build_array(
                   (select round(avg(strokes[1]), 2) from r),
                   (select round(avg(strokes[2]), 2) from r),
                   (select round(avg(strokes[3]), 2) from r)),
    'top', coalesce((
      select json_agg(json_build_object('rank', rnk, 'name', name, 'total', total,
               'to_par', total - (select p from par), 'me', device = p_device) order by pos)
      from (select * from ranked where not hidden or device = p_device order by pos
            limit greatest(1, least(coalesce(p_limit, 10), 50))) t), '[]'::json),
    'me', (select json_build_object('rank', rnk, 'name', name, 'total', total,
             'to_par', total - (select p from par),
             'beat', (select count(*) from r where r.total > me.total)) from me)
  )
$$;

-- ---------- this week's tour (Monday through Sunday) ----------
-- Your tour score is your strokes against par for every round this week, plus 3 over for each day you
-- skipped since Monday (today doesn't count as skipped until it's over).
create or replace function public.next_week_board(p_today date, p_device uuid default null, p_limit int default 10)
returns json
language sql stable security definer set search_path = public
as $$
  with bounds as (
    select date_trunc('week', p_today)::date as w0, p_today as t
  ),
  days as (
    select r.day, public.next_day_par(r.day) as par
    from (select distinct day from next_rounds, bounds where day between w0 and t) r
  ),
  per as (
    select n.device,
           (array_agg(n.name order by n.day desc))[1]  as name,
           bool_or(n.hidden)                            as hidden,
           count(*)                                     as played,
           count(*) filter (where n.day < b.t)          as played_before_today,
           sum(n.total - d.par)                         as to_par
    from next_rounds n join days d on d.day = n.day cross join bounds b
    group by n.device
  ),
  scored as (
    select per.*, ((select t - w0 from bounds) - played_before_today) as missed,
           to_par + 3 * greatest(0, (select t - w0 from bounds) - played_before_today) as score
    from per
  ),
  ranked as (
    select s.*, rank() over (order by score, played desc) as rnk,
           row_number() over (order by score, played desc, name) as pos
    from scored s
  )
  select json_build_object(
    'week_start', (select w0 from bounds),
    'players', (select count(*) from ranked),
    'top', coalesce((
      select json_agg(json_build_object('rank', rnk, 'name', name, 'score', score, 'played', played,
               'missed', missed, 'me', device = p_device) order by pos)
      from (select * from ranked where not hidden or device = p_device order by pos
            limit greatest(1, least(coalesce(p_limit, 10), 50))) t), '[]'::json),
    'me', (select json_build_object('rank', rnk, 'name', name, 'score', score, 'played', played, 'missed', missed)
           from ranked where device = p_device)
  )
$$;

-- ---------- submit a finished round (the first score counts; the name can change) ----------
create or replace function public.next_submit_round(
  p_day date, p_device uuid, p_name text, p_strokes int[], p_pars int[])
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_name  text;
  v_total int := 0;
  v_hide  boolean;
begin
  if p_day is null or p_device is null or p_day < current_date - 2 or p_day > current_date + 1 then
    return null;
  end if;
  if coalesce(array_length(p_strokes, 1), 0) <> 3 or coalesce(array_length(p_pars, 1), 0) <> 3 then
    return null;
  end if;
  for i in 1..3 loop
    if p_pars[i] is null or p_pars[i] < 3 or p_pars[i] > 5 then return null; end if;
    if p_strokes[i] is null or p_strokes[i] < 1 or p_strokes[i] > p_pars[i] + 3 then return null; end if;
    v_total := v_total + p_strokes[i];
  end loop;

  v_name := regexp_replace(coalesce(p_name, ''), '[^A-Za-z0-9 ._''-]', '', 'g');
  v_name := left(btrim(regexp_replace(v_name, '\s+', ' ', 'g')), 18);
  if v_name = '' then v_name := 'Rookie'; end if;
  v_hide := lower(regexp_replace(v_name, '[^A-Za-z]', '', 'g'))
            ~ '(fuck|shit|cunt|nigg|fag|bitch|dick|cock|pussy|slut|whore|rape|nazi|hitler)';

  insert into next_rounds (day, device, name, strokes, pars, total, hidden)
  values (p_day, p_device, v_name, p_strokes::smallint[], p_pars::smallint[], v_total, v_hide)
  on conflict (day, device) do update
    set name = excluded.name,
        hidden = excluded.hidden or next_rounds.hidden,
        updated_at = now();

  return public.next_day_board(p_day, p_device, 10);
end
$$;

-- ---------- who may call what ----------
revoke all on function public.next_day_par(date)                                                    from public;
revoke all on function public.next_record_shot(date, uuid, int, int, double precision, real, text)  from public;
revoke all on function public.next_hole_crowd(date, int)                                            from public;
revoke all on function public.next_day_board(date, uuid, int)                                       from public;
revoke all on function public.next_week_board(date, uuid, int)                                      from public;
revoke all on function public.next_submit_round(date, uuid, text, int[], int[])                     from public;
grant execute on function public.next_record_shot(date, uuid, int, int, double precision, real, text) to anon, authenticated;
grant execute on function public.next_hole_crowd(date, int)                                           to anon, authenticated;
grant execute on function public.next_day_board(date, uuid, int)                                      to anon, authenticated;
grant execute on function public.next_week_board(date, uuid, int)                                     to anon, authenticated;
grant execute on function public.next_submit_round(date, uuid, text, int[], int[])                    to anon, authenticated;

-- ---------- for you: how the new game is doing (SQL: select * from next_daily_activity) ----------
create or replace view public.next_daily_activity with (security_invoker = on) as
  select coalesce(s.day, r.day)  as day,
         coalesce(s.started, 0)  as players_started,
         coalesce(r.finished, 0) as rounds_finished,
         r.avg_strokes,
         r.best_round
  from (select day, count(distinct device) as started from public.next_shots group by day) s
  full join (select day, count(*) as finished, round(avg(total), 2) as avg_strokes, min(total) as best_round
             from public.next_rounds group by day) r on r.day = s.day
  order by 1 desc;
revoke all on public.next_daily_activity from anon, authenticated;
