import { describe, expect, test } from 'bun:test'
import { Chess } from 'chess.js'
import {
  choose,
  evaluate,
  legalMoves,
  makeMove,
  mirrorBoard,
  positionKey,
  resetPosition,
  searchDepthReached,
  sideToMove,
  toFen,
  toMove,
  unmakeMove,
} from '../src/game3d/engine'

const CASTLING = 'r3k2r/pppq1ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPPQ1PPP/R3K2R w KQkq - 0 1'
const MIDDLEGAME = 'r3k2r/pppq1ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPPQ1PPP/R3K2R w KQkq - 0 1'
const MATE_IN_ONE = '8/8/8/8/8/1q6/2k5/K7 b - - 0 1'
const MATE_IN_TWO = '8/8/8/8/K7/8/1qk5/8 b - - 0 1'
const MATE_IN_THREE = '8/8/1q6/8/7K/8/8/5k2 b - - 0 1'
const TEST_BUDGET = { depth: 5, time: 30_000 }

function boardOf(chess: Chess): string[] {
  const squares: string[] = new Array(64).fill('')
  const rows = chess.board()
  for (let row = 0; row < 8; row += 1) {
    for (let file = 0; file < 8; file += 1) {
      const piece = rows[row][file]
      if (!piece) continue
      squares[(7 - row) * 8 + file] = piece.color === 'w' ? piece.type.toUpperCase() : piece.type
    }
  }
  return squares
}

function perft(depth: number): number {
  if (depth === 0) return 1
  const moves = legalMoves()
  if (depth === 1) return moves.length
  let total = 0
  for (const move of moves) {
    makeMove(move)
    total += perft(depth - 1)
    unmakeMove()
  }
  return total
}

// Independent reference: chess.js walking the same tree.
function perftReference(fen: string, depth: number): number {
  const chess = new Chess(fen)
  const walk = (remaining: number): number => {
    if (remaining === 0) return 1
    let total = 0
    for (const san of chess.moves()) {
      chess.move(san)
      total += walk(remaining - 1)
      chess.undo()
    }
    return total
  }
  return walk(depth)
}

describe('engine move generation', () => {
  // Published perft counts, so the generator is checked against something
  // other than the implementation it is being compared with.
  const known: [string, number[]][] = [
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902]],
    ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039]],
    ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812]],
    ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486]],
  ]

  for (const [fen, counts] of known) {
    test(`perft ${counts.join(' / ')} for ${fen.slice(0, 24)}…`, () => {
      resetPosition(fen)
      for (let depth = 1; depth <= counts.length; depth += 1) {
        expect(perft(depth)).toBe(counts[depth - 1])
      }
    })
  }

  const reference: [string, number][] = [
    ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2pp/R2Q1RK1 w kq - 0 1', 3],
    ['r3k2r/pppq1ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPPQ1PPP/R3K2R w KQkq - 0 1', 2],
  ]

  for (const [fen, depth] of reference) {
    test(`perft agrees with chess.js on ${fen.slice(0, 24)}…`, () => {
      resetPosition(fen)
      expect(perft(depth)).toBe(perftReference(fen, depth))
    })
  }

  test('legal moves match chess.js, including castling, en passant and promotion', () => {
    const positions = [
      CASTLING,
      'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2',
      '8/P6k/8/8/8/8/7K/8 w - - 0 1',
      '1n6/P6k/8/8/8/8/7K/8 w - - 0 1',
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    ]
    for (const fen of positions) {
      resetPosition(fen)
      const engine = legalMoves()
        .map((move) => {
          const { from, to, promotion } = toMove(move)
          return `${from}${to}${promotion ?? ''}`
        })
        .sort()
      const expected = new Chess(fen)
        .moves({ verbose: true })
        .map((move) => `${move.from}${move.to}${move.promotion ?? ''}`)
        .sort()
      expect(engine).toEqual(expected)
    }
  })
})

function findEngineMove(from: string, to: string, promotion?: string): number {
  const match = legalMoves().find((move) => {
    const candidate = toMove(move)
    return candidate.from === from && candidate.to === to && candidate.promotion === promotion
  })
  if (match === undefined) throw new Error(`engine has no move ${from}${to}${promotion ?? ''}`)
  return match
}

type State = {
  fen: string
  board: string[]
  key: { lo: number; hi: number }
  side: string
  score: number
}

function state(): State {
  return { fen: toFen(), board: mirrorBoard(), key: positionKey(), side: sideToMove(), score: evaluate() }
}

