-- RangaSwang: live stats for the daily game (one question per hole) at rangaswang.com
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run.
-- It only adds new tables and functions (all named next_…). The classic game's data is untouched.
-- Safe to run again: it adds what's missing and refreshes the functions.
--
-- What it stores
--   next_shots   one row per guess: day, hole, shot number, the guess, how far off it was, where it landed.
--                Powers "your tee shot was closer than 81% of players" and the crowd chart after each hole.
--   next_rounds  one row per finished round: name, strokes per hole. Powers the daily and weekly leaderboards.
--   next_clubs, next_club_members  clubhouses: private leaderboards for groups of friends.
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
create or replace function public.next_week_scores(p_today date)
returns table (device uuid, name text, hidden boolean, played bigint, missed int, score bigint)
language sql stable security definer set search_path = public
as $$
  with bounds as (select date_trunc('week', p_today)::date as w0, p_today as t),
  days as (
    select d.day, public.next_day_par(d.day) as par
    from (select distinct n.day from next_rounds n, bounds b where n.day between b.w0 and b.t) d
  ),
  per as (
    select n.device,
           (array_agg(n.name order by n.day desc))[1] as name,
           bool_or(n.hidden)                           as hidden,
           count(*)                                    as played,
           count(*) filter (where n.day < b.t)         as played_before_today,
           sum(n.total - d.par)                        as to_par
    from next_rounds n join days d on d.day = n.day cross join bounds b
    group by n.device
  )
  select per.device, per.name, per.hidden, per.played,
         greatest(0, (select t - w0 from bounds) - per.played_before_today::int) as missed,
         per.to_par + 3 * greatest(0, (select t - w0 from bounds) - per.played_before_today) as score
  from per
$$;

create or replace function public.next_week_board(p_today date, p_device uuid default null, p_limit int default 10)
returns json
language sql stable security definer set search_path = public
as $$
  with ranked as (
    select s.*, rank() over (order by score, played desc) as rnk,
           row_number() over (order by score, played desc, name) as pos
    from public.next_week_scores(p_today) s
  )
  select json_build_object(
    'week_start', date_trunc('week', p_today)::date,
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

-- ---------- clubhouses: a private leaderboard for a group of friends ----------
-- Anyone can start one and share its invite link (rangaswang.com/?club=CODE). Members see each other's
-- scores for today and this week. Limits: 10 clubhouses started per player, 30 joined, 500 members each.
create table if not exists public.next_clubs (
  code       text        primary key check (code ~ '^[A-Z2-9]{6}$'),
  name       text        not null,
  created_by uuid        not null,
  created_at timestamptz not null default now()
);
create table if not exists public.next_club_members (
  code      text        not null references public.next_clubs (code) on delete cascade,
  device    uuid        not null,
  joined_at timestamptz not null default now(),
  primary key (code, device)
);
create index if not exists next_club_members_device_idx on public.next_club_members (device);
alter table public.next_clubs        enable row level security;
alter table public.next_club_members enable row level security;
revoke all on public.next_clubs, public.next_club_members from anon, authenticated;

create or replace function public.next_club_create(p_device uuid, p_name text)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_code text;
  v_name text;
  tries  int := 0;
begin
  if p_device is null then return null; end if;
  if (select count(*) from next_clubs where created_by = p_device) >= 10 then return null; end if;
  if (select count(*) from next_club_members where device = p_device) >= 30 then return null; end if;
  v_name := regexp_replace(coalesce(p_name, ''), '[^A-Za-z0-9 ._''&!-]', '', 'g');
  v_name := left(btrim(regexp_replace(v_name, '\s+', ' ', 'g')), 24);
  if v_name = '' or lower(regexp_replace(v_name, '[^A-Za-z]', '', 'g'))
       ~ '(fuck|shit|cunt|nigg|fag|bitch|dick|cock|pussy|slut|whore|rape|nazi|hitler)' then
    v_name := 'Clubhouse';
  end if;
  loop
    v_code := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
               from generate_series(1, 6));
    exit when not exists (select 1 from next_clubs where code = v_code);
    tries := tries + 1;
    if tries > 20 then return null; end if;
  end loop;
  insert into next_clubs (code, name, created_by) values (v_code, v_name, p_device);
  insert into next_club_members (code, device) values (v_code, p_device);
  return json_build_object('code', v_code, 'name', v_name, 'members', 1);
end
$$;

