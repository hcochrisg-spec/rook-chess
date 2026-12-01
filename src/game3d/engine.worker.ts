import { Chess, type Move, type PieceSymbol } from 'chess.js'

type Level = 'casual' | 'sharp' | 'ruthless'
type Request = { id: number; fen: string; level: Level }
type EngineMove = { from: string; to: string; promotion?: string }
type Config = { depth: number; time: number; wild: number }
type Response = { id: number; move: EngineMove | null }

const VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 335,
  r: 500,
  q: 900,
  k: 0,
}

// Piece-square tables, written from White's point of view with the top row
// being rank 8. Black reads the mirrored row.
const TABLES: Record<PieceSymbol, number[]> = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
}

// Scores at or above this mean the engine has a forced mate; such a score must
// never be traded for variety, because a mate wins on the spot.
const MATE_FLOOR = 90000

let deadline = 0
let aborted = false
let nodes = 0

// ---------------------------------------------------------------------------
// Position mirror
//
// The search used to rebuild an 8x8 board on every evaluation, which dwarfed
// the actual work. This mirror is updated one move at a time instead: it keeps
// the material and piece-square total current, and a Zobrist key for the
// transposition table, for a handful of arithmetic operations per move.
// ---------------------------------------------------------------------------

const CODE_INDEX: Record<string, number> = {
  P: 0,
  N: 1,
  B: 2,
  R: 3,
  Q: 4,
  K: 5,
  p: 6,
  n: 7,
  b: 8,
  r: 9,
  q: 10,
  k: 11,
}

function squareIndex(square: string): number {
  return (square.charCodeAt(1) - 49) * 8 + (square.charCodeAt(0) - 97)
}

// Value of a piece on a square, positive for White. This is the same number the
// old evaluator summed over the whole board, only computed for one piece.
function signedValue(code: string, square: number): number {
  const type = code.toLowerCase() as PieceSymbol
  const rank = (square >> 3) + 1
  const file = square & 7
  const white = code < 'a'
  const tableIndex = white ? (8 - rank) * 8 + file : (rank - 1) * 8 + file
  const value = VALUES[type] + TABLES[type][tableIndex]
  return white ? value : -value
}

// Zobrist keys from a fixed seed: the table has to be identical in every
// worker, and a reproducible stream keeps that true without a literal dump.
let seed = 0x9e3779b9
function random32(): number {
  seed ^= seed << 13
  seed >>>= 0
  seed ^= seed >>> 17
  seed ^= seed << 5
  seed >>>= 0
  return seed >>> 0
}

const Z_LO: number[][] = []
const Z_HI: number[][] = []
for (let piece = 0; piece < 12; piece += 1) {
  const lo: number[] = []
  const hi: number[] = []
  for (let square = 0; square < 64; square += 1) {
    lo.push(random32())
    hi.push(random32())
  }
  Z_LO.push(lo)
  Z_HI.push(hi)
}
const Z_SIDE_LO = random32()
const Z_SIDE_HI = random32()
const Z_CASTLE_LO: number[] = []
const Z_CASTLE_HI: number[] = []
for (let mask = 0; mask < 16; mask += 1) {
  Z_CASTLE_LO.push(random32())
  Z_CASTLE_HI.push(random32())
}
const Z_EP_LO: number[] = []
const Z_EP_HI: number[] = []
for (let square = 0; square < 64; square += 1) {
  Z_EP_LO.push(random32())
  Z_EP_HI.push(random32())
}

const mirror: (string | null)[] = new Array(64).fill(null)
let whiteScore = 0
let hashLo = 0
let hashHi = 0
let castleMask = 0
let epSquare = -1
let side: 'w' | 'b' = 'w'

type Frame = {
  from: number
  to: number
  code: string
  capturedSquare: number
  capturedCode: string | null
  castleFrom: number
  castleTo: number
  castleCode: string | null
  previousScore: number
  previousLo: number
  previousHi: number
  previousMask: number
  previousEp: number
}

const frames: Frame[] = []