function walkTo(fen: string, sans: string[], count: number): State {
  resetPosition(fen)
  const chess = new Chess(fen)
  for (let index = 0; index < count; index += 1) {
    const played = chess.move(sans[index])
    makeMove(findEngineMove(played.from, played.to, played.promotion))
  }
  return state()
}

// Plays the moves one at a time and, after each, compares the incrementally
// updated position against a fresh build of the same FEN: board, side to move,
// material score and Zobrist key (which carries the castling and en-passant
// state) all have to match.
function expectMirrorHolds(fen: string, sans: string[]) {
  for (let count = 1; count <= sans.length; count += 1) {
    const incremental = walkTo(fen, sans, count)
    const chess = new Chess(fen)
    for (let index = 0; index < count; index += 1) chess.move(sans[index])
    expect(incremental.board).toEqual(boardOf(chess))
    expect(incremental.side).toBe(chess.turn())
    resetPosition(incremental.fen)
    expect(incremental).toEqual(state())
  }
}

describe('engine position state', () => {
  test('castling keeps the board and the key in step', () => {
    expectMirrorHolds(CASTLING, ['O-O', 'O-O-O'])
  })

  test('en passant removes the pawn beside the target square', () => {
    expectMirrorHolds('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2', ['exd6'])
  })

  test('promotion and promotion captures replace the pawn', () => {
    expectMirrorHolds('1n6/P6k/8/8/8/8/7K/8 w - - 0 1', ['axb8=Q+'])
    expectMirrorHolds('8/P6k/8/8/8/8/7K/8 w - - 0 1', ['a8=N'])
  })

  test('unmake restores the board, the score and the key exactly', () => {
    resetPosition(CASTLING)
    const before = state()
    const chess = new Chess(CASTLING)
    const castled = chess.move('O-O')
    makeMove(findEngineMove(castled.from, castled.to))
    expect(state()).not.toEqual(before)
    unmakeMove()
    expect(state()).toEqual(before)
  })

  test('the key separates castling rights and joins transpositions', () => {
    resetPosition(MIDDLEGAME)
    const bothSides = positionKey()
    resetPosition('r3k2r/pppq1ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPPQ1PPP/R3K2R w Kkq - 0 1')
    expect(positionKey()).not.toEqual(bothSides)

    const first = new Chess()
    resetPosition(first.fen())
    const steps = ['Nf3', 'Nf6', 'Nc3', 'Nc6']
    for (const san of steps) {
      const played = first.move(san)
      makeMove(findEngineMove(played.from, played.to))
    }
    const byOneOrder = positionKey()

    const second = new Chess()
    resetPosition(second.fen())
    for (const san of ['Nc3', 'Nc6', 'Nf3', 'Nf6']) {
      const played = second.move(san)
      makeMove(findEngineMove(played.from, played.to))
    }
    expect(positionKey()).toEqual(byOneOrder)
  })
})

describe('engine mate search', () => {
  test(
    'plays mate in one',
    () => {
      const move = choose(MATE_IN_ONE, 'ruthless', TEST_BUDGET)
      expect(move).not.toBeNull()
      const chess = new Chess(MATE_IN_ONE)
      chess.move({ from: move!.from, to: move!.to, promotion: move!.promotion })
      expect(chess.isCheckmate()).toBe(true)
    },
    30_000,
  )

  test(
    'plays the forced mate in two',
    () => {
      const move = choose(MATE_IN_TWO, 'ruthless', TEST_BUDGET)
      expect(`${move?.from}${move?.to}`).toBe('b2b6')
      const chess = new Chess(MATE_IN_TWO)
      chess.move({ from: move!.from, to: move!.to })
      expect(chess.isCheckmate()).toBe(false)
    },
    30_000,
  )

  test(
    'plays the forced mate in three',
    () => {
      const move = choose(MATE_IN_THREE, 'ruthless', TEST_BUDGET)
      expect(`${move?.from}${move?.to}`).toBe('b6g6')
      const chess = new Chess(MATE_IN_THREE)
      chess.move({ from: move!.from, to: move!.to })
      expect(chess.isCheckmate()).toBe(false)
    },
    30_000,
  )

  test(
    'reaches depth five in the castling middlegame',
    () => {
      const move = choose(MIDDLEGAME, 'ruthless', { depth: 5, time: 60_000 })
      expect(move).not.toBeNull()
      expect(searchDepthReached()).toBe(5)
    },
    90_000,
  )
})
