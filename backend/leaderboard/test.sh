#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
test_container="daily-puzzles-leaderboard-test-$$"
cleanup() { docker rm -f "$test_container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run --rm -d --name "$test_container" -e POSTGRES_PASSWORD=disposable-test-only postgres:17 >/dev/null
for attempt in {1..30}; do
  if docker exec "$test_container" pg_isready -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
sql() { docker exec -i "$test_container" psql -X -q -v ON_ERROR_STOP=1 -U postgres "$@"; }
sql < tests/auth-fixture.sql
sql < migrations/001_leaderboards.sql
sql -c 'create database leaderboard_upgrade template postgres'
sql < migrations/002_tents.sql
sql < migrations/003_sudoku.sql
sql < migrations/20261025113819_reset_attempt_time.sql
sql < migrations/20261025225242_daily_nurikabe.sql
sql < migrations/20261027120000_daily_killer_sudoku.sql
sql < migrations/20261111162829_enclosure_score.sql
sql < migrations/20261225120000_enclosure_signed_score.sql
sql < migrations/20261227120000_daily_galaxies.sql
sql < tests/enclosure-contract.sql
sql < tests/enclosure-weighted-contract.sql
sql < tests/nurikabe-contract.sql
sql < tests/killer-contract.sql
sql < tests/galaxies-contract.sql
sql < tests/contract.sql
sql < tests/attempt-contract.sql

# Preserve live-style data and security state while upgrading, then retry 002.
sql -d leaderboard_upgrade < tests/upgrade-before.sql
sql -d leaderboard_upgrade < tests/upgrade-snapshot.sql
sql -d leaderboard_upgrade < migrations/002_tents.sql
sql -d leaderboard_upgrade < tests/upgrade-after.sql
sql -d leaderboard_upgrade <<'SQL'
select public.register_leaderboard_puzzles('[{"puzzle_id":"2020-01-01-tents","puzzle_type":"tents","puzzle_day":"2020-01-01","width":10,"height":10}]');
begin;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('39')::uuid)::text, true);
select public.submit_result('2020-01-01-tents', 'Existing Tents', 12345, 0);
commit;
SQL
sql -d leaderboard_upgrade < migrations/002_tents.sql
sql -d leaderboard_upgrade <<'SQL'
do $$ begin
  if (select count(*) from public.leaderboard_results r join public.leaderboard_puzzles p using (puzzle_id)
    where r.puzzle_id = '2020-01-01-tents' and nickname = 'Existing Tents' and elapsed_ms = 12345
    and hints = 0 and puzzle_type = 'tents' and width = 10 and height = 10) <> 1
  then raise exception 'Repeated migration did not preserve existing Tents data'; end if;
end $$;
SQL

# Upgrade all six existing families, then retry after storing a Sudoku result.
sql -d leaderboard_upgrade < tests/upgrade-snapshot.sql
sql -d leaderboard_upgrade < migrations/003_sudoku.sql
sql -d leaderboard_upgrade < tests/upgrade-after.sql
sql -d leaderboard_upgrade <<'SQL'
select public.register_leaderboard_puzzles('[{"puzzle_id":"2020-01-01-sudoku-easy","puzzle_type":"sudoku","puzzle_day":"2020-01-01","width":9,"height":9,"size_label":"Easy"}]');
begin;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('39')::uuid)::text, true);
select public.submit_result('2020-01-01-sudoku-easy', 'Existing Sudoku', 54321, 1);
commit;
SQL
sql -d leaderboard_upgrade < tests/upgrade-snapshot.sql
sql -d leaderboard_upgrade < migrations/003_sudoku.sql
sql -d leaderboard_upgrade < tests/upgrade-after.sql
sql -d leaderboard_upgrade <<'SQL'
do $$ begin
  if (select count(*) from public.leaderboard_results r join public.leaderboard_puzzles p using (puzzle_id)
    where r.puzzle_id = '2020-01-01-sudoku-easy' and nickname = 'Existing Sudoku' and elapsed_ms = 54321
    and hints = 1 and puzzle_type = 'sudoku' and width = 9 and height = 9 and size_label = 'Easy') <> 1
  then raise exception 'Repeated migration did not preserve existing Sudoku data'; end if;
end $$;
SQL
sql -d leaderboard_upgrade < tests/attempt-upgrade-before.sql
sql -d leaderboard_upgrade < migrations/20261025113819_reset_attempt_time.sql
sql -d leaderboard_upgrade < tests/attempt-upgrade-after.sql
sql -d leaderboard_upgrade < tests/contract.sql
sql -d leaderboard_upgrade < tests/attempt-contract.sql
sql -d leaderboard_upgrade <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('38')::uuid)::text, true);
select public.submit_result('2020-01-01-sudoku-easy', 'Reset Sudoku', 54321, 1, 1234);
commit;
SQL
sql -d leaderboard_upgrade < tests/attempt-upgrade-before.sql
sql -d leaderboard_upgrade < migrations/20261025113819_reset_attempt_time.sql
sql -d leaderboard_upgrade < tests/attempt-upgrade-after.sql
sql -d leaderboard_upgrade <<'SQL'
do $$ begin
  if (select attempt_elapsed_ms from public.leaderboard_results where nickname = 'Reset Sudoku') is distinct from 1234::bigint
  then raise exception 'Repeated migration changed known attempt metadata'; end if;
