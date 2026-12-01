export type Level = 'casual' | 'sharp' | 'ruthless'
export type EngineMove = { from: string; to: string; promotion?: string }
export type Config = { depth: number; time: number; wild: number }

// ---------------------------------------------------------------------------
// Board
//
// The position lives in a 0x88 array so every square test is a single mask.
// Pieces are `type | colour-bit`, which keeps "what is on this square" and
// "whose is it" one lookup. chess.js still owns the game rules in the app; this
// is only what the search needs, and it generates and applies moves itself
// because rebuilding a chess.js position dominated the search.
// ---------------------------------------------------------------------------

const WHITE = 0
const BLACK = 8

const PAWN = 1
const KNIGHT = 2
const BISHOP = 3
const ROOK = 4
const QUEEN = 5
const KING = 6

const VALUES = [0, 100, 320, 335, 500, 900, 0]

// Piece-square tables, written from White's point of view with the top row
// being rank 8. Black reads the mirrored row.
const TABLES: number[][] = [
  [],
  [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
]

const CHAR_OF_TYPE = ['', 'p', 'n', 'b', 'r', 'q', 'k']

// Move flags.
const CAPTURE = 1
const EP = 2
const CASTLE_KING = 4
const CASTLE_QUEEN = 8
const DOUBLE_PUSH = 16
const PROMOTION = 32

const MATE = 95000
// Scores at or above this mean the engine has a forced mate; such a score must
// never be traded for variety, because a mate wins on the spot.
const MATE_FLOOR = 90000

const board = new Int8Array(128)
let side = WHITE
let castling = 0
let epSquare = -1
let halfmove = 0
let fullmove = 1
let whiteScore = 0
let hashLo = 0
let hashHi = 0
const kingSquare = [4, 116]

let deadline = 0
let aborted = false
let nodes = 0
let depthReached = 0

const squareIndex = (square: number) => ((square >> 4) << 3) | (square & 7)

function squareName(square: number): string {
  return String.fromCharCode(97 + (square & 7), 49 + (square >> 4))
}

function parseSquare(name: string): number {
  return name.charCodeAt(0) - 97 + (name.charCodeAt(1) - 49) * 16
}

function pieceIndex(piece: number): number {
  return (piece & 7) - 1 + ((piece & 8) === BLACK ? 6 : 0)
}

// Value of a piece on a square, positive for White.
function signedValue(type: number, colour: number, square: number): number {
  const rank = square >> 4
  const file = square & 7
  const tableIndex = colour === WHITE ? (7 - rank) * 8 + file : rank * 8 + file
  const value = VALUES[type] + TABLES[type][tableIndex]
  return colour === WHITE ? value : -value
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

// ---------------------------------------------------------------------------
// Position
// ---------------------------------------------------------------------------

export function resetPosition(fen: string) {
  board.fill(0)
  castling = 0
  epSquare = -1
  halfmove = 0
  fullmove = 1
  whiteScore = 0
  hashLo = 0
  hashHi = 0
  undoCount = 0

  const [placement, turn, rights = '-', ep = '-', half, full] = fen.split(' ')
  side = turn === 'b' ? BLACK : WHITE
  epSquare = ep && ep !== '-' ? parseSquare(ep) : -1
  halfmove = half ? Number(half) : 0
  fullmove = full ? Number(full) : 1
  if (rights.includes('K')) castling |= 1
  if (rights.includes('Q')) castling |= 2
  if (rights.includes('k')) castling |= 4
  if (rights.includes('q')) castling |= 8

  let rank = 7
  let file = 0
  for (const char of placement) {
    if (char === '/') {
      rank -= 1
      file = 0
    } else if (char >= '1' && char <= '8') {
      file += Number(char)
    } else {
      const colour = char === char.toUpperCase() ? WHITE : BLACK
      const type = CHAR_OF_TYPE.indexOf(char.toLowerCase())
      const piece = type | colour
      const square = rank * 16 + file
      board[square] = piece
      whiteScore += signedValue(type, colour, square)
      const index = pieceIndex(piece)
      hashLo = (hashLo ^ Z_LO[index][squareIndex(square)]) >>> 0
      hashHi = (hashHi ^ Z_HI[index][squareIndex(square)]) >>> 0
      if (type === KING) kingSquare[colour === WHITE ? 0 : 1] = square
      file += 1
    }
  }

  hashLo = (hashLo ^ Z_CASTLE_LO[castling] ^ (epSquare >= 0 ? Z_EP_LO[squareIndex(epSquare)] : 0)) >>> 0
  hashHi = (hashHi ^ Z_CASTLE_HI[castling] ^ (epSquare >= 0 ? Z_EP_HI[squareIndex(epSquare)] : 0)) >>> 0
  if (side === BLACK) {
    hashLo = (hashLo ^ Z_SIDE_LO) >>> 0
    hashHi = (hashHi ^ Z_SIDE_HI) >>> 0
  }
}

export function toFen(): string {
  let placement = ''
  for (let rank = 7; rank >= 0; rank -= 1) {
    let empty = 0
    for (let file = 0; file < 8; file += 1) {
      const piece = board[rank * 16 + file]
      if (piece === 0) {
        empty += 1
        continue
      }
      if (empty > 0) {
        placement += empty
        empty = 0
      }
      const char = CHAR_OF_TYPE[piece & 7]
      placement += (piece & 8) === BLACK ? char : char.toUpperCase()
    }
    if (empty > 0) placement += empty
    if (rank > 0) placement += '/'
  }
  const rights =
    (castling & 1 ? 'K' : '') +
    (castling & 2 ? 'Q' : '') +
    (castling & 4 ? 'k' : '') +
    (castling & 8 ? 'q' : '')
  const ep = epSquare >= 0 ? squareName(epSquare) : '-'
  return `${placement} ${side === BLACK ? 'b' : 'w'} ${rights || '-'} ${ep} ${halfmove} ${fullmove}`
}

const KNIGHT_STEPS = [33, 31, 18, 14, -14, -18, -31, -33]
const KING_STEPS = [17, 16, 15, 1, -1, -15, -16, -17]
const BISHOP_STEPS = [17, 15, -15, -17]
const ROOK_STEPS = [16, 1, -1, -16]

function isAttacked(square: number, by: number): boolean {
  // A white pawn attacks the squares 15 and 17 above it, a black pawn the same
  // offsets below it, so the attacker is found by stepping back along its own
  // direction.
  const pawn = PAWN | by
  const back = by === WHITE ? -1 : 1
  if (!((square + back * 15) & 0x88) && board[square + back * 15] === pawn) return true
  if (!((square + back * 17) & 0x88) && board[square + back * 17] === pawn) return true
  const knight = KNIGHT | by
  for (let i = 0; i < 8; i += 1) {
    const target = square + KNIGHT_STEPS[i]
    if (target & 0x88) continue
    if (board[target] === knight) return true
  }
  const king = KING | by
  for (let i = 0; i < 8; i += 1) {
    const target = square + KING_STEPS[i]
    if (target & 0x88) continue
    if (board[target] === king) return true
  }
  const rook = ROOK | by
  const queen = QUEEN | by
  for (let i = 0; i < 4; i += 1) {
    let target = square + ROOK_STEPS[i]
    while (!(target & 0x88)) {
      const piece = board[target]
      if (piece !== 0) {
        if (piece === rook || piece === queen) return true
        break
      }
      target += ROOK_STEPS[i]
    }
  }
  const bishop = BISHOP | by
  for (let i = 0; i < 4; i += 1) {
    let target = square + BISHOP_STEPS[i]
    while (!(target & 0x88)) {
      const piece = board[target]
      if (piece !== 0) {
        if (piece === bishop || piece === queen) return true
        break
      }
      target += BISHOP_STEPS[i]
    }
  }
  return false
}

function inCheck(): boolean {
  return isAttacked(kingSquare[side === WHITE ? 0 : 1], side ^ 8)
}

// Pseudo-legal moves; the search drops the ones that leave the king attacked.
function generateMoves(list: number[]): void {
  list.length = 0
  const us = side
  const them = us ^ 8
  const forward = us === WHITE ? 16 : -16
  const startRank = us === WHITE ? 1 : 6
  const lastRank = us === WHITE ? 7 : 0
  const promotionRank = lastRank

  for (let square = 0; square < 128; square += 1) {
    if (square & 0x88) {
      square += 7
      continue
    }
    const piece = board[square]
    if (piece === 0 || (piece & 8) !== us) continue
    const type = piece & 7

    if (type === PAWN) {
      const one = square + forward
      if (!(one & 0x88) && board[one] === 0) {
        if (one >> 4 === promotionRank) {
          for (let promo = QUEEN; promo >= KNIGHT; promo -= 1) {
            list.push(square | (one << 7) | (promo << 14) | (PROMOTION << 17))
          }
        } else {
          list.push(square | (one << 7))
          if (square >> 4 === startRank) {
            const two = one + forward
            if (!(two & 0x88) && board[two] === 0) {
              list.push(square | (two << 7) | (DOUBLE_PUSH << 17))
            }
          }
        }
      }
      const captures = us === WHITE ? [15, 17] : [-15, -17]
      for (const delta of captures) {
        const target = square + delta
        if (target & 0x88) continue
        const victim = board[target]
        if (victim !== 0 && (victim & 8) === them) {
          if (target >> 4 === promotionRank) {
            for (let promo = QUEEN; promo >= KNIGHT; promo -= 1) {
              list.push(square | (target << 7) | (promo << 14) | ((CAPTURE | PROMOTION) << 17))
            }
          } else {
            list.push(square | (target << 7) | (CAPTURE << 17))
          }
        } else if (victim === 0 && target === epSquare) {
          list.push(square | (target << 7) | ((CAPTURE | EP) << 17))
        }
      }
      continue
    }

    if (type === KNIGHT) {
      for (let i = 0; i < 8; i += 1) {
        const target = square + KNIGHT_STEPS[i]
        if (target & 0x88) continue
        const victim = board[target]
        if (victim !== 0 && (victim & 8) === us) continue
        list.push(square | (target << 7) | (victim === 0 ? 0 : CAPTURE << 17))
      }
      continue
    }

    if (type === KING) {
      for (let i = 0; i < 8; i += 1) {
        const target = square + KING_STEPS[i]
        if (target & 0x88) continue
        const victim = board[target]
        if (victim !== 0 && (victim & 8) === us) continue
        list.push(square | (target << 7) | (victim === 0 ? 0 : CAPTURE << 17))
      }
      const home = us === WHITE ? 4 : 116
      if (square === home) {
        const kingBit = us === WHITE ? 1 : 4
        const queenBit = us === WHITE ? 2 : 8
        if (
          castling & kingBit &&
          board[home + 1] === 0 &&
          board[home + 2] === 0 &&
          board[home + 3] === (ROOK | us) &&
          !isAttacked(home, them) &&
          !isAttacked(home + 1, them) &&
          !isAttacked(home + 2, them)
        ) {
          list.push(square | ((home + 2) << 7) | (CASTLE_KING << 17))
        }
        if (
          castling & queenBit &&
          board[home - 1] === 0 &&
          board[home - 2] === 0 &&
          board[home - 3] === 0 &&
          board[home - 4] === (ROOK | us) &&
          !isAttacked(home, them) &&
          !isAttacked(home - 1, them) &&
          !isAttacked(home - 2, them)
        ) {
          list.push(square | ((home - 2) << 7) | (CASTLE_QUEEN << 17))
        }
      }
      continue
    }

    const steps = type === BISHOP ? BISHOP_STEPS : type === ROOK ? ROOK_STEPS : KING_STEPS
    for (let i = 0; i < steps.length; i += 1) {
      let target = square + steps[i]
      while (!(target & 0x88)) {
        const victim = board[target]
        if (victim === 0) {
          list.push(square | (target << 7))
        } else {
          if ((victim & 8) === them) list.push(square | (target << 7) | (CAPTURE << 17))
          break
        }
        target += steps[i]
      }
    }
  }
}

// Undo record: move, captured, castling, ep, hash lo/hi, score, clocks.
const UNDO_STRIDE = 9
const undoStack = new Int32Array(UNDO_STRIDE * 4096)
let undoCount = 0

const moveFrom = (move: number) => move & 127
const moveTo = (move: number) => (move >> 7) & 127
const movePromotion = (move: number) => (move >> 14) & 7

export function makeMove(move: number): void {
  const base = undoCount * UNDO_STRIDE
  undoCount += 1
  undoStack[base] = move
  undoStack[base + 2] = castling
  undoStack[base + 3] = epSquare
  undoStack[base + 4] = hashLo | 0
  undoStack[base + 5] = hashHi | 0
  undoStack[base + 6] = whiteScore
  undoStack[base + 7] = halfmove
  undoStack[base + 8] = fullmove

  const from = move & 127
  const to = (move >> 7) & 127
  const promo = (move >> 14) & 7
  const flags = move >> 17
  const piece = board[from]
  const type = piece & 7
  const us = piece & 8
  const them = us ^ 8

  let capturedSquare = -1
  if (flags & CAPTURE) capturedSquare = flags & EP ? (us === WHITE ? to - 16 : to + 16) : to
  const victim = capturedSquare >= 0 ? board[capturedSquare] : 0
  undoStack[base + 1] = victim

  if (victim !== 0) {
    const victimType = victim & 7
    board[capturedSquare] = 0
    whiteScore -= signedValue(victimType, victim & 8, capturedSquare)
    const index = pieceIndex(victim)
    hashLo = (hashLo ^ Z_LO[index][squareIndex(capturedSquare)]) >>> 0
    hashHi = (hashHi ^ Z_HI[index][squareIndex(capturedSquare)]) >>> 0
  }

  board[from] = 0
  whiteScore -= signedValue(type, us, from)
  let index = pieceIndex(piece)
  hashLo = (hashLo ^ Z_LO[index][squareIndex(from)]) >>> 0
  hashHi = (hashHi ^ Z_HI[index][squareIndex(from)]) >>> 0

  const placed = promo !== 0 ? promo | us : piece
  board[to] = placed
  whiteScore += signedValue(placed & 7, us, to)
  index = pieceIndex(placed)
  hashLo = (hashLo ^ Z_LO[index][squareIndex(to)]) >>> 0
  hashHi = (hashHi ^ Z_HI[index][squareIndex(to)]) >>> 0

  if (type === KING) kingSquare[us === WHITE ? 0 : 1] = to

  if (flags & (CASTLE_KING | CASTLE_QUEEN)) {
    const rookFrom = from + (flags & CASTLE_KING ? 3 : -4)
    const rookTo = from + (flags & CASTLE_KING ? 1 : -1)
    const rook = board[rookFrom]
    board[rookFrom] = 0
    board[to - (flags & CASTLE_KING ? 1 : -1)] = rook
    index = pieceIndex(rook)
    hashLo = (hashLo ^ Z_LO[index][squareIndex(rookFrom)] ^ Z_LO[index][squareIndex(rookTo)]) >>> 0
    hashHi = (hashHi ^ Z_HI[index][squareIndex(rookFrom)] ^ Z_HI[index][squareIndex(rookTo)]) >>> 0
    whiteScore -= signedValue(rook & 7, us, rookFrom)
    whiteScore += signedValue(rook & 7, us, rookTo)
  }

  let mask = castling
  if (type === KING) mask &= us === WHITE ? ~3 : ~12
  if (type === ROOK) {
    if (from === 0) mask &= ~2
    else if (from === 7) mask &= ~1
    else if (from === 112) mask &= ~8
    else if (from === 119) mask &= ~4
  }
  if (capturedSquare === 0) mask &= ~2
  else if (capturedSquare === 7) mask &= ~1
  else if (capturedSquare === 112) mask &= ~8
  else if (capturedSquare === 119) mask &= ~4
  castling = mask

  const nextEp = flags & DOUBLE_PUSH ? (from + to) >> 1 : -1

  hashLo =
    (hashLo ^
      Z_CASTLE_LO[undoStack[base + 2]] ^
      Z_CASTLE_LO[mask] ^
      (undoStack[base + 3] >= 0 ? Z_EP_LO[squareIndex(undoStack[base + 3])] : 0) ^
      (nextEp >= 0 ? Z_EP_LO[squareIndex(nextEp)] : 0) ^
      Z_SIDE_LO) >>>
    0
  hashHi =
    (hashHi ^
      Z_CASTLE_HI[undoStack[base + 2]] ^
      Z_CASTLE_HI[mask] ^
      (undoStack[base + 3] >= 0 ? Z_EP_HI[squareIndex(undoStack[base + 3])] : 0) ^
      (nextEp >= 0 ? Z_EP_HI[squareIndex(nextEp)] : 0) ^
      Z_SIDE_HI) >>>
    0

  epSquare = nextEp
  halfmove = type === PAWN || victim !== 0 ? 0 : (undoStack[base + 7] as number) + 1
  if (us === BLACK) fullmove = (undoStack[base + 8] as number) + 1
  side = them
}

export function unmakeMove(): void {
  if (undoCount === 0) return
  undoCount -= 1
  const base = undoCount * UNDO_STRIDE
  const move = undoStack[base]
  const captured = undoStack[base + 1]
  const from = move & 127
  const to = (move >> 7) & 127
  const flags = move >> 17
  const promo = (move >> 14) & 7
  const placed = board[to]
  const us = placed & 8
  const type = placed & 7

  board[to] = 0
  board[from] = promo !== 0 ? PAWN | us : placed
  if (captured !== 0) {
    const capturedSquare = flags & EP ? (us === WHITE ? to - 16 : to + 16) : to
    board[capturedSquare] = captured
  }
  if (flags & (CASTLE_KING | CASTLE_QUEEN)) {
    const rookFrom = from + (flags & CASTLE_KING ? 3 : -4)
    const rookTo = from + (flags & CASTLE_KING ? 1 : -1)
    board[rookFrom] = board[rookTo]
    board[rookTo] = 0
  }
  if (type === KING) kingSquare[us === WHITE ? 0 : 1] = from

  whiteScore = undoStack[base + 6]
  hashLo = undoStack[base + 4] >>> 0
  hashHi = undoStack[base + 5] >>> 0
  castling = undoStack[base + 2]
  epSquare = undoStack[base + 3]
  halfmove = undoStack[base + 7]
  fullmove = undoStack[base + 8]
  side = us
}

export function evaluate(): number {
  return side === WHITE ? whiteScore : -whiteScore
}

export function legalMoves(): number[] {
  const pseudo = moveList(200)
  generateMoves(pseudo)
  const legal: number[] = []
  const home = side === WHITE ? 0 : 1
  const them = side ^ 8
  for (let i = 0; i < pseudo.length; i += 1) {
    const move = pseudo[i]
    makeMove(move)
    if (!isAttacked(kingSquare[home], them)) legal.push(move)
    unmakeMove()
  }
  return legal
}

export function positionKey(): { lo: number; hi: number } {
  return { lo: hashLo, hi: hashHi }
}

export function mirrorBoard(): string[] {
  const squares: string[] = new Array(64).fill('')
  for (let square = 0; square < 128; square += 1) {
    if (square & 0x88) {
      square += 7
      continue
    }
    const piece = board[square]
    if (piece === 0) continue
    const char = CHAR_OF_TYPE[piece & 7]
    squares[squareIndex(square)] = (piece & 8) === BLACK ? char : char.toUpperCase()
  }
  return squares
}

export function sideToMove(): 'w' | 'b' {
  return side === BLACK ? 'b' : 'w'
}

export function searchDepthReached(): number {
  return depthReached
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

type Entry = { check: number; depth: number; score: number; flag: 0 | 1 | 2; move: number }
const table = new Map<number, Entry>()

const moveLists: number[][] = []
function moveList(ply: number): number[] {
  return (moveLists[ply] ??= [])
}

const killerMoves: (number[] | undefined)[] = []
const history = new Int32Array(128 * 128)

function captureGain(move: number): number {
  const flags = move >> 17
  if (!(flags & (CAPTURE | PROMOTION))) return 0
  const victim = flags & EP ? PAWN : board[(move >> 7) & 127] & 7
  const mover = board[move & 127] & 7
  return VALUES[victim] * 10 - VALUES[mover] + (flags & PROMOTION ? 800 : 0)
}

function ordered(moves: number[], first: number, ply: number): number[] {
  const killers = killerMoves[ply]
  const scored: { move: number; score: number }[] = []
  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i]
    let score: number
    if (move === first) score = 1_000_000
    else if (move >> 17 & (CAPTURE | PROMOTION)) score = 100_000 + captureGain(move)
    else if (killers && move === killers[0]) score = 90_000
    else if (killers && move === killers[1]) score = 80_000
    else score = history[(move & 127) * 128 + ((move >> 7) & 127)]
    scored.push({ move, score })
  }
  scored.sort((a, b) => b.score - a.score)
  const out: number[] = new Array(scored.length)
  for (let i = 0; i < scored.length; i += 1) out[i] = scored[i].move
  return out
}

function quiescence(alpha: number, beta: number, depth: number, ply: number): number {
  if (aborted) return 0
  nodes += 1
  if ((nodes & 255) === 0 && performance.now() > deadline) {
    aborted = true
    return 0
  }
  const stand = evaluate()
  if (depth <= 0) return stand
  if (stand >= beta) return beta
  if (stand > alpha) alpha = stand

  const all = moveList(ply)
  generateMoves(all)
  const captures: number[] = []
  for (let i = 0; i < all.length; i += 1) {
    if (all[i] >> 17 & (CAPTURE | PROMOTION)) captures.push(all[i])
  }
  const candidates = ordered(captures, 0, ply)
  const home = side === WHITE ? 0 : 1
  const them = side ^ 8
  for (let i = 0; i < candidates.length; i += 1) {
    const move = candidates[i]
    const flags = move >> 17
    // A capture that cannot lift the score to alpha is not worth searching.
    if (flags & CAPTURE && !(flags & EP) && stand + VALUES[board[(move >> 7) & 127] & 7] + 200 < alpha) {
      continue
    }
    makeMove(move)
    if (isAttacked(kingSquare[home], them)) {
      unmakeMove()
      continue
    }
    const score = -quiescence(-beta, -alpha, depth - 1, ply + 1)
    unmakeMove()
    if (aborted) return 0
    if (score >= beta) return beta
    if (score > alpha) alpha = score
  }
  return alpha
}

function search(depth: number, alpha: number, beta: number, ply: number): number {
  if (aborted) return 0
  nodes += 1
  if ((nodes & 255) === 0 && performance.now() > deadline) {
    aborted = true
    return 0
  }

  const checking = inCheck()
  const us = side
  const them = us ^ 8
  const home = us === WHITE ? 0 : 1

  if (depth <= 0) {
    if (checking) {
      // Only a side in check has to prove it has a reply at the horizon.
      const replies = moveList(ply)
      generateMoves(replies)
      for (let i = 0; i < replies.length; i += 1) {
        makeMove(replies[i])
        const safe = !isAttacked(kingSquare[home], them)
        unmakeMove()
        if (safe) return quiescence(alpha, beta, 2, ply + 1)
      }
      return -MATE + ply
    }
    return quiescence(alpha, beta, 2, ply + 1)
  }

  const key = hashLo
  const check = hashHi
  const hit = table.get(key)
  let firstMove = 0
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

  const moves = moveList(ply)
  generateMoves(moves)
  const candidates = ordered(moves, firstMove, ply)

  const startAlpha = alpha
  let best = -Infinity
  let bestMove = 0
  let searched = 0
  let legal = 0

  for (let i = 0; i < candidates.length; i += 1) {
    const move = candidates[i]
    makeMove(move)
    if (isAttacked(kingSquare[home], them)) {
      unmakeMove()
      continue
    }
    legal += 1
    // Principal variation search: later moves only have to prove they beat the
    // first, so they are searched with a null window and re-searched on a miss.
    let score: number
    if (searched === 0) {
      score = -search(depth - 1, -beta, -alpha, ply + 1)
    } else {
      score = -search(depth - 1, -alpha - 1, -alpha, ply + 1)
      if (!aborted && score > alpha && score < beta) {
        score = -search(depth - 1, -beta, -alpha, ply + 1)
      }
    }
    searched += 1
    unmakeMove()
    if (aborted) return 0
    if (score > best) {
      best = score
      bestMove = move
    }
    if (score > alpha) alpha = score
    if (alpha >= beta) {
      if (!(move >> 17 & CAPTURE)) {
        const slot = (killerMoves[ply] ??= [0, 0])
        if (slot[0] !== move) {
          slot[1] = slot[0]
          slot[0] = move
        }
        history[(move & 127) * 128 + ((move >> 7) & 127)] += depth * depth
      }
      break
    }
  }

  if (legal === 0) return checking ? -MATE + ply : 0

  if (bestMove !== 0) {
    const flag: 0 | 1 | 2 = best <= startAlpha ? 2 : best >= beta ? 1 : 0
    table.set(key, { check, depth, score: best, flag, move: bestMove })
    if (table.size > 400_000) table.clear()
  }
  return best
}

export function toMove(move: number): EngineMove {
  const promo = movePromotion(move)
  const result: EngineMove = { from: squareName(moveFrom(move)), to: squareName(moveTo(move)) }
  if (promo !== 0) result.promotion = CHAR_OF_TYPE[promo]
  return result
}

export function choose(fen: string, level: Level, override?: Partial<Config>): EngineMove | null {
  resetPosition(fen)
  const roots = legalMoves()
  if (roots.length === 0) return null

  const config: Config = {
    ...(level === 'casual'
      ? { depth: 2, time: 260, wild: 0.3 }
      : level === 'sharp'
        ? { depth: 3, time: 800, wild: 0.06 }
        : { depth: 5, time: 7000, wild: 0 }),
    ...override,
  }

  resetPosition(fen)
  table.clear()
  killerMoves.length = 0
  history.fill(0)
  nodes = 0
  aborted = false
  depthReached = 0
  const started = performance.now()
  deadline = started + config.time

  let ranked = ordered(roots, 0, 0)
  let bestScore = -Infinity
  for (let depth = 1; depth <= config.depth; depth += 1) {
    const results: { move: number; score: number }[] = []
    let alpha = -Infinity
    let complete = true
    for (let i = 0; i < ranked.length; i += 1) {
      const move = ranked[i]
      makeMove(move)
      const score = -search(depth - 1, -Infinity, -alpha, 1)
      unmakeMove()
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
    depthReached = depth
  }

  // A forced mate is played, never gambled: the search ranks the quickest mate
  // first, so take it over the wild move or the coin toss between the top two.
  if (bestScore >= MATE_FLOOR) return toMove(ranked[0])

  if (config.wild > 0 && Math.random() < config.wild) {
    return toMove(roots[Math.floor(Math.random() * roots.length)])
  }
  const pick = ranked[Math.floor(Math.random() * Math.min(2, ranked.length))]
  return toMove(pick)
}
