import type { Color, PieceSymbol, Square } from 'chess.js'

/** Height of the playing surface. Pieces stand on this plane. */
export const BOARD_Y = 0.18

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const
export const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const

export type VisualPiece = {
  id: string
  square: Square
  type: PieceSymbol
  color: Color
}

export type Phase = 'approach' | 'clash' | 'fall' | 'travel'

export type FallenPiece = {
  id: string
  type: PieceSymbol
  color: Color
  position: [number, number, number]
  rotation: [number, number, number]
}

export type Anim = {
  phase: Phase
  since: number
  mainId: string
  movers: { id: string; from: Square; to: Square }[]
  defender?: {
    id: string
    square: Square
    rest: Pick<FallenPiece, 'position' | 'rotation'>
  }
}

export function squarePos(square: Square): [number, number, number] {
  const file = square.charCodeAt(0) - 97
  const rank = Number(square[1]) - 1
  return [file - 3.5, BOARD_Y, 3.5 - rank]
}
