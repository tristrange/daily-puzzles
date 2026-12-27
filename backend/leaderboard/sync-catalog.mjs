/** Trusted deployment imports only metadata, never solved grids or credentials. */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export async function readCatalog(directory) {
  const entries = []
  try {
    const files = (await readdir(directory, {withFileTypes:true}))
      .filter(file => file.isFile() && file.name.endsWith('.json')).map(file => file.name).sort()
    for (const name of files) {
      const raw = JSON.parse(await readFile(join(directory, name), 'utf8'))
      if (typeof raw?.id !== 'string' || name !== `${raw.id}.json`
        || !/^\d{4}-\d{2}-\d{2}(?:-star|-tracks(?:-small|-medium|-large)?|-words|-trio|-tents|-nurikabe|-enclosure|-galaxies|-(?:killer-)?sudoku-(?:easy|medium|hard))?$/.test(raw.id)) throw Error()
      const day = raw.id.slice(0,10)
      if (new Date(`${day}T00:00:00Z`).toISOString().slice(0,10) !== day) throw Error()
      const suffix = raw.id.slice(10)
      const expected = {queens:'', 'star-battle':'-star', 'word-paths':'-words', trio:'-trio', tents:'-tents', nurikabe:'-nurikabe', enclosure:'-enclosure', galaxies:'-galaxies'}
      if (raw.type === 'sudoku' || raw.type === 'killer-sudoku') {
        if (!['easy','medium','hard'].includes(raw.board?.level)
          || suffix !== `-${raw.type}-${raw.board.level}` || raw.board.size !== 9) throw Error()
      } else if (raw.type === 'train-tracks' ? !/^\-tracks(?:-small|-medium|-large)?$/.test(suffix)
        : !Object.hasOwn(expected, raw.type) || suffix !== expected[raw.type]) throw Error()
      if (raw.type === 'nurikabe' && raw.board?.size !== 7) throw Error()
      if (raw.type === 'galaxies' && (!Array.isArray(raw.board?.centres) || ![7,9].includes(raw.board?.size))) throw Error()
      const square = ['queens','star-battle','trio','tents','sudoku','nurikabe','killer-sudoku','enclosure','galaxies'].includes(raw.type)
      const width = square ? raw.board?.size : raw.board?.width
      const height = square ? raw.board?.size : raw.board?.height
      if ([width,height].some(n => !Number.isInteger(n) || n < 1 || n > 16)) throw Error()
      const labels = {'-tracks-small':'Small', '-tracks-medium':'Medium', '-tracks-large':'Large',
        '-sudoku-easy':'Easy', '-sudoku-medium':'Medium', '-sudoku-hard':'Hard',
        '-killer-sudoku-easy':'Easy', '-killer-sudoku-medium':'Medium', '-killer-sudoku-hard':'Hard'}
      let scores = {}
      if (raw.type === 'enclosure') {
        if (raw.generatorVersion === 4) {
          // Weighted dailies replace the classic optimum with a signed score and
          // require the experimental preview mechanics shape. The catalog lower
          // bound is the grid constructor's minimum: one for the horse plus each
          // penalty tile's net delta when reachable.
          const mechanics = raw.board?.mechanics
          if (!Number.isInteger(raw.board?.optimalWeightedScore) || raw.board.optimalWeightedScore < -7 || raw.board.optimalWeightedScore > 206
            || 'optimalScore' in (raw.board ?? {}) || ![12,14,15,16].includes(raw.board?.size)
            || !mechanics || typeof mechanics !== 'object' || mechanics.version !== 2
            || !Array.isArray(mechanics.tiles) || mechanics.tiles.length > 2
            || !Array.isArray(mechanics.portal) || ![0,2].includes(mechanics.portal.length)
            || mechanics.tiles.some(tile => !Array.isArray(tile) || tile.length !== 2
              || !Number.isInteger(tile[0]) || tile[0] < 0 || tile[0] >= width * height
              || ![-5,-3,3,5].includes(tile[1]))
            || mechanics.portal.some(cell => !Number.isInteger(cell) || cell < 0 || cell >= width * height)) throw Error()
          const min = 1 + mechanics.tiles.reduce((low, tile) => low + Math.min(0, 1 + tile[1]), 0)
          if (raw.board.optimalWeightedScore < min) throw Error()
          scores = {max_score:raw.board.optimalWeightedScore, min_score:min}
        } else {
          if (raw.generatorVersion !== undefined && raw.generatorVersion !== 1) throw Error()
          if (raw.board?.size !== 8 || 'mechanics' in raw.board || 'optimalWeightedScore' in raw.board
            || !Number.isInteger(raw.board?.optimalScore) || raw.board.optimalScore < 1 || raw.board.optimalScore > width * height) throw Error()
          scores = {max_score:raw.board.optimalScore}
        }
      }
      entries.push({puzzle_id:raw.id,puzzle_type:raw.type,puzzle_day:day,width,height,size_label:labels[suffix] ?? null, ...scores})
    }
    if (!entries.length) throw Error()
    return entries
  } catch {
    throw Error('Invalid or unreadable published puzzle catalog')
  }
}

export async function syncCatalog({url, secretKey, directory, fetcher = fetch}) {
  if (typeof url !== 'string' || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)
    || typeof secretKey !== 'string' || !/^sb_secret_[A-Za-z0-9_-]+$/.test(secretKey)) {
    throw Error('Set SUPABASE_URL and a server-only SUPABASE_SECRET_KEY')
  }
  const puzzles = await readCatalog(directory)
  const batches = [
    {name:'ordinary', puzzles:puzzles.filter(puzzle => puzzle.puzzle_type !== 'enclosure')},
    {name:'enclosure', puzzles:puzzles.filter(puzzle => puzzle.puzzle_type === 'enclosure')},
  ]
  for (const batch of batches) {
    if (!batch.puzzles.length) continue
    let response
    try {
      response = await fetcher(`${url.replace(/\/$/,'')}/rest/v1/rpc/register_leaderboard_puzzles`, {
        method:'POST',redirect:'error',signal:AbortSignal.timeout(15_000),
        headers:{apikey:secretKey,'Content-Type':'application/json'},body:JSON.stringify({p_puzzles:batch.puzzles}),
      })
    } catch { throw Error(`Leaderboard ${batch.name} catalog request failed; check connection and project settings`) }
    if (!response.ok) throw Error(`Leaderboard ${batch.name} catalog request failed (HTTP ${response.status})`)
    let count
    try { count = await response.json() }
    catch { throw Error(`Leaderboard ${batch.name} catalog returned an invalid response`) }
    if (count !== batch.puzzles.length) throw Error(`Leaderboard ${batch.name} catalog did not confirm the complete batch`)
  }
  return puzzles.length
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const count = await syncCatalog({url:process.env.SUPABASE_URL,secretKey:process.env.SUPABASE_SECRET_KEY,
      directory:fileURLToPath(new URL('../../app/public/puzzles/',import.meta.url))})
    console.log(`Registered ${count} published puzzles`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