end $$;
SQL
sql -d leaderboard_upgrade < tests/contract.sql
sql -d leaderboard_upgrade < tests/attempt-contract.sql

sql -d leaderboard_upgrade < tests/upgrade-snapshot.sql
sql -d leaderboard_upgrade < migrations/20261025225242_daily_nurikabe.sql
sql -d leaderboard_upgrade < tests/upgrade-after.sql
sql -d leaderboard_upgrade < tests/nurikabe-contract.sql
sql -d leaderboard_upgrade <<'SQL'
select public.register_leaderboard_puzzles('[{"puzzle_id":"2020-01-01-nurikabe","puzzle_type":"nurikabe","puzzle_day":"2020-01-01","width":7,"height":7}]');
begin;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('39')::uuid)::text, true);
select public.submit_result('2020-01-01-nurikabe', 'Existing Nurikabe', 65432, 0, 12345);
commit;
SQL
sql -d leaderboard_upgrade < tests/upgrade-snapshot.sql
sql -d leaderboard_upgrade < migrations/20261025225242_daily_nurikabe.sql
sql -d leaderboard_upgrade < tests/upgrade-after.sql
sql -d leaderboard_upgrade < tests/nurikabe-contract.sql

# Killer Sudoku migration is additive and safe to retry with existing scores.
sql -d leaderboard_upgrade < tests/upgrade-snapshot.sql
sql -d leaderboard_upgrade < migrations/20261027120000_daily_killer_sudoku.sql
sql -d leaderboard_upgrade < tests/upgrade-after.sql
sql -d leaderboard_upgrade < tests/killer-contract.sql
sql -d leaderboard_upgrade < tests/upgrade-snapshot.sql
sql -d leaderboard_upgrade < migrations/20261027120000_daily_killer_sudoku.sql
sql -d leaderboard_upgrade < tests/upgrade-after.sql

# Upgrade populated legacy data, retry the migration, and exercise scored results.
sql -d leaderboard_upgrade < migrations/20261111162829_enclosure_score.sql
sql -d leaderboard_upgrade < tests/enclosure-contract.sql
sql -d leaderboard_upgrade <<'SQL'
select public.register_leaderboard_puzzles('[{"puzzle_id":"2020-01-02-enclosure","puzzle_type":"enclosure","puzzle_day":"2020-01-02","width":8,"height":8,"max_score":20}]');
begin;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('37')::uuid)::text, true);
select public.submit_enclosure_result('2020-01-02-enclosure', 'Existing Enclosure', 12345, 12, 1000);
commit;
SQL
sql -d leaderboard_upgrade < migrations/20261111162829_enclosure_score.sql
sql -d leaderboard_upgrade < tests/enclosure-contract.sql

sql -d leaderboard_upgrade <<'SQL'
do $$ begin
  if not exists (select from public.leaderboard_results where nickname = 'Existing Sudoku' and score is null and elapsed_ms = 54321)
    or not exists (select from public.leaderboard_results where nickname = 'Existing Nurikabe' and score is null and attempt_elapsed_ms = 12345)
    or not exists (select from public.leaderboard_results where nickname = 'Existing Enclosure' and score = 12 and attempt_elapsed_ms = 1000)
  then raise exception 'Migration changed legacy results'; end if;
end $$;
SQL

# Signed enclosure migration accepts weighted bounds, preserves legacy data, and retries.
sql -d leaderboard_upgrade < migrations/20261225120000_enclosure_signed_score.sql
sql -d leaderboard_upgrade < tests/enclosure-contract.sql
sql -d leaderboard_upgrade < tests/enclosure-weighted-contract.sql
sql -d leaderboard_upgrade <<'SQL'
select public.register_leaderboard_puzzles('[{"puzzle_id":"2020-01-03-enclosure","puzzle_type":"enclosure","puzzle_day":"2020-01-03","width":16,"height":16,"max_score":206,"min_score":-7}]');
begin;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('36')::uuid)::text, true);
select public.submit_enclosure_result('2020-01-03-enclosure', 'Signed Enclosure', 12345, -7, 1000);
commit;
SQL
sql -d leaderboard_upgrade < migrations/20261225120000_enclosure_signed_score.sql
sql -d leaderboard_upgrade < tests/enclosure-contract.sql
sql -d leaderboard_upgrade < tests/enclosure-weighted-contract.sql
sql -d leaderboard_upgrade <<'SQL'
do $$ begin
  if not exists (select from public.leaderboard_results where nickname = 'Existing Player' and score is null and elapsed_ms = 43210)
    or not exists (select from public.leaderboard_results where nickname = 'Existing Tents' and score is null and elapsed_ms = 12345)
    or not exists (select from public.leaderboard_results where nickname = 'Existing Sudoku' and score is null and elapsed_ms = 54321)
    or not exists (select from public.leaderboard_results where nickname = 'Existing Nurikabe' and score is null and attempt_elapsed_ms = 12345)
    or not exists (select from public.leaderboard_results where nickname = 'Existing Enclosure' and score = 12 and attempt_elapsed_ms = 1000)
    or not exists (select from public.leaderboard_results where nickname = 'Signed Enclosure' and score = -7 and attempt_elapsed_ms = 1000)
  then raise exception 'Migration changed legacy results'; end if;
  if exists (select from public.leaderboard_results r join public.leaderboard_puzzles p using (puzzle_id)
    where p.puzzle_type <> 'enclosure' and r.score is not null)
  then raise exception 'Migration scored a non-enclosure result'; end if;
  if (select min_score from public.leaderboard_puzzles where puzzle_id = '2020-01-02-enclosure') is not null
  then raise exception 'Migration changed classic enclosure bounds'; end if;
  if (public.get_leaderboard('2020-01-03-enclosure')->'entries'->0->>'score')::int <> -7
    or (public.get_leaderboard('2020-01-03-enclosure')->'entries'->0->>'rank')::int <> 1
  then raise exception 'Signed result missing from ranking'; end if;
