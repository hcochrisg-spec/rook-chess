import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js'
import * as THREE from 'three'
import { Canvas } from '@react-three/fiber'
import { Scene } from './Scene'
import { squarePos, type Anim, type FallenPiece, type Phase, type VisualPiece } from './layout'

type Level = 'casual' | 'sharp' | 'ruthless'
type EngineMove = { from: string; to: string; promotion?: string }
type Outcome = { title: string; detail: string }

const LEVELS: { id: Level; label: string }[] = [
  { id: 'casual', label: 'Casual' },
  { id: 'sharp', label: 'Sharp' },
  { id: 'ruthless', label: 'Ruthless' },
]

const GLYPH: Record<PieceSymbol, string> = {
  p: '♟',
  n: '♞',
  b: '♝',
  r: '♜',
  q: '♛',
  k: '♚',
}

const PROMO_LABEL: Record<'q' | 'r' | 'b' | 'n', string> = {
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
}

let pieceCounter = 0
function makeId() {
  pieceCounter += 1
  return `piece-${pieceCounter}`
}

function initialPieces(chess: Chess): VisualPiece[] {
  const pieces: VisualPiece[] = []
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue
      pieces.push({ id: makeId(), square: cell.square, type: cell.type, color: cell.color })
    }
  }
  return pieces
}

function commitPieces(
  previous: VisualPiece[],
  chess: Chess,
  move: Move,
  mainId: string,
  rookId: string | undefined,
  rookTo: Square | undefined,
): VisualPiece[] {
  const bySquare = new Map(previous.map((piece) => [piece.square, piece]))
  const next: VisualPiece[] = []
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue
      let id: string | undefined
      if (cell.square === move.to) id = mainId
      else if (rookId && cell.square === rookTo) id = rookId
      else id = bySquare.get(cell.square)?.id
      next.push({ id: id ?? makeId(), square: cell.square, type: cell.type, color: cell.color })
    }
  }
  return next
}

