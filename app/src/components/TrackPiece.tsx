/** Railway rails and sleepers for each of the six track orientations. */
const PIECES = [
  null,
  { centre: 'M0 50 H100', rails: 'M0 35 H100 M0 65 H100' },
  { centre: 'M50 0 V100', rails: 'M35 0 V100 M65 0 V100' },
  { centre: 'M50 0 Q50 50 100 50', rails: 'M35 0 Q35 65 100 65 M65 0 Q65 35 100 35' },
  { centre: 'M100 50 Q50 50 50 100', rails: 'M100 35 Q35 35 35 100 M100 65 Q65 65 65 100' },
  { centre: 'M50 100 Q50 50 0 50', rails: 'M65 100 Q65 35 0 35 M35 100 Q35 65 0 65' },
  { centre: 'M0 50 Q50 50 50 0', rails: 'M0 65 Q65 65 65 0 M0 35 Q35 35 35 0' },
] as const

export function TrackPiece({ piece }: { piece: number }) {
  const track = PIECES[piece]
  if (!track) return null
  return <svg className="track-piece" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <path className="track-sleepers" d={track.centre} />
    <path className="track-rails" d={track.rails} />
  </svg>
}

/**
 * The undecided mark: a track is known to pass through this cell, but its
 * direction is not decided yet. Four short rail stubs point outward from the
 * edges — the same gauge and alignment as a real piece's rails — but stop
 * well short of the centre, leaving generous negative space around a central
 * question mark. No oriented piece looks like this: every real piece runs
 * rail continuously from edge to edge, so the broken, stubby silhouette plus
 * the ? reads as "track, direction unknown" rather than as a seventh piece.
 *
 * Unlike `TrackPiece` this SVG keeps the default `preserveAspectRatio`: it
 * stays inside its cell (there is no join to bleed across the gap) and the
 * question mark must never stretch. The same component renders in the picker
 * face and on the board, so the glyph a player picks is the glyph they see.
 */
export function UndecidedTrackPiece({ className }: { readonly className?: string }) {
  return <svg className={className ?? 'undecided-track'} viewBox="0 0 100 100" aria-hidden="true">
    <path className="undecided-stubs" d="M0 35 H15 M0 65 H15 M85 35 H100 M85 65 H100 M35 0 V15 M65 0 V15 M35 85 V100 M65 85 V100" />
    <text x="50" y="50" textAnchor="middle" dominantBaseline="central" className="undecided-question">?</text>
  </svg>
}
