import { describe, expect, test } from 'bun:test'
import { Chess } from 'chess.js'
import { outcomeFor } from '../src/game3d/outcome'

function after(fen: string, sans: string[] = []): Chess {
  const chess = new Chess(fen)
  for (const san of sans) {
    const move = chess.move(san)
    if (!move) throw new Error(`illegal test move ${san}`)
  }
  return chess
}

describe('outcomeFor', () => {
  test('a win by checkmate tips the house king', () => {
    const chess = after('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', ['Ra8#'])
    expect(chess.isCheckmate()).toBe(true)
    expect(chess.turn()).toBe('b')
    expect(outcomeFor(chess)).toEqual({
      title: 'Checkmate',
      detail: 'You win. The house tips its king.',
    })
  })

  test('a loss by checkmate credits the house', () => {
    const chess = after(new Chess().fen(), ['f3', 'e5', 'g4', 'Qh4#'])
    expect(chess.isCheckmate()).toBe(true)
    expect(chess.turn()).toBe('w')
    expect(outcomeFor(chess)).toEqual({
      title: 'Checkmate',
      detail: 'The house wins. Well fought.',
    })
  })

  test('stalemate explains the draw without calling it a mate', () => {
    const chess = after('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')
    expect(chess.isStalemate()).toBe(true)
    expect(outcomeFor(chess)).toEqual({
      title: 'Stalemate',
      detail: 'No legal move, no check. The game is drawn.',
    })
  })

  test('threefold repetition is reported as a draw', () => {
    const chess = after(new Chess().fen(), [
      'Nf3',
      'Nf6',
      'Ng1',
      'Ng8',
      'Nf3',
      'Nf6',
      'Ng1',
      'Ng8',
    ])
    expect(chess.isThreefoldRepetition()).toBe(true)
    expect(outcomeFor(chess)).toEqual({ title: 'Draw', detail: 'Threefold repetition.' })
  })

  test('insufficient material uses the material wording', () => {
    const chess = after('4k3/8/8/8/8/8/8/4KB2 w - - 0 1')
    expect(chess.isInsufficientMaterial()).toBe(true)
    expect(outcomeFor(chess)).toEqual({
      title: 'Draw',
      detail: 'Neither side has enough material to force a mate.',
    })
  })

  test('fifty quiet moves use the fifty-move wording', () => {
    const chess = after('4k3/8/8/8/8/8/8/R3K3 w - - 100 80')
    expect(chess.isDraw()).toBe(true)
    // Enough material on the board, so the draw can only be the move clock.
    expect(chess.isInsufficientMaterial()).toBe(false)
    expect(chess.isThreefoldRepetition()).toBe(false)
    expect(outcomeFor(chess)).toEqual({
      title: 'Draw',
      detail: 'Fifty moves without a pawn move or a capture.',
    })
  })

  test('an unfinished game has no outcome', () => {
    expect(outcomeFor(new Chess())).toBeNull()
  })
})
