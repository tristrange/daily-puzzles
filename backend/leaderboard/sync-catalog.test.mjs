import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readCatalog, syncCatalog } from './sync-catalog.mjs'

const temporary = []
afterEach(async () => { await Promise.all(temporary.splice(0).map(path => rm(path, { recursive: true, force: true }))) })
async function directory() {
  const path = await mkdtemp(join(tmpdir(), 'puzzle-catalog-'))
  temporary.push(path)
  return path
}
async function fixture() {
  const dir = await directory()
  await writeFile(join(dir, '2026-10-19.json'), JSON.stringify({
    id: '2026-10-19', type: 'queens', seed: 1, generatorVersion: 1,
    board: { size: 2, regions: [0, 0, 1, 1] },
  }))
  return dir
}
const url = 'https://example.supabase.co'
const secretKey = 'sb_secret_private-test-value'

test('includes Horse Enclosure with its optimum', async () => {
  const dir = await fixture()
  await writeFile(join(dir, '2026-11-11-enclosure.json'), JSON.stringify({
    id: '2026-11-11-enclosure', type: 'enclosure', generatorVersion: 1, seed: 0,
    board: { size: 8, water: [], horse: 27, wallBudget: 8, optimalScore: 5 },
  }))
  const entries = await readCatalog(dir)
  assert.equal(entries.length, 2)
  assert.equal(entries.find(entry => entry.puzzle_type === 'enclosure').max_score, 5)
})

test('reads the complete published catalog including enclosure puzzles', async () => {
  const entries = await readCatalog(fileURLToPath(new URL('../../app/public/puzzles/', import.meta.url)))
  assert.ok(entries.length > 0)
  assert.ok(entries.some(entry => entry.puzzle_type === 'enclosure' && entry.max_score > 0))
})

test('rejects invalid enclosure optima', async () => {
  for (const optimalScore of [undefined, null, 0, -1, 1.5, 65]) {
    const dir = await directory()
    const id = '2026-11-11-enclosure'
    await writeFile(join(dir, `${id}.json`), JSON.stringify({id, type:'enclosure', board:{size:8, optimalScore}}))
    await assert.rejects(readCatalog(dir))
  }
})

test('imports weighted generatorVersion 4 enclosure boards with signed score bounds', async () => {
  const dir = await directory()
  const boards = [
    ['2027-01-01', 12, -3, {version:2, tiles:[[16,-5]], portal:[]}],
    ['2027-01-02', 14, 90, {version:2, tiles:[[1,-5],[2,-3]], portal:[]}],
    ['2027-01-03', 12, 61, {version:2, tiles:[[34,5]], portal:[]}],
    ['2027-01-04', 16, 82, {version:2, tiles:[], portal:[36,172]}],
    ['2027-01-05', 15, -7, {version:2, tiles:[[1,-5],[2,-5]], portal:[]}],
    ['2027-01-06', 16, 206, {version:2, tiles:[[3,5],[4,3]], portal:[10,200]}],
  ]
  for (const [day, size, optimalWeightedScore, mechanics] of boards) {
    const id = `${day}-enclosure`
    await writeFile(join(dir, `${id}.json`), JSON.stringify({id, type:'enclosure', generatorVersion:4, seed:0,
      board:{size, water:[], horse:0, wallBudget:10, optimalWeightedScore, mechanics}}))
  }
  assert.deepEqual(await readCatalog(dir), [
    {puzzle_id:'2027-01-01-enclosure', puzzle_type:'enclosure', puzzle_day:'2027-01-01', width:12, height:12, size_label:null, max_score:-3, min_score:-3},
    {puzzle_id:'2027-01-02-enclosure', puzzle_type:'enclosure', puzzle_day:'2027-01-02', width:14, height:14, size_label:null, max_score:90, min_score:-5},
    {puzzle_id:'2027-01-03-enclosure', puzzle_type:'enclosure', puzzle_day:'2027-01-03', width:12, height:12, size_label:null, max_score:61, min_score:1},
    {puzzle_id:'2027-01-04-enclosure', puzzle_type:'enclosure', puzzle_day:'2027-01-04', width:16, height:16, size_label:null, max_score:82, min_score:1},
    {puzzle_id:'2027-01-05-enclosure', puzzle_type:'enclosure', puzzle_day:'2027-01-05', width:15, height:15, size_label:null, max_score:-7, min_score:-7},
    {puzzle_id:'2027-01-06-enclosure', puzzle_type:'enclosure', puzzle_day:'2027-01-06', width:16, height:16, size_label:null, max_score:206, min_score:1},
  ])
})