function resetPosition(fen: string) {
  mirror.fill(null)
  whiteScore = 0
  hashLo = 0
  hashHi = 0
  frames.length = 0
  const [placement, turn, castling, ep] = fen.split(' ')
  side = turn === 'b' ? 'b' : 'w'
  epSquare = ep && ep !== '-' ? squareIndex(ep) : -1
  castleMask = 0
  if (castling.includes('K')) castleMask |= 1
  if (castling.includes('Q')) castleMask |= 2
  if (castling.includes('k')) castleMask |= 4
  if (castling.includes('q')) castleMask |= 8

  let rank = 7
  let file = 0
  for (const char of placement) {
    if (char === '/') {
      rank -= 1
      file = 0
    } else if (char >= '1' && char <= '8') {
      file += Number(char)
    } else {
      const square = rank * 8 + file
      mirror[square] = char
      whiteScore += signedValue(char, square)
      const index = CODE_INDEX[char]
      hashLo ^= Z_LO[index][square]
      hashHi ^= Z_HI[index][square]
      file += 1
    }
  }

  hashLo ^= Z_CASTLE_LO[castleMask] ^ (epSquare >= 0 ? Z_EP_LO[epSquare] : 0)
  hashHi ^= Z_CASTLE_HI[castleMask] ^ (epSquare >= 0 ? Z_EP_HI[epSquare] : 0)
  if (side === 'b') {
    hashLo ^= Z_SIDE_LO
    hashHi ^= Z_SIDE_HI
  }
}

function apply(move: Move) {
  const from = squareIndex(move.from)
  const to = squareIndex(move.to)
  const code = mirror[from] as string
  const previousMask = castleMask
  const previousEp = epSquare

  const frame: Frame = {
    from,
    to,
    code,
    capturedSquare: -1,
    capturedCode: null,
    castleFrom: -1,
    castleTo: -1,
    castleCode: null,
    previousScore: whiteScore,
    previousLo: hashLo,
    previousHi: hashHi,
    previousMask,
    previousEp,
  }
  frames.push(frame)

  if (move.captured) {
    const capturedSquare = move.flags.includes('e') ? (move.color === 'w' ? to - 8 : to + 8) : to
    const capturedCode = mirror[capturedSquare] as string
    frame.capturedSquare = capturedSquare
    frame.capturedCode = capturedCode
    const index = CODE_INDEX[capturedCode]
    mirror[capturedSquare] = null
    whiteScore -= signedValue(capturedCode, capturedSquare)
    hashLo ^= Z_LO[index][capturedSquare]
    hashHi ^= Z_HI[index][capturedSquare]
  }

  const fromIndex = CODE_INDEX[code]
  mirror[from] = null
  whiteScore -= signedValue(code, from)
  hashLo ^= Z_LO[fromIndex][from]
  hashHi ^= Z_HI[fromIndex][from]

  const placed = move.promotion
    ? move.color === 'w'
      ? move.promotion.toUpperCase()
      : move.promotion
    : code
  const placedIndex = CODE_INDEX[placed]
  mirror[to] = placed
  whiteScore += signedValue(placed, to)
  hashLo ^= Z_LO[placedIndex][to]
  hashHi ^= Z_HI[placedIndex][to]

  if (move.flags.includes('k') || move.flags.includes('q')) {
    const base = move.color === 'w' ? 0 : 56
    const castleFrom = base + (move.flags.includes('k') ? 7 : 0)
    const castleTo = base + (move.flags.includes('k') ? 5 : 3)
    const castleCode = mirror[castleFrom] as string
    const index = CODE_INDEX[castleCode]
    mirror[castleFrom] = null
    mirror[castleTo] = castleCode
    whiteScore -= signedValue(castleCode, castleFrom)
    whiteScore += signedValue(castleCode, castleTo)
    hashLo ^= Z_LO[index][castleFrom] ^ Z_LO[index][castleTo]
    hashHi ^= Z_HI[index][castleFrom] ^ Z_HI[index][castleTo]
    frame.castleFrom = castleFrom
    frame.castleTo = castleTo
    frame.castleCode = castleCode
  }

  let mask = castleMask
  if (code === 'K') mask &= ~3
  if (code === 'k') mask &= ~12
  if (code === 'R') {
    if (from === 0) mask &= ~2
    if (from === 7) mask &= ~1
  }
  if (code === 'r') {
    if (from === 56) mask &= ~8
    if (from === 63) mask &= ~4
  }
  if (frame.capturedCode === 'R') {
    if (frame.capturedSquare === 0) mask &= ~2
    if (frame.capturedSquare === 7) mask &= ~1
  }
  if (frame.capturedCode === 'r') {
    if (frame.capturedSquare === 56) mask &= ~8
    if (frame.capturedSquare === 63) mask &= ~4
  }
  castleMask = mask

  epSquare = move.flags.includes('b') ? (move.color === 'w' ? to - 8 : to + 8) : -1
  side = side === 'w' ? 'b' : 'w'

  hashLo ^=
    Z_CASTLE_LO[previousMask] ^
    Z_CASTLE_LO[mask] ^
    (previousEp >= 0 ? Z_EP_LO[previousEp] : 0) ^
    (epSquare >= 0 ? Z_EP_LO[epSquare] : 0) ^
    Z_SIDE_LO
  hashHi ^=
    Z_CASTLE_HI[previousMask] ^
    Z_CASTLE_HI[mask] ^
    (previousEp >= 0 ? Z_EP_HI[previousEp] : 0) ^
    (epSquare >= 0 ? Z_EP_HI[epSquare] : 0) ^
    Z_SIDE_HI
}

