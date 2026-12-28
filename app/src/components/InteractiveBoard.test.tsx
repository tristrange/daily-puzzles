// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { STAR_BATTLE_LESSONS } from '../domain/starBattleLessons'
import { InteractiveBoard } from './InteractiveBoard'

it('lets a locked board inspect cells while refusing keyboard, pointer, history and hint actions', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const lesson = STAR_BATTLE_LESSONS[0]
  if (!lesson) throw Error('Missing lesson')
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const edit = vi.fn()
  try {
    await act(async () => root.render(<InteractiveBoard board={lesson.board} game={lesson.game} locked
      hint={lesson.hint} conflictCells={new Set()} onToggleQueen={edit} onToggleMark={edit} onClear={edit}
      onUndo={edit} onRedo={edit} onRequestHint={edit} onGestureStart={edit} onPaintCell={edit} onGestureEnd={edit} />))
    const first = container.querySelector<HTMLElement>('[data-cell="0"]')
    if (!first) throw Error('Missing first cell')
    first.focus()
    const key = async (name: string, extra = {}) => act(async () => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...extra }))
    })
    await key('ArrowRight')
    expect(document.activeElement?.getAttribute('data-cell')).toBe('1')
    await key('ArrowDown')
    expect(document.activeElement?.getAttribute('data-cell')).toBe(String(lesson.board.size + 1))
    await key('End')
    expect(document.activeElement?.getAttribute('data-cell')).toBe(String(lesson.board.size * 2 - 1))
    await key('Home')
    expect(document.activeElement?.getAttribute('data-cell')).toBe(String(lesson.board.size))
    await key('ArrowUp'); await key('ArrowLeft')
    expect(document.activeElement?.getAttribute('data-cell')).toBe('0')
    for (const name of ['Enter', ' ', 'x', 'X', 'Delete', 'Backspace', 'h', 'H']) await key(name)
    await key('z', { ctrlKey: true }); await key('z', { metaKey: true }); await key('Z', { ctrlKey: true, shiftKey: true })
    await act(async () => {
      first.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }))
      first.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
      first.dispatchEvent(new MouseEvent('contextmenu', { button: 2, bubbles: true }))
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
    })
    expect(edit).not.toHaveBeenCalled()
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(1)
  } finally {
    await act(async () => root.unmount())
    container.remove(); vi.unstubAllGlobals()
  }
})

it('numbers each row so the finished board can sweep down it', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const lesson = STAR_BATTLE_LESSONS[0]
  if (!lesson) throw Error('Missing lesson')
  const container = document.createElement('div')
  const root = createRoot(container)
  const noop = () => {}
  try {
    await act(async () => root.render(<InteractiveBoard board={lesson.board} game={lesson.game} hint={null}
      conflictCells={new Set()} onToggleQueen={noop} onToggleMark={noop} onClear={noop} onUndo={noop}
      onRedo={noop} onRequestHint={noop} onGestureStart={noop} onPaintCell={noop} onGestureEnd={noop} />))
    const rows = [...container.querySelectorAll<HTMLElement>('[role="row"]')]
    expect(rows).toHaveLength(lesson.board.size)
    // The completion wave delays each row by this, so a missing number turns it
    // from a sweep into one flat flash.
    expect(rows.map(row => row.style.getPropertyValue('--row')))
      .toEqual(rows.map((_, row) => String(row)))
  } finally {
    await act(async () => root.unmount())
    container.remove(); vi.unstubAllGlobals()
  }
})

// A 4×4 two-star board: four 2×2 regions, capacity 2 each, so every row,
// column and region quota is 2.
const quotaRegions = Array.from({ length: 16 }, (_, i) => {
  const row = Math.floor(i / 4), col = i % 4
  return Math.floor(row / 2) * 2 + Math.floor(col / 2)
})

