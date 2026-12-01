import { choose, type EngineMove, type Level } from './engine'

type Request = { id: number; fen: string; level: Level }
type Response = { id: number; move: EngineMove | null }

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
