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
export const ROUND_NAMES = ['Name That Tune','Finish The Lyric','The Year Game','Christmas Chaos','Name The Connection','Molly\'s Mega Mix']
