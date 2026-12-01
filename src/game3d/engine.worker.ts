import { Chess, type Move, type PieceSymbol } from 'chess.js'

type Level = 'casual' | 'sharp' | 'ruthless'
type Request = { id: number; fen: string; level: Level }
type EngineMove = { from: string; to: string; promotion?: string }
type Config = { depth: number; time: number; wild: number; guard?: number }
type Response = { id: number; move: EngineMove | null }

// A pass costs roughly this many times the one before it. Used to price the
// next pass from the one just timed, so the decision follows the measured cost
// of the position rather than a fixed slice of the clock.
const PASS_GROWTH = 2.4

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

let deadline = 0
let aborted = false
let nodes = 0

function evaluate(chess: Chess) {
  let white = 0
  const board = chess.board()
  for (let row = 0; row < 8; row += 1) {
    for (let file = 0; file < 8; file += 1) {
      const piece = board[row][file]
      if (!piece) continue
      const rank = 8 - row
      const tableIndex = piece.color === 'w' ? (8 - rank) * 8 + file : (rank - 1) * 8 + file
      const value = VALUES[piece.type] + TABLES[piece.type][tableIndex]
      white += piece.color === 'w' ? value : -value
    }
  }
  return chess.turn() === 'w' ? white : -white
}

function captureScore(move: Move) {
  const gain = move.captured ? VALUES[move.captured] * 10 - VALUES[move.piece] : 0
  return gain + (move.promotion ? 800 : 0)
}

function ordered(moves: Move[]) {
  return [...moves].sort((a, b) => captureScore(b) - captureScore(a))
}

function quiescence(chess: Chess, alpha: number, beta: number, depth: number): number {
  if (aborted) return 0
  const stand = evaluate(chess)
  if (depth === 0) return stand
  if (stand >= beta) return beta
  if (stand > alpha) alpha = stand
  const captures = ordered(
    chess.moves({ verbose: true }).filter((move) => move.captured || move.promotion),
  )
  for (const move of captures) {
    chess.move(move)
    const score = -quiescence(chess, -beta, -alpha, depth - 1)
    chess.undo()
    if (aborted) return 0
    if (score >= beta) return beta
    if (score > alpha) alpha = score
  }
  return alpha
}

function search(chess: Chess, depth: number, alpha: number, beta: number): number {
  if (aborted) return 0
  nodes += 1
  if ((nodes & 1023) === 0 && performance.now() > deadline) {
    aborted = true
    return 0
  }

  const moves = chess.moves({ verbose: true })
  if (moves.length === 0) return chess.isCheckmate() ? -95000 - depth * 100 : 0
  if (depth === 0) return quiescence(chess, alpha, beta, 2)

  let best = -Infinity
  for (const move of ordered(moves)) {
    chess.move(move)
    const score = -search(chess, depth - 1, -beta, -alpha)
    chess.undo()
    if (aborted) return 0
    if (score > best) best = score
    if (score > alpha) alpha = score
    if (alpha >= beta) break
  }
  return best
}

// Scores at or above this mean the engine has a forced mate; such a score must
// never be traded for variety, because a mate wins on the spot.
const MATE_FLOOR = 90000

// The deep budget is a latency target, so it has to be expressed in the units of
// the machine running it: the same position must make the same decision on
// hardware twice as slow. A fixed search is timed once per worker and the deep
// budget scales with it; the shallower levels keep their absolute budgets.
const DEEP_BUDGET_MS = 13000
const PROBE_FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
const PROBE_DEPTH = 2
const PROBE_REFERENCE_MS = 785
let speedFactor = 1
let calibrated = false

function calibrateSpeed() {
  if (calibrated) return
  calibrated = true
  let fastest = Infinity
  // The first run pays the JIT's compilation, so it is used to warm the code
  // path and the fastest of the runs after it is what gets timed.
  for (let run = 0; run < 3; run += 1) {
    const probe = new Chess(PROBE_FEN)
    nodes = 0
    aborted = false
    deadline = Infinity
    const taken = performance.now()
    search(probe, PROBE_DEPTH, -Infinity, Infinity)
    if (run > 0) fastest = Math.min(fastest, performance.now() - taken)
  }
  speedFactor = Math.min(3, Math.max(0.5, fastest / PROBE_REFERENCE_MS))
}

function choose(fen: string, level: Level): EngineMove | null {
  const chess = new Chess(fen)
  const legal = chess.moves({ verbose: true })
  if (legal.length === 0) return null

  // A fifth ply is only affordable where the tree is small, and that is also the
  // only place it earns the wait: mates are found on a sparse board, while a
  // crowded one burns the whole budget without reaching the deeper pass.
  const pieces = fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length

  if (level === 'ruthless') calibrateSpeed()

  const config: Config =
    level === 'casual'
      ? { depth: 2, time: 260, wild: 0.3 }
      : level === 'sharp'
        ? { depth: 3, time: 800, wild: 0.06 }
        : pieces <= 8
          ? { depth: 5, time: Math.round(DEEP_BUDGET_MS * speedFactor), wild: 0, guard: PASS_GROWTH }
          : { depth: 4, time: 1900, wild: 0 }

  nodes = 0
  aborted = false
  const started = performance.now()
  deadline = started + config.time

  let ranked = ordered(legal)
  let bestScore = -Infinity
  let lastPass = 0
  for (let depth = 1; depth <= config.depth; depth += 1) {
    // Price the next pass from the one just timed: if several times that cost no
    // longer fits the budget, the pass cannot land and starting it would only
    // stall the move in hand. Only the deep endgame pass guards, so the shallower
    // levels keep their original iteration behaviour.
    if (config.guard && lastPass * config.guard > config.time - (performance.now() - started)) {
      break
    }
    const passStart = performance.now()
    const results: { move: Move; score: number }[] = []
    let alpha = -Infinity
    let complete = true
    for (const move of ranked) {
      chess.move(move)
      const score = -search(chess, depth - 1, -Infinity, -alpha)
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
    lastPass = performance.now() - passStart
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