async function mountQuotas(board: import('../domain/board').Board, queens: number[], quotas = true,
  onMarkGroup?: (group: { kind: 'row' | 'col' | 'region'; index: number }) => void,
  marks: number[] = [],
  handlers: { onGestureStart?: () => void; onPaintCell?: (cell: number, target: 'mark' | 'empty') => void } = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const noop = () => {}
  const game = { board, queens: new Set(queens), marks: new Set(marks) }
  await act(async () => root.render(<InteractiveBoard board={board} game={game} hint={null} quotas={quotas}
    onMarkGroup={onMarkGroup}
    conflictCells={new Set()} onToggleQueen={noop} onToggleMark={noop} onClear={noop} onUndo={noop}
    onRedo={noop} onRequestHint={noop}
    onGestureStart={handlers.onGestureStart ?? noop}
    onPaintCell={handlers.onPaintCell ?? noop}
    onGestureEnd={noop} />))
  return {
    container,
    async unmount() { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals() },
  }
}

it('shows live row, column and region quotas for Star Battle only when asked', async () => {
  const { Board } = await import('../domain/board')
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  const { container, unmount } = await mountQuotas(board, [])
  try {
    const frame = container.querySelector('.quota-frame')
    expect(frame).not.toBeNull()
    const cols = container.querySelectorAll('.quota-cols .quota-counter')
    const rows = container.querySelectorAll('.quota-rows .quota-counter')
    expect(cols).toHaveLength(4)
    expect(rows).toHaveLength(4)
    // Every counter starts hollow with an explicit accessible count label.
    // Each counter reserves quota dot slots plus one hidden over-marker slot,
    // so its footprint never changes: 8 counters x 3 slots here.
    expect(container.querySelectorAll('.quota-dot')).toHaveLength(24)
    expect(container.querySelectorAll('.quota-dot.filled')).toHaveLength(0)
    expect(container.querySelectorAll('.quota-dot.over-marker')).toHaveLength(8)
    expect(rows[0]!.getAttribute('aria-label')).toBe('Row 1: 0 of 2 stars placed')
    expect(cols[0]!.getAttribute('aria-label')).toBe('Column 1: 0 of 2 stars placed')
    // Region labels read 0/2 in each region's anchor cell.
    const capacities = [...container.querySelectorAll('.capacity')]
    expect(capacities.map(span => span.textContent)).toEqual(['0/2', '0/2', '0/2', '0/2'])
    expect(capacities.every(span => span.getAttribute('data-state') === 'open')).toBe(true)

    // Without the prop the board keeps its exact previous UI.
    await unmount()
    const plain = await mountQuotas(board, [], false)
    try {
      expect(plain.container.querySelector('.quota-frame')).toBeNull()
      expect([...plain.container.querySelectorAll('.capacity')].map(span => span.textContent)).toEqual(['2', '2', '2', '2'])
      expect(plain.container.querySelector('.capacity')!.hasAttribute('data-state')).toBe(false)
    } finally { await plain.unmount() }

    // Queens never shows quotas, even when the prop is passed.
    const queens = new Board(4, quotaRegions, [1, 1, 1, 1], 'queens')
    const queenView = await mountQuotas(queens, [0], true)
    try {
      expect(queenView.container.querySelector('.quota-frame')).toBeNull()
      expect(queenView.container.querySelector('.capacity')).toBeNull()
    } finally { await queenView.unmount() }
  } finally { /* unmount already ran for the first mount */ }
})