test('rejects invalid weighted enclosure metadata', async () => {
  const id = '2027-01-01-enclosure'
  const base = {size:12, water:[], horse:0, wallBudget:10, optimalWeightedScore:50,
    mechanics:{version:2, tiles:[[16,-5]], portal:[]}}
  const cases = [
    {...base, optimalWeightedScore:undefined}, {...base, optimalWeightedScore:null},
    {...base, optimalWeightedScore:-4}, {...base, optimalWeightedScore:-8}, {...base, optimalWeightedScore:207}, {...base, optimalWeightedScore:1.5},
    {...base, size:8}, {...base, size:13},
    {...base, mechanics:undefined}, {...base, mechanics:{...base.mechanics, version:1}},
    {...base, mechanics:{...base.mechanics, tiles:[[1,-5],[2,-3],[3,5]]}},
    {...base, mechanics:{...base.mechanics, tiles:[[16,4]]}}, {...base, mechanics:{...base.mechanics, tiles:[[16,-4]]}},
    {...base, mechanics:{...base.mechanics, tiles:[[-1,-5]]}}, {...base, mechanics:{...base.mechanics, tiles:[[144,-5]]}},
    {...base, mechanics:{...base.mechanics, tiles:[[16]]}}, {...base, mechanics:{...base.mechanics, tiles:['x']}},
    {...base, mechanics:{...base.mechanics, portal:[5]}}, {...base, mechanics:{...base.mechanics, portal:[1,2,3]}},
    {...base, mechanics:{...base.mechanics, portal:[36,172]}},
    {...base, optimalScore:50},
  ]
  for (const board of cases) {
    const dir = await directory()
    await writeFile(join(dir, `${id}.json`), JSON.stringify({id, type:'enclosure', generatorVersion:4, seed:0, board}))
    await assert.rejects(readCatalog(dir))
  }
})

test('preserves classic enclosure checks and rejects unknown generator versions', async () => {
  const id = '2026-11-11-enclosure'
  const dir = await directory()
  await writeFile(join(dir, `${id}.json`), JSON.stringify({id, type:'enclosure', generatorVersion:1, seed:0,
    board:{size:8, water:[], horse:27, wallBudget:8, optimalScore:5}}))
  const entries = await readCatalog(dir)
  assert.equal(entries[0].max_score, 5)
  assert.equal('min_score' in entries[0], false)
  for (const generatorVersion of [2, 3, 5, null]) {
    const rejected = await directory()
    await writeFile(join(rejected, `${id}.json`), JSON.stringify({id, type:'enclosure', generatorVersion, seed:0,
      board:{size:8, water:[], horse:27, wallBudget:8, optimalScore:5}}))
    await assert.rejects(readCatalog(rejected))
  }
  for (const optimalScore of [0, 65]) {
    const rejected = await directory()
    await writeFile(join(rejected, `${id}.json`), JSON.stringify({id, type:'enclosure', generatorVersion:1, seed:0,
      board:{size:8, water:[], horse:27, wallBudget:8, optimalScore}}))
    await assert.rejects(readCatalog(rejected))
  }
  for (const size of [7, 12, 16]) {
    const rejected = await directory()
    await writeFile(join(rejected, `${id}.json`), JSON.stringify({id, type:'enclosure', generatorVersion:1, seed:0,
      board:{size, water:[], horse:27, wallBudget:8, optimalScore:5}}))
    await assert.rejects(readCatalog(rejected))
  }
})

test('sends signed bounds for weighted boards and plain optima for classic boards', async () => {
  const dir = await fixture()
  await writeFile(join(dir, '2026-11-11-enclosure.json'), JSON.stringify({
    id:'2026-11-11-enclosure', type:'enclosure', generatorVersion:1, seed:0,
    board:{size:8, water:[], horse:27, wallBudget:8, optimalScore:5}}))
  await writeFile(join(dir, '2027-01-01-enclosure.json'), JSON.stringify({
    id:'2027-01-01-enclosure', type:'enclosure', generatorVersion:4, seed:0,
    board:{size:12, water:[], horse:0, wallBudget:10, optimalWeightedScore:-3,
      mechanics:{version:2, tiles:[[16,-5]], portal:[]}}}))
  const batches = []
  const count = await syncCatalog({url, secretKey, directory:dir, fetcher:async (_target, options) => {
    const puzzles = JSON.parse(options.body).p_puzzles
    batches.push(puzzles)
    return new Response(JSON.stringify(puzzles.length), {status:200})
  }})
  assert.equal(count, 3)
  assert.deepEqual(batches.map(batch => batch.map(puzzle => puzzle.puzzle_id)),
    [['2026-10-19'], ['2026-11-11-enclosure', '2027-01-01-enclosure']])
  const [classic, weighted] = batches[1]
  assert.equal(classic.max_score, 5)
  assert.equal('min_score' in classic, false)
  assert.equal(weighted.max_score, -3)
  assert.equal(weighted.min_score, -3)
})

