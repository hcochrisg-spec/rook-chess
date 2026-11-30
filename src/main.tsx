import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/lora'
import './game3d/chess.css'
import { Chess3D } from './game3d/Chess3D'

createRoot(document.getElementById('root')!).render(<Chess3D />)