it('fills edge dots and region labels live, and shapes over-quota states', async () => {
  const { Board } = await import('../domain/board')
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  const { container, unmount } = await mountQuotas(board, [0, 3])
  try {
    const rows = container.querySelectorAll('.quota-rows .quota-counter')
    const cols = container.querySelectorAll('.quota-cols .quota-counter')
    // Row 1 holds both stars: met. Columns 1 and 4 hold one each.
    expect(rows[0]!.getAttribute('data-state')).toBe('met')
    expect(rows[0]!.getAttribute('aria-label')).toBe('Row 1: 2 of 2 stars placed, quota met')
    expect(rows[0]!.querySelectorAll('.quota-dot.filled')).toHaveLength(2)
    expect(rows[1]!.getAttribute('data-state')).toBe('open')
    expect(cols[0]!.querySelectorAll('.quota-dot.filled')).toHaveLength(1)
    expect(cols[3]!.querySelectorAll('.quota-dot.filled')).toHaveLength(1)
    // Regions 0 and 1 hold one star each: 1/2, still open.
    const capacities = [...container.querySelectorAll<HTMLElement>('.capacity')]
    expect(capacities.map(span => span.textContent)).toEqual(['1/2', '1/2', '0/2', '0/2'])
    expect(capacities[0]!.dataset['state']).toBe('open')
    // The anchor cell's accessible label carries the live count.
    expect(container.querySelector('[data-cell="0"]')!.getAttribute('aria-label'))
      .toContain('1 of 2 placed')

    // A third star in row 1 overfills it: two filled circles plus the one
    // reserved marker slot, however many extra stars arrive.
    await unmount()
    const over = await mountQuotas(board, [0, 1, 3])
    try {
      const row = over.container.querySelectorAll('.quota-rows .quota-counter')[0]!
      expect(row.getAttribute('data-state')).toBe('over')
      expect(row.getAttribute('aria-label')).toBe('Row 1: 3 of 2 stars placed, over quota')
      expect(row.querySelectorAll('.quota-dot.filled')).toHaveLength(2)
      expect(row.querySelectorAll('.quota-dot.over-marker')).toHaveLength(1)
      expect(row.querySelectorAll('.quota-dot')).toHaveLength(3)
      // Region 0 now holds two stars: met, with the heavy solid underline state.
      const capacities = [...over.container.querySelectorAll<HTMLElement>('.capacity')]
      expect(capacities.map(span => span.textContent)).toEqual(['2/2', '1/2', '0/2', '0/2'])
      expect(capacities[0]!.dataset['state']).toBe('met')
      // Column 2 holds one star: still open, one filled dot, marker slot reserved.
      const col = over.container.querySelectorAll('.quota-cols .quota-counter')[1]!
      expect(col.getAttribute('data-state')).toBe('open')
      expect(col.querySelectorAll('.quota-dot.filled')).toHaveLength(1)
      expect(col.querySelectorAll('.quota-dot.over-marker')).toHaveLength(1)
      // An extreme overfill keeps the same fixed footprint: a full row still
      // renders quota dots plus exactly one marker, never one dot per star.
      await over.unmount()
      const extreme = await mountQuotas(board, [0, 1, 2, 3])
      try {
        const full = extreme.container.querySelectorAll('.quota-rows .quota-counter')[0]!
        expect(full.getAttribute('data-state')).toBe('over')
        expect(full.getAttribute('aria-label')).toBe('Row 1: 4 of 2 stars placed, over quota')
        expect(full.querySelectorAll('.quota-dot')).toHaveLength(3)
        expect(full.querySelectorAll('.quota-dot.filled')).toHaveLength(2)
        expect(full.querySelectorAll('.quota-dot.over-marker')).toHaveLength(1)
      } finally { await extreme.unmount() }
    } finally { /* over mount already unmounted */ }
  } finally { /* first mount already unmounted */ }
})

