import type { Chess } from 'chess.js'

export type Outcome = { title: string; detail: string }

export function outcomeFor(chess: Chess): Outcome | null {
  if (chess.isCheckmate()) {
    // The side to move is the side that has been mated.
    return chess.turn() === 'b'
      ? { title: 'Checkmate', detail: 'You win. The house tips its king.' }
      : { title: 'Checkmate', detail: 'The house wins. Well fought.' }
  }
  if (chess.isStalemate()) {
    return { title: 'Stalemate', detail: 'No legal move, no check. The game is drawn.' }
  }
  if (chess.isThreefoldRepetition()) {
    return { title: 'Draw', detail: 'Threefold repetition.' }
  }
  if (chess.isInsufficientMaterial()) {
    return { title: 'Draw', detail: 'Neither side has enough material to force a mate.' }
  }
  if (chess.isDraw()) {
    return { title: 'Draw', detail: 'Fifty moves without a pawn move or a capture.' }
  }
  return null
}