end $$;
SQL

# Separate connections race for one first result; either may win, never both.
sql <<'SQL'
select public.register_leaderboard_puzzles(jsonb_build_array(jsonb_build_object(
  'puzzle_id', current_date::text, 'puzzle_type', 'queens', 'puzzle_day', current_date::text,
  'width', 7, 'height', 7, 'size_label', null)));
SQL
race() {
  sql <<SQL
begin;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('1')::uuid)::text, true);
select public.submit_result(current_date::text, 'Race', $1, 0);
select pg_sleep(0.2);
commit;
SQL
}
race 1000 >/dev/null & first=$!
race 2000 >/dev/null & second=$!
wait "$first"
wait "$second"
sql <<'SQL'
do $$ begin
  if (select count(*) from public.leaderboard_results) <> 1
    or (select elapsed_ms from public.leaderboard_results) not in (1000, 2000)
  then raise exception 'Concurrent first results were not retained safely'; end if;
end $$;
SQL
echo 'Leaderboard concurrent submissions passed'

# Race two area submissions using the same player and puzzle.
sql <<'SQL'
select public.register_leaderboard_puzzles('[{"puzzle_id":"2020-01-01-enclosure","puzzle_type":"enclosure","puzzle_day":"2020-01-01","width":8,"height":8,"max_score":20}]');
SQL
race_enclosure() {
  sql <<SQL
begin;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('2')::uuid)::text, true);
select public.submit_enclosure_result('2020-01-01-enclosure', 'Race', $1, $2);
select pg_sleep(0.2);
commit;
SQL
}
race_enclosure 1000 10 >/dev/null & first=$!
race_enclosure 2000 20 >/dev/null & second=$!
wait "$first"
wait "$second"
sql <<'SQL'
do $$ begin
  if (select count(*) from public.leaderboard_results where puzzle_id = '2020-01-01-enclosure') <> 1
    or not exists (select from public.leaderboard_results where puzzle_id = '2020-01-01-enclosure'
      and (elapsed_ms, score) in ((1000, 10), (2000, 20)))
  then raise exception 'Concurrent scored results were not retained safely'; end if;
end $$;
SQL
echo 'Enclosure concurrent submissions passed'

# Galaxies migration is additive and safe to retry with existing data.
sql -d leaderboard_upgrade < tests/upgrade-snapshot.sql
sql -d leaderboard_upgrade < migrations/20261227120000_daily_galaxies.sql
sql -d leaderboard_upgrade < tests/upgrade-after.sql
sql -d leaderboard_upgrade < tests/galaxies-contract.sql
sql -d leaderboard_upgrade <<'SQL'
select public.register_leaderboard_puzzles('[{"puzzle_id":"2020-01-01-galaxies","puzzle_type":"galaxies","puzzle_day":"2020-01-01","width":7,"height":7}]');
begin;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', md5('35')::uuid)::text, true);
select public.submit_result('2020-01-01-galaxies', 'Existing Galaxies', 12345, 0);
commit;
SQL
sql -d leaderboard_upgrade < tests/upgrade-snapshot.sql
sql -d leaderboard_upgrade < migrations/20261227120000_daily_galaxies.sql
sql -d leaderboard_upgrade < tests/upgrade-after.sql
sql -d leaderboard_upgrade < tests/galaxies-contract.sql
sql -d leaderboard_upgrade <<'SQL'
do $$ begin
  if (select count(*) from public.leaderboard_results r join public.leaderboard_puzzles p using (puzzle_id)
    where r.puzzle_id = '2020-01-01-galaxies' and nickname = 'Existing Galaxies' and elapsed_ms = 12345
    and hints = 0 and puzzle_type = 'galaxies' and width = 7 and height = 7
    and size_label is null and max_score is null and min_score is null) <> 1
  then raise exception 'Repeated migration did not preserve existing Galaxies data'; end if;
end $$;
SQL
echo 'Galaxies migration retry passed'
