begin;
create function pg_temp.check_true(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Failed: %', label; end if; end;
$$;
create function pg_temp.rejects(command text, expected_state text) returns void language plpgsql as $$
begin
  begin execute command;
  exception when others then
    if sqlstate = expected_state then return; end if;
    raise exception 'Wrong error for %: % %', command, sqlstate, sqlerrm;
  end;
  raise exception 'Unexpectedly allowed: %', command;
end;
$$;

set local role service_role;
-- Both 7x7 and 9x9 Galaxies boards register with null size_label and no scores.
select public.register_leaderboard_puzzles(jsonb_build_array(
  jsonb_build_object('puzzle_id', current_date::text || '-galaxies', 'puzzle_type', 'galaxies',
    'puzzle_day', current_date::text, 'width', 7, 'height', 7),
  jsonb_build_object('puzzle_id', (current_date + 1)::text || '-galaxies', 'puzzle_type', 'galaxies',
    'puzzle_day', (current_date + 1)::text, 'width', 9, 'height', 9)));
do $$ declare candidate jsonb; family text; suffix text; width integer; height integer; label text; begin
  for family, suffix, width, height, label in select * from (values
    ('galaxies', '-nurikabe', 7, 7, null), ('nurikabe', '-galaxies', 7, 7, null),
    ('galaxies', '-galaxies', 8, 8, null), ('galaxies', '-galaxies', 7, 9, null),
    ('galaxies', '-galaxies', 9, 7, null), ('galaxies', '-galaxies', 7, 7, 'Medium'),
    ('galaxies', '-galaxies', 5, 5, null), ('galaxies', '', 7, 7, null))
  loop
    candidate := jsonb_build_array(jsonb_build_object('puzzle_id', current_date::text || suffix,
      'puzzle_type', family, 'puzzle_day', current_date::text,
      'width', width, 'height', height, 'size_label', label));
    perform pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', candidate::text), '23514');
  end loop;
end $$;
reset role;
set local role anon;
select pg_temp.rejects('select public.register_leaderboard_puzzles(''[]'')', '42501');
select pg_temp.rejects('select * from public.leaderboard_puzzles', '42501');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('39')::uuid)::text, true);
select public.submit_result(current_date::text || '-galaxies', 'Galaxies Player', 50000, 0, 12000);
select pg_temp.check_true((select (public.get_leaderboard(current_date::text || '-galaxies')->'entries'->0->>'elapsed_ms')::bigint = 50000), 'Galaxies has its own ranked result');
reset role;
select pg_temp.check_true((select score is null from public.leaderboard_results
  where puzzle_id = current_date::text || '-galaxies' and nickname = 'Galaxies Player'), 'Galaxies result carries no score');
select pg_temp.check_true((select attempt_elapsed_ms = 12000 from public.leaderboard_results
  where puzzle_id = current_date::text || '-galaxies' and nickname = 'Galaxies Player'), 'Galaxies retains attempt metadata');
select pg_temp.check_true((select max_score is null and min_score is null and size_label is null from public.leaderboard_puzzles
  where puzzle_id = current_date::text || '-galaxies'), 'Galaxies catalog row has null score fields and size label');
rollback;
\echo 'Galaxies catalog and score contract passed'
