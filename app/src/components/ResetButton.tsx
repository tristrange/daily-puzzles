export function ResetButton({ disabled, onReset }: { disabled: boolean; onReset: () => void }) {
  return <button type="button" className="tool-button" disabled={disabled}
    title="Reset asks for confirmation and restarts the latest-attempt timer. Total time and hints are kept. Undo restores only the board."
    onClick={() => {
      if (window.confirm('Reset this puzzle? Your moves will be cleared. The since-reset timer restarts. Total time and hints are kept. Undo restores only the board.')) onReset()
    }}>
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4v6h6M4 10a8 8 0 1 1 1 7" />
    </svg><span className="sr-only">Reset</span>
  </button>
}