test('still rejects enclosure ID/type mismatches and invalid calendar days', async () => {
  for (const [id, type] of [
    ['2026-11-11-enclosure', 'queens'], ['2026-11-11', 'enclosure'],
    ['2026-02-30-enclosure', 'enclosure'],
  ]) {
    const dir = await fixture()
    await writeFile(join(dir, `${id}.json`), JSON.stringify({ id, type, board: { size: 8 } }))
    await assert.rejects(readCatalog(dir))
  }
})

test('reads three Sudoku levels as separate 9x9 boards with level labels', async () => {
  const dir = await directory()
  for (const level of ['easy', 'medium', 'hard']) {
    const id = `2026-10-21-sudoku-${level}`
    await writeFile(join(dir, `${id}.json`), JSON.stringify({
      id, type:'sudoku', generatorVersion:1, board:{size:9, level, givens:Array(81).fill(0)},
    }))
  }
  assert.deepEqual(await readCatalog(dir), ['easy', 'hard', 'medium'].map(level => ({
    puzzle_id:`2026-10-21-sudoku-${level}`, puzzle_type:'sudoku', puzzle_day:'2026-10-21',
    width:9, height:9, size_label:level[0].toUpperCase() + level.slice(1),
  })))
})

test('rejects Sudoku metadata with a mismatched level, invalid dimensions or unsized ID', async () => {
  for (const [suffix, board] of [
    ['-sudoku', {size:9, level:'easy'}],
    ['-sudoku-easy', {size:9, level:'medium'}],
    ['-sudoku-hard', {size:9, level:'expert'}],
    ['-sudoku-easy', {size:8, level:'easy'}],
    ['-sudoku-easy', {width:9, height:9, level:'easy'}],
  ]) {
    const dir = await directory()
    const id = `2026-10-21${suffix}`
    await writeFile(join(dir, `${id}.json`), JSON.stringify({id, type:'sudoku', board}))
    await assert.rejects(readCatalog(dir))
  }
})

test('reads only metadata for all six games, named sizes and original Tracks', async () => {
  const dir = await directory()
  for (const id of ['2026-10-19', '2026-10-19-star', '2026-10-19-words', '2026-10-19-trio',
    '2026-10-19-tracks-small', '2026-10-19-tracks-medium', '2026-10-19-tracks-large', '2026-10-13-tracks']) {
    await cp(new URL(`../../app/public/puzzles/${id}.json`, import.meta.url), join(dir, `${id}.json`))
  }
  await writeFile(join(dir, '2026-10-19-tents.json'), JSON.stringify({
    id:'2026-10-19-tents', type:'tents', board:{size:10, trees:[0], rowCounts:[1], colCounts:[1]},
  }))
  assert.deepEqual(await readCatalog(dir), [
    { puzzle_id:'2026-10-13-tracks', puzzle_type:'train-tracks', puzzle_day:'2026-10-13', width:7,height:7,size_label:null },
    { puzzle_id:'2026-10-19-star', puzzle_type:'star-battle', puzzle_day:'2026-10-19', width:9,height:9,size_label:null },
    { puzzle_id:'2026-10-19-tents', puzzle_type:'tents', puzzle_day:'2026-10-19', width:10,height:10,size_label:null },
    { puzzle_id:'2026-10-19-tracks-large', puzzle_type:'train-tracks', puzzle_day:'2026-10-19', width:12,height:12,size_label:'Large' },
    { puzzle_id:'2026-10-19-tracks-medium', puzzle_type:'train-tracks', puzzle_day:'2026-10-19', width:10,height:10,size_label:'Medium' },
    { puzzle_id:'2026-10-19-tracks-small', puzzle_type:'train-tracks', puzzle_day:'2026-10-19', width:8,height:8,size_label:'Small' },
    { puzzle_id:'2026-10-19-trio', puzzle_type:'trio', puzzle_day:'2026-10-19', width:9,height:9,size_label:null },
    { puzzle_id:'2026-10-19-words', puzzle_type:'word-paths', puzzle_day:'2026-10-19', width:5,height:5,size_label:null },
    { puzzle_id:'2026-10-19', puzzle_type:'queens', puzzle_day:'2026-10-19', width:7,height:7,size_label:null },
  ])
})

