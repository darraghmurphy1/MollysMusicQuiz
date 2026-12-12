export type PlayerColour = 'pink' | 'blue' | 'lime' | 'purple' | 'orange' | 'cyan' | 'yellow' | 'red' | 'white' | 'teal'
export interface Player { id: string; name: string; colour: PlayerColour; score: number; roundScore: number; buzzes: number; correct: number; answers: number }
export interface BuzzWinner { player: Player; timestamp: number; latency: number }
export interface GameState {
  phase: 'lobby' | 'round' | 'revealed' | 'winner'
  roundIndex: number
  questionIndex: number
  players: Player[]
  buzzWinner: BuzzWinner | null
  timerRemaining: number
  timerRunning: boolean
  answerVisible: boolean
  reveal: TrackReveal | null
  lastAction: string
}
export interface TrackReveal { title: string; artist: string; year?: number; album?: string; spotifyUri?: string }
export const ROUND_NAMES = ['Round 1','Round 2','Round 3','Round 4','Round 5','Final Round']
