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

-- Weighted entries sit on the schema's v4 sizes with a required signed minimum
-- in -7..1 and an optimum within -7..206. Classic width-8 entries omit
-- min_score and keep their original 1..width*height optimum bounds.
select public.register_leaderboard_puzzles('[
  {"puzzle_id":"2020-03-01-enclosure","puzzle_type":"enclosure","puzzle_day":"2020-03-01","width":12,"height":12,"max_score":70,"min_score":-5},
  {"puzzle_id":"2020-03-02-enclosure","puzzle_type":"enclosure","puzzle_day":"2020-03-02","width":8,"height":8,"max_score":20},
  {"puzzle_id":"2020-03-03-enclosure","puzzle_type":"enclosure","puzzle_day":"2020-03-03","width":16,"height":16,"max_score":206,"min_score":-7},
  {"puzzle_id":"2020-03-05-enclosure","puzzle_type":"enclosure","puzzle_day":"2020-03-05","width":12,"height":12,"max_score":50,"min_score":-7},
  {"puzzle_id":"2020-03-06","puzzle_type":"queens","puzzle_day":"2020-03-06","width":7,"height":7}
]');

set local role authenticated;

-- Signed scores submit within the declared bounds, including both endpoints.
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('1')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-01-enclosure', 'Top', 9000, 70)->>'status' = 'created', 'optimum accepted');
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('2')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-01-enclosure', 'Zero A', 5000, 0)->>'status' = 'created', 'zero accepted');
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('3')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-01-enclosure', 'Negative', 3000, -3)->>'status' = 'created', 'negative accepted');
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('4')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-01-enclosure', 'Floor', 7000, -5)->>'status' = 'created', 'minimum bound accepted');
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('6')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-01-enclosure', 'Zero B', 5000, 0)->>'status' = 'created', 'zero tie accepted');
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('7')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-01-enclosure', 'Zero C', 8000, 0)->>'status' = 'created', 'slower zero accepted');

-- Outside the bounds, unscored, or null submissions are refused.
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('5')::uuid)::text, true);
select pg_temp.rejects('select public.submit_enclosure_result(''2020-03-01-enclosure'', ''Low'', 1, -6)', '22023');
select pg_temp.rejects('select public.submit_enclosure_result(''2020-03-01-enclosure'', ''High'', 1, 71)', '22023');
select pg_temp.rejects('select public.submit_enclosure_result(''2020-03-01-enclosure'', ''Null'', 1, null)', '22023');
select pg_temp.rejects('select public.submit_result(''2020-03-01-enclosure'', ''Unscored'', 1, 0)', '22023');

-- Ranking orders signed scores descending, then time; exact ties share a rank.
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('2')::uuid)::text, true);
do $$ declare board jsonb := public.get_leaderboard('2020-03-01-enclosure'); begin
  perform pg_temp.check_true(board->'entries' = '[
    {"rank":1,"nickname":"Top","elapsed_ms":9000,"hints":0,"score":70,"is_you":false},
    {"rank":2,"nickname":"Zero A","elapsed_ms":5000,"hints":0,"score":0,"is_you":true},
    {"rank":2,"nickname":"Zero B","elapsed_ms":5000,"hints":0,"score":0,"is_you":false},
    {"rank":4,"nickname":"Zero C","elapsed_ms":8000,"hints":0,"score":0,"is_you":false},
    {"rank":5,"nickname":"Negative","elapsed_ms":3000,"hints":0,"score":-3,"is_you":false},
    {"rank":6,"nickname":"Floor","elapsed_ms":7000,"hints":0,"score":-5,"is_you":false}
  ]'::jsonb, 'signed ordering, zero ties, shared ranks');
  perform pg_temp.check_true(board->>'total' = '6', 'signed total');
end $$;

-- A retry never replaces the first ranked score, signed or not.
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('3')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-01-enclosure', 'Changed', 1, 70)->>'status' = 'existing', 'signed retry keeps first result');
select pg_temp.check_true(public.get_leaderboard('2020-03-01-enclosure')->'entries'->4->>'nickname' = 'Negative', 'improvement leaves ranked score');

-- Classic width-8 entries keep the historical bounds: optimum 1..area, minimum one.
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('8')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-02-enclosure', 'Classic Low', 4000, 1)->>'status' = 'created', 'classic minimum accepted');
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('9')::uuid)::text, true);
select pg_temp.rejects('select public.submit_enclosure_result(''2020-03-02-enclosure'', ''Classic Zero'', 1, 0)', '22023');
select pg_temp.rejects('select public.submit_enclosure_result(''2020-03-02-enclosure'', ''Classic Negative'', 1, -3)', '22023');
select pg_temp.rejects('select public.submit_enclosure_result(''2020-03-02-enclosure'', ''Classic High'', 1, 21)', '22023');
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('10')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-02-enclosure', 'Classic Top', 6000, 20)->>'status' = 'created', 'classic optimum accepted');