function revert() {
  const frame = frames.pop()
  if (!frame) return
  if (frame.castleFrom >= 0) {
    mirror[frame.castleFrom] = frame.castleCode
    mirror[frame.castleTo] = null
  }
  mirror[frame.from] = frame.code
  mirror[frame.to] = null
  if (frame.capturedSquare >= 0) mirror[frame.capturedSquare] = frame.capturedCode
  whiteScore = frame.previousScore
  hashLo = frame.previousLo
  hashHi = frame.previousHi
  castleMask = frame.previousMask
  epSquare = frame.previousEp
  side = side === 'w' ? 'b' : 'w'
}

function evaluate(): number {
  return side === 'w' ? whiteScore : -whiteScore
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

type Entry = { check: number; depth: number; score: number; flag: 0 | 1 | 2; move: Move | null }
const table = new Map<number, Entry>()

function captureScore(move: Move) {
  const gain = move.captured ? VALUES[move.captured] * 10 - VALUES[move.piece] : 0
  return gain + (move.promotion ? 800 : 0)
}

const killers: (Move | null)[][] = []
const history = new Int32Array(64 * 64)

function ordered(moves: Move[], first: Move | null, ply: number) {
  const quietKillers = killers[ply] ?? []
  const scored = moves.map((move) => {
    let score = 0
    if (move === first) score = 1_000_000
    else if (move.captured || move.promotion) score = 100_000 + captureScore(move)
    else if (move === quietKillers[0]) score = 90_000
    else if (move === quietKillers[1]) score = 80_000
    else score = history[squareIndex(move.from) * 64 + squareIndex(move.to)]
    return { move, score }
  })
  scored.sort((a, b) => b.score - a.score)
  return scored.map((entry) => entry.move)
}

function quiescence(chess: Chess, alpha: number, beta: number, depth: number): number {
  if (aborted) return 0
  nodes += 1
  const stand = evaluate()
  if (depth === 0) return stand
  if (stand >= beta) return beta
  if (stand > alpha) alpha = stand
  const captures = ordered(
    chess.moves({ verbose: true }).filter((move) => move.captured || move.promotion),
    null,
    0,
  )
  for (const move of captures) {
    // A capture that cannot lift the score to alpha is not worth searching.
    if (move.captured && stand + VALUES[move.captured] + 200 < alpha) continue
    chess.move(move)
    apply(move)
    const score = -quiescence(chess, -beta, -alpha, depth - 1)
    revert()
    chess.undo()
    if (aborted) return 0
    if (score >= beta) return beta
    if (score > alpha) alpha = score
  }
  return alpha
}

function search(chess: Chess, depth: number, alpha: number, beta: number, ply: number): number {
  if (aborted) return 0
  nodes += 1
  if ((nodes & 255) === 0 && performance.now() > deadline) {
    aborted = true
    return 0
  }

  const inCheck = chess.isCheck()
  if (depth === 0) {
    // A leaf only has to prove it is not checkmate when the king is attacked;
    // otherwise the quiescence search is entered without generating moves.
    if (inCheck && chess.moves().length === 0) return -95000
    return quiescence(chess, alpha, beta, 2)
  }

  const moves = chess.moves({ verbose: true })
  if (moves.length === 0) return inCheck ? -95000 - depth * 100 : 0

  const key = hashLo
  const check = hashHi
  const hit = table.get(key)
  let firstMove: Move | null = null
  if (hit && hit.check === check) {
    firstMove = hit.move
    // Mate scores carry the depth they were found at, so they are only used for
    // move ordering; every other score can cut the search short.
    if (hit.depth >= depth && Math.abs(hit.score) < MATE_FLOOR) {
      if (hit.flag === 0) return hit.score
      if (hit.flag === 1 && hit.score >= beta) return hit.score
      if (hit.flag === 2 && hit.score <= alpha) return hit.score
    }
  }

  const startAlpha = alpha
  let best = -Infinity
  let bestMove: Move | null = null
  let searched = 0
  const candidates = ordered(moves, firstMove, ply)
  for (const move of candidates) {
    chess.move(move)
    apply(move)
    // Principal variation search: later moves only have to prove they beat the
    // first, so they are searched with a null window and re-searched on a miss.
    let score: number
    if (searched === 0) {
      score = -search(chess, depth - 1, -beta, -alpha, ply + 1)
    } else {
      score = -search(chess, depth - 1, -alpha - 1, -alpha, ply + 1)
      if (!aborted && score > alpha && score < beta) {
        score = -search(chess, depth - 1, -beta, -alpha, ply + 1)
      }
    }
    searched += 1
    revert()
    chess.undo()
    if (aborted) return 0
    if (score > best) {
      best = score
      bestMove = move
    }
    if (score > alpha) alpha = score
    if (alpha >= beta) {
      if (!move.captured) {
        const slot = (killers[ply] ??= [null, null])
        if (slot[0] !== move) {
          slot[1] = slot[0]
          slot[0] = move
        }
        history[squareIndex(move.from) * 64 + squareIndex(move.to)] += depth * depth
      }
      break
    }
  }

  if (bestMove) {
    const flag: 0 | 1 | 2 = best <= startAlpha ? 2 : best >= beta ? 1 : 0
    table.set(key, { check, depth, score: best, flag, move: bestMove })
    if (table.size > 400_000) table.clear()
  }
  return best
}

function choose(fen: string, level: Level): EngineMove | null {
  const chess = new Chess(fen)
  const legal = chess.moves({ verbose: true })
  if (legal.length === 0) return null

  const config: Config =
    level === 'casual'
      ? { depth: 2, time: 260, wild: 0.3 }
      : level === 'sharp'
        ? { depth: 3, time: 800, wild: 0.06 }
        : { depth: 5, time: 7000, wild: 0 }

  resetPosition(fen)
  table.clear()
  killers.length = 0
  history.fill(0)
  nodes = 0
  aborted = false
  const started = performance.now()
  deadline = started + config.time

  let ranked = ordered(legal, null, 0)
  let bestScore = -Infinity
  for (let depth = 1; depth <= config.depth; depth += 1) {
    const results: { move: Move; score: number }[] = []
    let alpha = -Infinity
    let complete = true
    for (const move of ranked) {
      chess.move(move)
      apply(move)
      const score = -search(chess, depth - 1, -Infinity, -alpha, 0)
      revert()
      chess.undo()
      if (aborted) {
        complete = false
        break
      }
      results.push({ move, score })
      if (score > alpha) alpha = score
    }
    if (!complete || results.length === 0) {
      aborted = false
      break
    }
    results.sort((a, b) => b.score - a.score)
    bestScore = results[0].score
    ranked = results.map((entry) => entry.move)
  }

  // A forced mate is played, never gambled: the search ranks the quickest mate
  // first, so take it over the wild move or the coin toss between the top two.
  if (bestScore >= MATE_FLOOR) return toMove(ranked[0])

  if (config.wild > 0 && Math.random() < config.wild) {
    return toMove(legal[Math.floor(Math.random() * legal.length)])
  }
  const pick = ranked[Math.floor(Math.random() * Math.min(2, ranked.length))]
  return toMove(pick)
}

function toMove(move: Move): EngineMove {
  return { from: move.from, to: move.to, promotion: move.promotion }
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null
  postMessage: (message: Response) => void
}

scope.onmessage = (event) => {
  const { id, fen, level } = event.data
  let move: EngineMove | null = null
  try {
    move = choose(fen, level)
  } catch {
    move = null
  }
  scope.postMessage({ id, move })
}