it('labels every region anchor on a one-star board when quotas show, legacy otherwise', async () => {
  const { Board } = await import('../domain/board')
  // One star per row, column and region: capacity 1 everywhere.
  const board = new Board(4, quotaRegions, [1, 1, 1, 1], 'star-battle')
  const live = await mountQuotas(board, [], true)
  try {
    expect(live.container.querySelector('.quota-frame')).not.toBeNull()
    // Every region anchor carries a live 0/1 label, one-star boards included.
    const capacities = [...live.container.querySelectorAll<HTMLElement>('.capacity')]
    expect(capacities.map(span => span.textContent)).toEqual(['0/1', '0/1', '0/1', '0/1'])
    // Edge counters hold one dot plus the reserved marker slot.
    const row = live.container.querySelectorAll('.quota-rows .quota-counter')[0]!
    expect(row.getAttribute('aria-label')).toBe('Row 1: 0 of 1 stars placed')
    expect(row.querySelectorAll('.quota-dot')).toHaveLength(2)
    await live.unmount()
    const met = await mountQuotas(board, [0], true)
    try {
      const labels = [...met.container.querySelectorAll<HTMLElement>('.capacity')]
      expect(labels.map(span => span.textContent)).toEqual(['1/1', '0/1', '0/1', '0/1'])
      expect(labels[0]!.dataset['state']).toBe('met')
      expect(met.container.querySelector('[data-cell="0"]')!.getAttribute('aria-label'))
        .toContain('1 of 1 placed, quota met')
      expect(met.container.querySelectorAll('.quota-rows .quota-counter')[0]!
        .getAttribute('aria-label')).toBe('Row 1: 1 of 1 stars placed, quota met')
    } finally { await met.unmount() }
  } finally { /* live mount already unmounted */ }

  // Legacy: without quotas a one-star board draws no labels at all.
  const legacy = await mountQuotas(board, [0], false)
  try {
    expect(legacy.container.querySelector('.quota-frame')).toBeNull()
    expect(legacy.container.querySelector('.capacity')).toBeNull()
  } finally { await legacy.unmount() }
})

it('marks every region boundary edge on the cells, whatever the outline option', async () => {
  const { Board } = await import('../domain/board')
  const { regionColours, regionEdgeInk } = await import('../lib/colours')
  // The shared 4×4 board in four 2×2 block regions.
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  const { container, unmount } = await mountQuotas(board, [], false)
  try {
    const classes = (cell: number) => container.querySelector(`[data-cell="${cell}"]`)!.className
    // Cell 0 (top-left of region 0): outside above and left, same region right
    // and below.
    expect(classes(0)).toBe('cell region-edge-top region-edge-left')
    // Cell 5 (row 1, col 1, region 0): interior above and left, boundary right
    // and below.
    expect(classes(5)).toBe('cell region-edge-right region-edge-bottom')
    // Cell 10 (row 2, col 2, region 3): boundary above and left, interior right
    // and below.
    expect(classes(10)).toBe('cell region-edge-top region-edge-left')
    // The edge classes are always rendered; the stylesheet decides whether any
    // line is drawn, so toggling the option never re-renders the board.
    // Every cell also carries its own region's outline ink, measured against
    // that region's fill.
    const colours = regionColours(board)
    for (const cell of [0, 5, 10, 15]) {
      const ink = container.querySelector<HTMLElement>(`[data-cell="${cell}"]`)!
        .style.getPropertyValue('--region-edge-ink')
      expect(ink).toBe(regionEdgeInk(colours[board.regionAt(cell)]!))
    }
  } finally { await unmount() }
})