-- The largest v4 size accepts the schema's signed endpoints, 206 and -7.
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('11')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-03-enclosure', 'Big Top', 9000, 206)->>'status' = 'created', 'schema maximum accepted');
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('12')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-03-enclosure', 'Big Floor', 8000, -7)->>'status' = 'created', 'schema minimum accepted');
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('13')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-03-enclosure', 'Big Mid', 7000, 150)->>'status' = 'created', 'large board mid accepted');
select pg_temp.rejects('select public.submit_enclosure_result(''2020-03-03-enclosure'', ''Big High'', 1, 207)', '22023');
select pg_temp.rejects('select public.submit_enclosure_result(''2020-03-03-enclosure'', ''Big Low'', 1, -8)', '22023');
do $$ declare board jsonb := public.get_leaderboard('2020-03-03-enclosure'); begin
  perform pg_temp.check_true(board->'entries' = '[
    {"rank":1,"nickname":"Big Top","elapsed_ms":9000,"hints":0,"score":206,"is_you":false},
    {"rank":2,"nickname":"Big Mid","elapsed_ms":7000,"hints":0,"score":150,"is_you":true},
    {"rank":3,"nickname":"Big Floor","elapsed_ms":8000,"hints":0,"score":-7,"is_you":false}
  ]'::jsonb, 'large board signed ranking');
end $$;

-- Other games keep unscored submissions and their existing rankings.
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('16')::uuid)::text, true);
select pg_temp.check_true(public.submit_result('2020-03-06', 'Queens', 60000, 2)->>'status' = 'created', 'ordinary submit unchanged');
select pg_temp.check_true(public.get_leaderboard('2020-03-06')->'entries' =
  '[{"rank":1,"nickname":"Queens","elapsed_ms":60000,"hints":2,"is_you":true}]'::jsonb, 'ordinary ranking unchanged');

-- Stored results pin the catalog bounds for later re-registration.
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('14')::uuid)::text, true);
select public.submit_enclosure_result('2020-03-05-enclosure', 'Pinned Low', 5000, -5);
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('15')::uuid)::text, true);
select public.submit_enclosure_result('2020-03-05-enclosure', 'Pinned High', 6000, 50);
reset role;

set local role service_role;

-- Classic width-8 catalog rows keep their original constraints exactly.
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',8,'height',8,'max_score',20,'min_score',-3))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',8,'height',8,'max_score',20,'min_score',1))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',8,'height',8,'max_score',65))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',8,'height',8,'max_score',0))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',8,'height',8))::text), '23514');

-- Weighted sizes require a signed minimum in -7..1 and an optimum in -7..206.
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',12,'height',12,'max_score',50))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',12,'height',12,'max_score',50,'min_score',-8))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',12,'height',12,'max_score',50,'min_score',2))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',12,'height',12,'max_score',207,'min_score',-7))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',12,'height',12,'max_score',-8,'min_score',-7))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',12,'height',12,'max_score',-7,'min_score',1))::text), '23514');

-- No other enclosure size exists in the puzzle schema, and other games stay unscored.
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',9,'height',9,'max_score',20))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-04','width',9,'height',9,'max_score',50,'min_score',-3))::text), '23514');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-04','puzzle_type','queens','puzzle_day','2020-03-04','width',7,'height',7,'min_score',1))::text), '23514');

-- Narrowing bounds that would orphan stored results is refused; identical
-- re-registration is retry-safe and widening within the signed range is allowed.
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-05-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-05','width',12,'height',12,'max_score',50,'min_score',-4))::text), '22023');
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-05-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-05','width',12,'height',12,'max_score',49,'min_score',-7))::text), '22023');
select pg_temp.check_true(public.register_leaderboard_puzzles(jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-05-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-05','width',12,'height',12,'max_score',50,'min_score',-7))) = 1, 'weighted retry safe');
select pg_temp.check_true(public.register_leaderboard_puzzles(jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-05-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-05','width',12,'height',12,'max_score',80,'min_score',-7))) = 1, 'widening preserves results');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('17')::uuid)::text, true);
select pg_temp.check_true(public.submit_enclosure_result('2020-03-05-enclosure', 'Widened High', 4000, 70)->>'status' = 'created', 'widened board accepts higher score');
reset role;

set local role service_role;
select pg_temp.rejects(format('select public.register_leaderboard_puzzles(%L)', jsonb_build_array(jsonb_build_object(
  'puzzle_id','2020-03-05-enclosure','puzzle_type','enclosure','puzzle_day','2020-03-05','width',12,'height',12,'max_score',50,'min_score',-7))::text), '22023');
reset role;

-- Anonymous players read signed boards but cannot submit them.
set local role anon;
select set_config('request.jwt.claims', '{}', true);
select pg_temp.check_true(public.get_leaderboard('2020-03-01-enclosure')->'entries'->0->>'score' = '70', 'anonymous read sees top score');
select pg_temp.check_true((public.get_leaderboard('2020-03-01-enclosure')->'entries'->5->>'score')::int = -5, 'anonymous read sees negative score');
do $$ begin
  begin
    perform public.submit_enclosure_result('2020-03-01-enclosure', 'Anonymous', 1, 0);
    raise exception 'Anonymous role submitted a signed score';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select pg_temp.check_true((select score from public.leaderboard_results where puzzle_id = '2020-03-06') is null, 'ordinary result stays unscored');
select pg_temp.check_true((select min_score from public.leaderboard_puzzles where puzzle_id = '2020-03-02-enclosure') is null, 'classic catalog row keeps null minimum');
select pg_temp.check_true((select min_score from public.leaderboard_puzzles where puzzle_id = '2020-03-01-enclosure') = -5, 'weighted catalog row keeps signed minimum');
select pg_temp.check_true((select min_score from public.leaderboard_puzzles where puzzle_id = '2020-03-06') is null, 'ordinary catalog row has no score bounds');
rollback;
\echo 'Weighted enclosure signed-score contract passed'