function outcomeFor(chess: Chess): Outcome | null {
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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function Chess3D() {
  const gameRef = useRef<Chess | null>(null)
  if (!gameRef.current) gameRef.current = new Chess()
  const game = gameRef.current

  const [pieces, setPieces] = useState<VisualPiece[]>(() => initialPieces(game))
  const [fallen, setFallen] = useState<FallenPiece[]>([])
  const [selected, setSelected] = useState<Square | null>(null)
  const [hovered, setHovered] = useState<Square | null>(null)
  const [anim, setAnim] = useState<Anim | null>(null)
  const [fen, setFen] = useState(game.fen())
  const [level, setLevel] = useState<Level>('sharp')
  const [thinking, setThinking] = useState(false)
  const [pendingPromo, setPendingPromo] = useState<{ from: Square; to: Square } | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(null)
  const [history, setHistory] = useState<Move[]>([])

  const piecesRef = useRef(pieces)
  const fallenRef = useRef(fallen)
  const animating = useRef(false)
  const animKey = useRef(0)
  const drag = useRef({ x: 0, y: 0, moved: false })

  useEffect(() => {
    piecesRef.current = pieces
  }, [pieces])
  useEffect(() => {
    fallenRef.current = fallen
  }, [fallen])

  const workerRef = useRef<Worker | null>(null)
  const engineRequests = useRef(new Map<number, (move: EngineMove | null) => void>())
  const engineCounter = useRef(0)

  useEffect(() => {
    const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<{ id: number; move: EngineMove | null }>) => {
      const resolve = engineRequests.current.get(event.data.id)
      if (!resolve) return
      engineRequests.current.delete(event.data.id)
      resolve(event.data.move)
    }
    worker.onerror = () => {
      for (const resolve of engineRequests.current.values()) resolve(null)
      engineRequests.current.clear()
    }
    workerRef.current = worker
    return () => {
      worker.terminate()
      workerRef.current = null
      engineRequests.current.clear()
    }
  }, [])

  const askEngine = useCallback(
    (position: string, difficulty: Level) =>
      new Promise<EngineMove | null>((resolve) => {
        const worker = workerRef.current
        if (!worker) {
          resolve(null)
          return
        }
        engineCounter.current += 1
        const id = engineCounter.current
        engineRequests.current.set(id, resolve)
        worker.postMessage({ id, fen: position, level: difficulty })
      }),
    [],
  )

  const playMove = useCallback(async (move: Move) => {
    const chess = gameRef.current
    if (!chess) return
    const previous = piecesRef.current
    const mainId = previous.find((piece) => piece.square === move.from)?.id
    if (!mainId) return

    animating.current = true
    const key = animKey.current + 1
    animKey.current = key

    const isCastle = move.flags.includes('k') || move.flags.includes('q')
    const backRank = move.color === 'w' ? '1' : '8'
    const rookFrom = (move.flags.includes('k') ? `h${backRank}` : `a${backRank}`) as Square
    const rookTo = (move.flags.includes('k') ? `f${backRank}` : `d${backRank}`) as Square
    const rookId = isCastle ? previous.find((piece) => piece.square === rookFrom)?.id : undefined

    let defenderSquare: Square | undefined
    if (move.captured) {
      defenderSquare = move.flags.includes('e')
        ? (`${move.to[0]}${move.from[1]}` as Square)
        : move.to
    }
    const defender = defenderSquare
      ? previous.find((piece) => piece.square === defenderSquare)
      : undefined
    const rest = defender
      ? {
          position: [
            squarePos(defender.square)[0] * 0.9,
            -1.6,
            defender.color === 'w' ? 6.8 : -6.8,
          ] as [number, number, number],
          rotation: [
            defender.color === 'w' ? Math.PI / 2 : -Math.PI / 2,
            0.4,
            0.7,
          ] as [number, number, number],
        }
      : null

    const movers = [{ id: mainId, from: move.from, to: move.to }]
    if (rookId) movers.push({ id: rookId, from: rookFrom, to: rookTo })

    const base: Omit<Anim, 'phase' | 'since'> = {
      mainId,
      movers,
      defender: defender && rest ? { id: defender.id, square: defender.square, rest } : undefined,
    }

    const step = (phase: Phase, ms: number) => {
      setAnim({ ...base, phase, since: performance.now() })
      return sleep(ms)
    }
    const current = () => key === animKey.current

    if (base.defender) {
      await step('approach', 300)
      if (!current()) return
      await step('clash', 760)
      if (!current()) return
      await step('fall', 620)
      if (!current()) return
      await step('travel', 440)
      if (!current()) return
    } else {
      await step('travel', 440)
      if (!current()) return
    }

    setAnim(null)
    animating.current = false
    setPieces((currentPieces) =>
      commitPieces(currentPieces, chess, move, mainId, rookId, rookTo),
    )
    if (defender && rest) {
      setFallen((currentFallen) => [
        ...currentFallen,
        {
          id: defender.id,
          type: defender.type,
          color: defender.color,
          position: rest.position,
          rotation: rest.rotation,
        },
      ])
    }
    setLastMove({ from: move.from, to: move.to })
    setHistory((moves) => [...moves, move])
    setSelected(null)
    setFen(chess.fen())
    const ending = outcomeFor(chess)
    if (ending) setOutcome(ending)
  }, [])

  const playMoveRef = useRef(playMove)
  playMoveRef.current = playMove

  const clickSquare = useCallback(
    (square: Square) => {
      if (animating.current || outcome || pendingPromo) return
      const chess = gameRef.current
      if (!chess || chess.turn() !== 'w') return

      if (selected) {
        let candidates: Move[] = []
        try {
          candidates = chess
            .moves({ square: selected, verbose: true })
            .filter((move) => move.to === square)
        } catch {
          candidates = []
        }
        if (candidates.length > 0) {
          if (candidates.some((move) => move.promotion)) {
            setPendingPromo({ from: selected, to: square })
            return
          }
          try {
            const move = chess.move({ from: selected, to: square })
            void playMoveRef.current(move)
          } catch {
            setSelected(null)
          }
          return
        }
      }

      const chosen = piecesRef.current.find((piece) => piece.square === square)
      setSelected(chosen && chosen.color === 'w' ? (square === selected ? null : square) : null)
    },
    [outcome, pendingPromo, selected],
  )

  const handleSquare = useCallback(
    (square: Square) => {
      if (drag.current.moved) return
      clickSquare(square)
    },
    [clickSquare],
  )

  const promote = (piece: 'q' | 'r' | 'b' | 'n') => {
    if (!pendingPromo) return
    const chess = gameRef.current
    if (!chess) return
    try {
      const move = chess.move({ from: pendingPromo.from, to: pendingPromo.to, promotion: piece })
      setPendingPromo(null)
      void playMoveRef.current(move)
    } catch {
      setPendingPromo(null)
    }
  }

  const legalMoves = useMemo(() => {
    if (!selected || outcome) return [] as Move[]
    try {
      return game.moves({ square: selected, verbose: true })
    } catch {
      return [] as Move[]
    }
    // The position is mutable in a ref; `fen` is the render-time version stamp.
  }, [selected, outcome, fen, game])

  const targets = useMemo(() => Array.from(new Set(legalMoves.map((move) => move.to))), [legalMoves])
  const captureTargets = useMemo(
    () =>
      Array.from(
        new Set(
          legalMoves
            .filter((move) => move.captured || move.flags.includes('e'))
            .map((move) => move.to),
        ),
      ),
    [legalMoves],
  )

  useEffect(() => {
    if (anim || outcome || pendingPromo) return
    const chess = gameRef.current
    if (!chess || chess.turn() !== 'b') return
    let cancelled = false
    setThinking(true)
    const started = performance.now()

    void askEngine(chess.fen(), level).then(async (found) => {
      const wait = Math.max(0, 550 - (performance.now() - started))
      if (wait > 0) await sleep(wait)
      if (cancelled) return
      setThinking(false)
      const latest = gameRef.current
      if (!latest) return
      let move: Move | null = null
      if (found) {
        try {
          move = latest.move({
            from: found.from as Square,
            to: found.to as Square,
            promotion: found.promotion,
          })
        } catch {
          move = null
        }
      }
      if (!move) {
        const options = latest.moves({ verbose: true })
        if (options.length === 0) return
        move = latest.move(options[Math.floor(Math.random() * options.length)])
      }
      void playMoveRef.current(move)
    })

    return () => {
      cancelled = true
    }
  }, [anim, askEngine, fen, level, outcome, pendingPromo])

  const reset = useCallback(() => {
    animKey.current += 1
    animating.current = false
    const chess = new Chess()
    gameRef.current = chess
    const fresh = initialPieces(chess)
    piecesRef.current = fresh
    fallenRef.current = []
    setPieces(fresh)
    setFallen([])
    setSelected(null)
    setHovered(null)
    setAnim(null)
    setFen(chess.fen())
    setThinking(false)
    setPendingPromo(null)
    setOutcome(null)
    setLastMove(null)
    setHistory([])
  }, [])

  useEffect(() => {
    const canvas = document.querySelector('.stage canvas')
    if (!(canvas instanceof HTMLCanvasElement)) return
    const ownsPiece =
      hovered !== null &&
      pieces.some((piece) => piece.square === hovered && piece.color === 'w')
    const reachable = hovered !== null && targets.includes(hovered)
    canvas.style.cursor = ownsPiece || reachable ? 'pointer' : 'grab'
  }, [hovered, pieces, targets])

  const turn = game.turn()
  const inCheck = !outcome && !anim && game.isCheck()
  const checkSquare = inCheck
    ? (game
        .board()
        .flat()
        .find((cell) => cell && cell.type === 'k' && cell.color === turn)?.square ?? null)
    : null

  const capturedBlack = fallen.filter((piece) => piece.color === 'b').map((piece) => piece.type)
  const capturedIvory = fallen.filter((piece) => piece.color === 'w').map((piece) => piece.type)

  const moveLines = useMemo(() => {
    const lines: string[] = []
    history.forEach((move, index) => {
      if (index % 2 === 0) lines.push(`${index / 2 + 1}. ${move.san}`)
      else lines[lines.length - 1] += ` ${move.san}`
    })
    return lines.slice(-3)
  }, [history])

  const statusText = outcome
    ? outcome.title
    : thinking
      ? 'The house is thinking'
      : turn === 'w'
        ? 'Your move'
        : 'Their move'

  useEffect(() => {
    // Capture the drag from the window: OrbitControls claims pointerdown on the
    // canvas, so listening for bubbles there would miss the gesture entirely.
    const down = (event: PointerEvent) => {
      drag.current = { x: event.clientX, y: event.clientY, moved: false }
    }
    const move = (event: PointerEvent) => {
      const state = drag.current
      if (state.moved) return
      if (Math.hypot(event.clientX - state.x, event.clientY - state.y) > 6) state.moved = true
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointermove', move, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointermove', move, true)
    }
  }, [])

  return (
    <div className="game">
      <div className="stage">
        <Canvas
          shadows
          dpr={[1, 1.8]}
          camera={{ position: [0, 11.4, 13.4], fov: 38.5, near: 0.1, far: 90 }}
          gl={{ antialias: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping
            gl.toneMappingExposure = 1.0
            gl.setClearColor('#05070b')
          }}
        >
          <Scene
            pieces={pieces}
            anim={anim}
            selected={selected}
            targets={targets}
            captureTargets={captureTargets}
            check={checkSquare}
            lastMove={lastMove}
            hovered={hovered}
            onSquare={handleSquare}
            onHover={setHovered}
          />
        </Canvas>
      </div>

      <div className="vignette" />

      <header className="brand">
        <h1>Rook</h1>
        <span className="rule" />
        <p>Chess in the lamplight</p>
      </header>

      <div className="controls panel">
        <div className="seg" role="group" aria-label="Computer strength">
          {LEVELS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={level === option.id ? 'on' : ''}
              onClick={() => setLevel(option.id)}
              aria-pressed={level === option.id}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button type="button" className="new" onClick={reset}>
          New game
        </button>
      </div>

      <div className="status panel">
        <span className={`turn-dot ${outcome ? 'over' : turn}`} />
        <span className="status-text">{statusText}</span>
        {inCheck ? <span className="check">Check</span> : null}
      </div>

      <div className="trays">
        <div className="tray panel">
          <span className="tray-label">Your captures</span>
          <div className="tray-row">
            {capturedBlack.length === 0 ? (
              <span className="tray-empty">—</span>
            ) : (
              capturedBlack.map((type, index) => (
                <span key={`${type}-${index}`} className="glyph gold">
                  {GLYPH[type]}
                </span>
              ))
            )}
          </div>
        </div>
        <div className="tray panel">
          <span className="tray-label">Their captures</span>
          <div className="tray-row">
            {capturedIvory.length === 0 ? (
              <span className="tray-empty">—</span>
            ) : (
              capturedIvory.map((type, index) => (
                <span key={`${type}-${index}`} className="glyph ivory">
                  {GLYPH[type]}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="moves">
        {moveLines.length === 0 ? (
          <span className="moves-empty">A fresh board</span>
        ) : (
          moveLines.map((line, index) => (
            <span key={`${line}-${index}`} className="move-line">
              {line}
            </span>
          ))
        )}
      </div>

      <div className="hint">Drag to orbit · Scroll to zoom</div>

      {outcome ? (
        <div className="verdict panel">
          <span className="eyebrow">Game over</span>
          <h2>{outcome.title}</h2>
          <p>{outcome.detail}</p>
          <button type="button" className="new" onClick={reset}>
            Play again
          </button>
        </div>
      ) : null}

      {pendingPromo ? (
        <div className="promo panel">
          <span className="eyebrow">Promote to</span>
          <div className="promo-row">
            {(['q', 'r', 'b', 'n'] as const).map((type) => (
              <button key={type} type="button" onClick={() => promote(type)}>
                <span className="glyph ivory">{GLYPH[type]}</span>
                <span>{PROMO_LABEL[type]}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