create or replace function public.next_club_join(p_device uuid, p_code text)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_name text;
begin
  if p_device is null then return null; end if;
  select name into v_name from next_clubs where code = v_code;
  if v_name is null then return null; end if;
  if not exists (select 1 from next_club_members where code = v_code and device = p_device) then
    if (select count(*) from next_club_members where device = p_device) >= 30 then return null; end if;
    if (select count(*) from next_club_members where code = v_code) >= 500 then return null; end if;
    insert into next_club_members (code, device) values (v_code, p_device) on conflict do nothing;
  end if;
  return json_build_object('code', v_code, 'name', v_name,
    'members', (select count(*) from next_club_members where code = v_code));
end
$$;

create or replace function public.next_club_leave(p_device uuid, p_code text)
returns void
language sql security definer set search_path = public
as $$
  delete from next_club_members where code = upper(btrim(coalesce(p_code, ''))) and device = p_device
$$;

create or replace function public.next_my_clubs(p_device uuid)
returns json
language sql stable security definer set search_path = public
as $$
  select coalesce(json_agg(json_build_object('code', c.code, 'name', c.name,
           'members', (select count(*) from next_club_members m2 where m2.code = c.code)) order by m.joined_at), '[]'::json)
  from next_club_members m join next_clubs c on c.code = m.code
  where m.device = p_device
$$;

-- Today's scores and this week's tour, for members only.
create or replace function public.next_club_board(p_code text, p_day date, p_device uuid)
returns json
language sql stable security definer set search_path = public
as $$
  with club as (select code, name from next_clubs where code = upper(btrim(coalesce(p_code, '')))),
  mem as (select m.device from next_club_members m join club c on c.code = m.code),
  par as (select public.next_day_par(p_day) as p),
  today as (
    select r.device, case when r.hidden and r.device <> p_device then 'Rookie' else r.name end as name, r.total,
           rank() over (order by r.total) as rnk, row_number() over (order by r.total, r.created_at) as pos
    from next_rounds r join mem using (device) where r.day = p_day
  ),
  week as (
    select w.device, case when w.hidden and w.device <> p_device then 'Rookie' else w.name end as name, w.score, w.played,
           rank() over (order by w.score, w.played desc) as rnk, row_number() over (order by w.score, w.played desc, w.name) as pos
    from public.next_week_scores(p_day) w join mem using (device)
  )
  select case when not exists (select 1 from mem where device = p_device) then null else json_build_object(
    'code', (select code from club), 'name', (select name from club),
    'members', (select count(*) from mem),
    'played', (select count(*) from today),
    'today', coalesce((select json_agg(json_build_object('rank', rnk, 'name', name, 'total', total,
               'to_par', total - (select p from par), 'me', device = p_device) order by pos) from (select * from today order by pos limit 50) t), '[]'::json),
    'week', coalesce((select json_agg(json_build_object('rank', rnk, 'name', name, 'score', score, 'played', played,
               'me', device = p_device) order by pos) from (select * from week order by pos limit 50) t), '[]'::json)
  ) end
$$;

-- ---------- who may call what ----------
revoke all on function public.next_day_par(date)                                                    from public;
revoke all on function public.next_record_shot(date, uuid, int, int, double precision, real, text)  from public;
revoke all on function public.next_hole_crowd(date, int)                                            from public;
revoke all on function public.next_day_board(date, uuid, int)                                       from public;
revoke all on function public.next_week_board(date, uuid, int)                                      from public;
revoke all on function public.next_week_scores(date)                                               from public;
revoke all on function public.next_club_create(uuid, text)                                          from public;
revoke all on function public.next_club_join(uuid, text)                                            from public;
revoke all on function public.next_club_leave(uuid, text)                                           from public;
revoke all on function public.next_my_clubs(uuid)                                                   from public;
revoke all on function public.next_club_board(text, date, uuid)                                     from public;
revoke all on function public.next_submit_round(date, uuid, text, int[], int[])                     from public;
grant execute on function public.next_record_shot(date, uuid, int, int, double precision, real, text) to anon, authenticated;
grant execute on function public.next_hole_crowd(date, int)                                           to anon, authenticated;
grant execute on function public.next_day_board(date, uuid, int)                                      to anon, authenticated;
grant execute on function public.next_week_board(date, uuid, int)                                     to anon, authenticated;
grant execute on function public.next_club_create(uuid, text)                                         to anon, authenticated;
grant execute on function public.next_club_join(uuid, text)                                           to anon, authenticated;
grant execute on function public.next_club_leave(uuid, text)                                          to anon, authenticated;
grant execute on function public.next_my_clubs(uuid)                                                  to anon, authenticated;
grant execute on function public.next_club_board(text, date, uuid)                                    to anon, authenticated;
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