test('rejects corrupt or foreign metadata before making any request', async () => {
  for (const raw of ['{', {id:'2026-02-30',type:'queens',board:{size:7}},
    {id:'2026-10-19-star',type:'queens',board:{size:7}},
    {id:'2026-10-19-tents',type:'trio',board:{size:10}},
    {id:'2026-10-19-trio',type:'tents',board:{size:10}},
    {id:'2026-10-21-sudoku-easy',type:'queens',board:{size:9}},
    {id:'2026-10-21',type:'sudoku',board:{size:9,level:'easy'}},
    {id:'2026-10-19-tents',type:'tents',board:{width:10,height:10}},
    {id:'2026-10-19',type:'unknown',board:{size:7}},
    {id:'2026-10-19',type:'queens',board:{size:0}},
    {id:'2026-10-19',type:'queens',board:{size:1.5}},
    {id:'2026-10-19',type:'queens',board:{size:17}},
    {id:'2026-10-19',type:'word-paths',board:{width:5,height:5}}, null]) {
    const dir = await directory()
    const name = raw !== null && typeof raw === 'object' ? `${raw.id}.json` : '2026-10-19.json'
    await writeFile(join(dir, name), typeof raw === 'string' ? raw : JSON.stringify(raw))
    let requested = false
    await assert.rejects(syncCatalog({url,secretKey,directory:dir,fetcher:async () => {requested=true}}))
    assert.equal(requested, false)
  }
  await assert.rejects(readCatalog(await directory()))
  const mismatched = await fixture()
  await cp(join(mismatched, '2026-10-19.json'), join(mismatched, '2026-10-18.json'))
  await assert.rejects(readCatalog(mismatched))
})

test('imports an exact metadata batch with a server apikey and no redirects', async () => {
  const dir = await fixture()
  const count = await syncCatalog({url,secretKey,directory:dir,fetcher:async (target, options) => {
    assert.equal(target, `${url}/rest/v1/rpc/register_leaderboard_puzzles`)
    assert.equal(options.method, 'POST')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.apikey, secretKey)
    assert.equal(options.headers.Authorization, undefined)
    assert.deepEqual(JSON.parse(options.body), {p_puzzles:[{
      puzzle_id:'2026-10-19',puzzle_type:'queens',puzzle_day:'2026-10-19',width:2,height:2,size_label:null,
    }]})
    return new Response('1', {status:200})
  }})
  assert.equal(count, 1)
})

test('registers ordinary puzzles before an unavailable enclosure schema', async () => {
  const dir = await fixture()
  const id = '2026-11-11-enclosure'
  await writeFile(join(dir, `${id}.json`), JSON.stringify({id, type:'enclosure', board:{size:8, optimalScore:5}}))
  const batches = []
  await assert.rejects(syncCatalog({url, secretKey, directory:dir, fetcher:async (_target, options) => {
    const puzzles = JSON.parse(options.body).p_puzzles
    batches.push(puzzles)
    return puzzles[0].puzzle_type === 'enclosure' ? new Response('', {status:400}) : new Response('1', {status:200})
  }}), /enclosure/i)
  assert.equal(batches.length, 2)
  assert.equal(batches[0][0].puzzle_type, 'queens')
  assert.equal(batches[1][0].puzzle_type, 'enclosure')
})

test('returns the total after each mixed catalog batch is confirmed', async () => {
  const dir = await fixture()
  const id = '2026-11-11-enclosure'
  await writeFile(join(dir, `${id}.json`), JSON.stringify({id, type:'enclosure', board:{size:8, optimalScore:5}}))
  const types = []
  const count = await syncCatalog({url, secretKey, directory:dir, fetcher:async (_target, options) => {
    const puzzles = JSON.parse(options.body).p_puzzles
    types.push(puzzles.map(puzzle => puzzle.puzzle_type))
    return new Response(JSON.stringify(puzzles.length), {status:200})
  }})
  assert.deepEqual(types, [['queens'], ['enclosure']])
  assert.equal(count, 2)
})

