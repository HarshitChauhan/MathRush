export type Difficulty = 'easy' | 'medium' | 'hard';
export type Operation = 'addition' | 'subtraction' | 'multiplication' | 'division';
export type Phase = 'lobby' | 'question' | 'results' | 'final';

export interface GameSettings {
  rounds: 5 | 10 | 15 | 20;
  secondsPerRound: 5 | 10 | 15 | 20 | 30;
  difficulty: Difficulty;
  operations: Operation[];
}

export interface PlayerView {
  id: string;
  name: string;
  avatar: number;
  isHost: boolean;
  connected: boolean;
  score: number;
  correctAnswers: number;
  submitted: boolean;
}

export interface QuestionView {
  text: string;
  round: number;
  totalRounds: number;
  endsAt: number;
  answer?: number;
}

export interface AnswerResult {
  playerId: string;
  name: string;
  guess: number | null;
  difference: number | null;
  points: number;
  correct: boolean;
}

export interface RoomView {
  code: string;
  phase: Phase;
  hostId: string;
  players: PlayerView[];
  settings: GameSettings;
  question: QuestionView | null;
  results: AnswerResult[] | null;
  roundWinnerId: string | null;
  nextRoundAt: number | null;
}

export interface ClientToServerEvents {
  createRoom: (payload: { name: string; settings: GameSettings }, callback: Ack) => void;
  joinRoom: (payload: { code: string; name: string }, callback: Ack) => void;
  resumeRoom: (payload: { token: string }, callback: Ack) => void;
  updateSettings: (payload: { settings: GameSettings }, callback: Ack) => void;
  startGame: (callback: Ack) => void;
  submitAnswer: (payload: { guess: number }, callback: Ack) => void;
  playAgain: (callback: Ack) => void;
  leaveRoom: (callback: Ack) => void;
}

export interface ServerToClientEvents {
  roomState: (room: RoomView) => void;
  roomError: (message: string) => void;
  session: (payload: { token: string; roomCode: string; playerId: string }) => void;
  roundResults: (room: RoomView) => void;
}

export interface Ack {
  (response: { ok: true } | { ok: false; error: string }): void;
}

export const DEFAULT_SETTINGS: GameSettings = {
  rounds: 10,
  secondsPerRound: 10,
  difficulty: 'medium',
  operations: ['addition', 'subtraction', 'multiplication', 'division'],
};

export const OPERATION_LABELS: Record<Operation, string> = {
  addition: 'Addition',
  subtraction: 'Subtraction',
  multiplication: 'Multiplication',
  division: 'Division',
};