it('renders met row and column counters as action buttons only when onMarkGroup is provided', async () => {
  const { Board } = await import('../domain/board')
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  const onMarkGroup = vi.fn()
  // Stars at cells 0 and 3: row 0 is met (2/2) with cells 1,2 empty.
  // Columns 0 and 3 each hold one star (1/2, under quota).
  const { container, unmount } = await mountQuotas(board, [0, 3], true, onMarkGroup)
  try {
    const rowButtons = container.querySelectorAll('.quota-rows button.quota-counter-action')
    const colButtons = container.querySelectorAll('.quota-cols button.quota-counter-action')
    // Row 0 is met with empty cells left: one row button.
    expect(rowButtons).toHaveLength(1)
    expect(rowButtons[0]!.getAttribute('aria-label')).toBe(
      'Row 1: 2 of 2 stars placed, quota met, mark remaining empty cells')
    // No column is met: no column buttons.
    expect(colButtons).toHaveLength(0)
    // Non-actionable counters stay readout spans.
    expect(container.querySelectorAll('.quota-rows span.quota-counter')).toHaveLength(3)

    // Clicking the row button fires onMarkGroup with the row ref.
    await act(async () => {
      rowButtons[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onMarkGroup).toHaveBeenCalledExactlyOnceWith({ kind: 'row', index: 0 })
  } finally { await unmount() }
})

it('keeps counters as inert readouts when the group is under, over, or fully marked', async () => {
  const { Board } = await import('../domain/board')
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  const onMarkGroup = vi.fn()

  // Under quota: one star in row 0.
  const under = await mountQuotas(board, [0], true, onMarkGroup)
  try {
    expect(under.container.querySelectorAll('button.quota-counter-action')).toHaveLength(0)
  } finally { await under.unmount() }

  // Over quota: three stars in row 0.
  const over = await mountQuotas(board, [0, 1, 3], true, onMarkGroup)
  try {
    expect(over.container.querySelectorAll('button.quota-counter-action')).toHaveLength(0)
  } finally { await over.unmount() }

  // Met but no empty cells left: row 0 has stars at 0,3 and marks at 1,2.
  const full = await mountQuotas(board, [0, 3], true, onMarkGroup, [1, 2])
  try {
    expect(full.container.querySelectorAll('button.quota-counter-action')).toHaveLength(0)
    // The met counter is still a readout with its quota-met label.
    const row = full.container.querySelectorAll('.quota-rows .quota-counter')[0]!
    expect(row.tagName).toBe('SPAN')
    expect(row.getAttribute('aria-label')).toBe('Row 1: 2 of 2 stars placed, quota met')
  } finally { await full.unmount() }
})

it('marks an actionable region from its anchor cell with the M key', async () => {
  const { Board } = await import('../domain/board')
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  const onMarkGroup = vi.fn()
  // Stars at cells 0 and 5: both in region 0 (top-left 2x2 block), so region 0
  // is met (2/2) with cells 1 and 4 empty. Cell 0 is region 0's anchor.
  const { container, unmount } = await mountQuotas(board, [0, 5], true, onMarkGroup)
  try {
    // The anchor cell's badge carries the actionable affordance.
    const badge = container.querySelector('[data-cell="0"] .capacity')!
    expect(badge.getAttribute('data-actionable')).toBe('true')
    // The anchor cell's label advertises the shortcut.
    expect(container.querySelector('[data-cell="0"]')!.getAttribute('aria-label'))
      .toContain('press M to mark remaining empty cells')

    // Focus the anchor cell and press M.
    const anchor = container.querySelector<HTMLElement>('[data-cell="0"]')!
    await act(async () => { anchor.focus() })
    await act(async () => {
      anchor.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))
    })
    expect(onMarkGroup).toHaveBeenCalledExactlyOnceWith({ kind: 'region', index: 0 })

    // M on a non-anchor cell of the same region does nothing.
    onMarkGroup.mockClear()
    const other = container.querySelector<HTMLElement>('[data-cell="1"]')!
    await act(async () => { other.focus() })
    await act(async () => {
      other.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))
    })
    expect(onMarkGroup).not.toHaveBeenCalled()
  } finally { await unmount() }
})