test('rejects unsafe configuration and redacts provider/network error text', async () => {
  const dir = await fixture()
  for (const badUrl of [undefined,'http://example.supabase.co','https://example.com',`https://${secretKey}@example.supabase.co`]) {
    await assert.rejects(syncCatalog({url:badUrl,secretKey,directory:dir}))
  }
  await assert.rejects(syncCatalog({url,secretKey:undefined,directory:dir}))
  for (const fetcher of [
    async () => new Response(secretKey,{status:403}),
    async () => new Response(secretKey,{status:200}),
    async () => new Response('0',{status:200}),
    async () => { throw Error(secretKey) },
  ]) {
    await assert.rejects(syncCatalog({url,secretKey,directory:dir,fetcher}), error => {
      assert.equal(String(error).includes(secretKey), false)
      return true
    })
  }
})

test('CLI configuration failures never print a supplied secret', () => {
  const result = spawnSync(process.execPath, [new URL('./sync-catalog.mjs', import.meta.url).pathname], {
    encoding:'utf8', env:{...process.env,SUPABASE_URL:'',SUPABASE_SECRET_KEY:secretKey},
  })
  assert.notEqual(result.status, 0)
  assert.equal((result.stdout + result.stderr).includes(secretKey), false)
})

test('imports Nurikabe as separate 7x7 metadata and rejects a mismatched size or suffix', async () => {
  const dir = await directory()
  const id = '2026-10-25-nurikabe'
  const file = join(dir, `${id}.json`)
  const raw = { id, type: 'nurikabe', seed: 0, generatorVersion: 1, board: {size: 7, clues: Array(49).fill(0)} }
  await writeFile(file, JSON.stringify(raw))
  assert.deepEqual(await readCatalog(dir), [{ puzzle_id:id, puzzle_type:'nurikabe', puzzle_day:'2026-10-25', width:7, height:7, size_label:null }])
  await writeFile(file, JSON.stringify({ ...raw, board: { ...raw.board, size: 8 } }))
  await assert.rejects(readCatalog(dir))
  await writeFile(file, JSON.stringify({ ...raw, type: 'tents' }))
  await assert.rejects(readCatalog(dir))
})

test('imports all Killer Sudoku levels separately and rejects incorrect metadata', async () => {
  const dir = await directory()
  for (const level of ['easy', 'medium', 'hard']) {
    const id = `2026-10-27-killer-sudoku-${level}`
    await cp(new URL(`../../app/public/puzzles/${id}.json`, import.meta.url), join(dir, `${id}.json`))
  }
  assert.deepEqual(await readCatalog(dir), ['easy', 'hard', 'medium'].map(level => ({
    puzzle_id:`2026-10-27-killer-sudoku-${level}`, puzzle_type:'killer-sudoku', puzzle_day:'2026-10-27',
    width:9, height:9, size_label:level[0].toUpperCase() + level.slice(1),
  })))
  const id = '2026-10-27-killer-sudoku-easy'
  await writeFile(join(dir, `${id}.json`), JSON.stringify({id, type:'killer-sudoku', board:{size:9, level:'hard'}}))
  await assert.rejects(readCatalog(dir))
})

test('imports Galaxies as 7x7 or 9x9 metadata with null label and rejects incorrect geometry', async () => {
  const dir = await directory()
  for (const [day, size] of [['2026-09-26', 7], ['2026-09-27', 9]]) {
    const id = `${day}-galaxies`
    await writeFile(join(dir, `${id}.json`), JSON.stringify({
      id, type:'galaxies', seed:0, generatorVersion:1,
      board:{size, centres:[[1,1],[3,3]]},
    }))
  }
  assert.deepEqual(await readCatalog(dir), [
    { puzzle_id:'2026-09-26-galaxies', puzzle_type:'galaxies', puzzle_day:'2026-09-26', width:7, height:7, size_label:null },
    { puzzle_id:'2026-09-27-galaxies', puzzle_type:'galaxies', puzzle_day:'2026-09-27', width:9, height:9, size_label:null },
  ])
  for (const board of [{size:8, centres:[[1,1]]}, {size:7}, {size:7, centres:'nope'}]) {
    const rejected = await directory()
    const id = '2026-09-26-galaxies'
    await writeFile(join(rejected, `${id}.json`), JSON.stringify({id, type:'galaxies', board}))
    await assert.rejects(readCatalog(rejected))
  }
  const mismatched = await directory()
  await writeFile(join(mismatched, '2026-09-26-galaxies.json'), JSON.stringify({
    id:'2026-09-26-galaxies', type:'nurikabe', board:{size:7, centres:[[1,1]]},
  }))
  await assert.rejects(readCatalog(mismatched))
})
