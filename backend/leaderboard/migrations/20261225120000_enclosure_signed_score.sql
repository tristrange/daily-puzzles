begin;

-- Weighted enclosure grids score reachable cells plus tile deltas, so valid
-- scores and certified optima can be zero, negative, or larger than the board
-- area. The min_score column carries the constructor lower bound. Classic
-- width-8 boards keep their original bounds and a null minimum (effective
-- bound one); weighted boards, which the puzzle schema restricts to sizes
-- 12, 14, 15 and 16, require an explicit signed minimum.
alter table public.leaderboard_puzzles add column if not exists min_score integer;

-- Classic optima stay within 1..width*height. Weighted optima follow the
-- schema's signed -7..206 range, and weighted minima stay within -7..1: one
-- for the horse plus at most two penalty tiles' net deltas. No other
-- enclosure size exists in the puzzle schema.
alter table public.leaderboard_puzzles drop constraint if exists leaderboard_puzzles_max_score_check;
alter table public.leaderboard_puzzles add constraint leaderboard_puzzles_max_score_check
  check (case
    when puzzle_type = 'enclosure' and width = 8
      then max_score is not null and max_score between 1 and width * height
    when puzzle_type = 'enclosure' and width in (12, 14, 15, 16)
      then max_score is not null and max_score between -7 and 206
    when puzzle_type = 'enclosure' then false
    else max_score is null end);
alter table public.leaderboard_puzzles drop constraint if exists leaderboard_puzzles_min_score_check;
alter table public.leaderboard_puzzles add constraint leaderboard_puzzles_min_score_check
  check (case
    when puzzle_type = 'enclosure' and width = 8 then min_score is null
    when puzzle_type = 'enclosure' and width in (12, 14, 15, 16)
      then min_score is not null and min_score between -7 and 1 and min_score <= max_score
    when puzzle_type = 'enclosure' then false
    else min_score is null end);

create or replace function leaderboard_private.validate_result_score() returns trigger
language plpgsql set search_path = '' as $$
declare catalog public.leaderboard_puzzles%rowtype;
begin
  select * into catalog from public.leaderboard_puzzles where puzzle_id = new.puzzle_id for share;
  if (catalog.puzzle_type = 'enclosure' and (new.score is null
      or new.score < coalesce(catalog.min_score, 1) or new.score > catalog.max_score or new.hints <> 0))
    or (catalog.puzzle_type <> 'enclosure' and new.score is not null) then
    raise exception 'Invalid score for puzzle' using errcode = '22023';
  end if;
  return new;
end; $$;
drop trigger if exists leaderboard_result_score_check on public.leaderboard_results;
create trigger leaderboard_result_score_check before insert or update on public.leaderboard_results
  for each row execute function leaderboard_private.validate_result_score();

create or replace function leaderboard_private.validate_catalog_score() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select from public.leaderboard_results where puzzle_id = new.puzzle_id and
    (case when new.puzzle_type = 'enclosure' then score is null
        or score < coalesce(new.min_score, 1) or score > new.max_score or hints <> 0
      else score is not null end)) then
    raise exception 'Catalog change would invalidate results' using errcode = '22023';
  end if;
  return new;
end; $$;
drop trigger if exists leaderboard_catalog_score_check on public.leaderboard_puzzles;
create trigger leaderboard_catalog_score_check before update on public.leaderboard_puzzles
  for each row execute function leaderboard_private.validate_catalog_score();

create or replace function public.register_leaderboard_puzzles(p_puzzles jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  if p_puzzles is null or jsonb_typeof(p_puzzles) <> 'array' then
    raise exception 'Expected a puzzle metadata array' using errcode = '22023';
  end if;
  insert into public.leaderboard_puzzles (puzzle_id, puzzle_type, puzzle_day, width, height, size_label, max_score, min_score)
    select puzzle_id, puzzle_type, puzzle_day, width, height, size_label, max_score, min_score
    from jsonb_to_recordset(p_puzzles) as p(puzzle_id text, puzzle_type text, puzzle_day date,
      width integer, height integer, size_label text, max_score integer, min_score integer)
    on conflict (puzzle_id) do update set puzzle_type = excluded.puzzle_type,
      puzzle_day = excluded.puzzle_day, width = excluded.width, height = excluded.height,
      size_label = excluded.size_label, max_score = excluded.max_score, min_score = excluded.min_score;
  get diagnostics affected = row_count;
  return affected;
end; $$;

create or replace function public.submit_enclosure_result(p_puzzle_id text, p_nickname text, p_elapsed_ms bigint, p_score integer, p_attempt_elapsed_ms bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  clean_name text := btrim(p_nickname);
  now_at timestamptz := clock_timestamp();
  allowance leaderboard_private.submission_limits%rowtype;
begin
  if owner_id is null then raise exception 'A player session is required' using errcode = '28000'; end if;
  if clean_name is null or clean_name !~ '^[-A-Za-z0-9_ ]{2,20}$'
    or p_elapsed_ms is null or p_elapsed_ms not between 0 and 9007199254740991
    or p_score is null
    or (p_attempt_elapsed_ms is not null and (p_attempt_elapsed_ms not between 0 and 9007199254740991
      or p_attempt_elapsed_ms > p_elapsed_ms)) then
    raise exception 'Invalid nickname or score' using errcode = '22023';
  end if;
  if not exists (select from public.leaderboard_puzzles where puzzle_id = p_puzzle_id
    and puzzle_type = 'enclosure' and p_score between coalesce(min_score, 1) and max_score
    and puzzle_day <= (now_at at time zone 'Pacific/Kiritimati')::date) then
    raise exception 'Puzzle is not available' using errcode = '22023';
  end if;
  -- Serialize this owner's first writes, duplicate retries and deletions.
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  if exists (select from public.leaderboard_results where user_id = owner_id and puzzle_id = p_puzzle_id) then
    return jsonb_build_object('status', 'existing');
  end if;
  select * into allowance from leaderboard_private.submission_limits where user_id = owner_id;
  if found and allowance.window_start > now_at - interval '1 minute' and allowance.submissions >= 20 then
    raise exception 'Too many new results; retry later' using errcode = 'P0001';
  end if;
  insert into leaderboard_private.submission_limits values (owner_id, now_at, 1)
    on conflict (user_id) do update set
      window_start = case when submission_limits.window_start <= now_at - interval '1 minute'
        then now_at else submission_limits.window_start end,
      submissions = case when submission_limits.window_start <= now_at - interval '1 minute'
        then 1 else submission_limits.submissions + 1 end;
  insert into public.leaderboard_results (user_id, puzzle_id, nickname, elapsed_ms, hints, attempt_elapsed_ms, score)
    values (owner_id, p_puzzle_id, clean_name, p_elapsed_ms, 0, p_attempt_elapsed_ms, p_score);
  return jsonb_build_object('status', 'created');
end;
$$;

revoke all on function public.register_leaderboard_puzzles(jsonb) from public, anon, authenticated;
revoke all on function public.submit_enclosure_result(text, text, bigint, integer, bigint) from public, anon, authenticated;
grant execute on function public.register_leaderboard_puzzles(jsonb) to service_role;
grant execute on function public.submit_enclosure_result(text, text, bigint, integer, bigint) to authenticated;
notify pgrst, 'reload schema';
commit;