it('renders the actionable region badge as a role=button with its own hit area', async () => {
  const { Board } = await import('../domain/board')
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  const onMarkGroup = vi.fn()
  // Stars at cells 0 and 5: region 0 (top-left 2x2) is met with cells 1,4 empty.
  const { container, unmount } = await mountQuotas(board, [0, 5], true, onMarkGroup)
  try {
    const badge = container.querySelector<HTMLElement>('[data-cell="0"] .capacity')!
    // The badge is a button-role span, not a nested native button.
    expect(badge.tagName).toBe('SPAN')
    expect(badge.getAttribute('role')).toBe('button')
    expect(badge.getAttribute('tabindex')).toBe('0')
    expect(badge.getAttribute('aria-label')).toBe(
      'Region 1: 2 of 2 stars placed, quota met, mark remaining empty cells')
    expect(badge.getAttribute('aria-hidden')).toBeNull()

    // Clicking the badge fires onMarkGroup with the region ref.
    await act(async () => {
      badge.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onMarkGroup).toHaveBeenCalledExactlyOnceWith({ kind: 'region', index: 0 })

    // Keyboard Enter on the focused badge also fires.
    onMarkGroup.mockClear()
    await act(async () => { badge.focus() })
    await act(async () => {
      badge.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onMarkGroup).toHaveBeenCalledExactlyOnceWith({ kind: 'region', index: 0 })

    // Keyboard Space also fires.
    onMarkGroup.mockClear()
    await act(async () => {
      badge.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    })
    expect(onMarkGroup).toHaveBeenCalledExactlyOnceWith({ kind: 'region', index: 0 })
  } finally { await unmount() }
})

it('uses actual hit testing to distinguish badge and cell-centre pointer gestures', async () => {
  const { Board } = await import('../domain/board')
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  const onMarkGroup = vi.fn()
  const onGestureStart = vi.fn()
  const onPaintCell = vi.fn()
  const { container, unmount } = await mountQuotas(board, [0, 5], true, onMarkGroup, [],
    { onGestureStart, onPaintCell })
  const descriptor = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
  try {
    const badge = container.querySelector<HTMLElement>('[data-cell="0"] .capacity')!
    const cell = container.querySelector<HTMLElement>('[data-cell="0"]')!
    const hit = vi.fn((): Element => badge)
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hit })
    const pointer = (kind: string) => new MouseEvent(kind, { button: 0, bubbles: true })
    await act(async () => { badge.dispatchEvent(pointer('pointerdown')) })
    expect(hit).toHaveBeenCalled()
    expect(onGestureStart).not.toHaveBeenCalled()
    expect(onPaintCell).not.toHaveBeenCalled()
    await act(async () => { badge.dispatchEvent(pointer('pointerup')) })
    expect(onMarkGroup).toHaveBeenCalledExactlyOnceWith({ kind: 'region', index: 0 })

    // A mobile browser can report the badge as the event target even when
    // the actual coordinates hit the cell centre. This must start a stroke.
    onMarkGroup.mockClear()
    hit.mockReturnValue(cell)
    await act(async () => { badge.dispatchEvent(pointer('pointerdown')) })
    expect(onGestureStart).toHaveBeenCalledExactlyOnceWith()
    expect(onPaintCell).toHaveBeenCalled()
    await act(async () => { badge.dispatchEvent(pointer('pointerup')) })
    expect(onMarkGroup).not.toHaveBeenCalled()
  } finally {
    if (descriptor) Object.defineProperty(document, 'elementFromPoint', descriptor)
    else Reflect.deleteProperty(document, 'elementFromPoint')
    await unmount()
  }
})

it('non-actionable region badge stays an aria-hidden readout span', async () => {
  const { Board } = await import('../domain/board')
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  const onMarkGroup = vi.fn()
  // Only one star in region 0: under quota, badge is a plain readout.
  const { container, unmount } = await mountQuotas(board, [0], true, onMarkGroup)
  try {
    const badge = container.querySelector<HTMLElement>('[data-cell="0"] .capacity')!
    expect(badge.getAttribute('role')).toBeNull()
    expect(badge.getAttribute('tabindex')).toBeNull()
    expect(badge.getAttribute('aria-hidden')).toBe('true')
    expect(badge.getAttribute('data-actionable')).toBeNull()
  } finally { await unmount() }
})

it('does not render action buttons without onMarkGroup, keeping Queens and lessons unchanged', async () => {
  const { Board } = await import('../domain/board')
  const board = new Board(4, quotaRegions, [2, 2, 2, 2], 'star-battle')
  // Met row but no onMarkGroup: all counters stay readouts.
  const { container, unmount } = await mountQuotas(board, [0, 3], true)
  try {
    expect(container.querySelectorAll('button.quota-counter-action')).toHaveLength(0)
    expect(container.querySelectorAll('.quota-rows span.quota-counter')).toHaveLength(4)
    expect(container.querySelector('.capacity[data-actionable]')).toBeNull()
  } finally { await unmount() }
})
