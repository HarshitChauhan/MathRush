import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import type {
  Ack,
  AnswerResult,
  ClientToServerEvents,
  Difficulty,
  GameSettings,
  Operation,
  PlayerView,
  RoomView,
  ServerToClientEvents,
} from '../shared/protocol.js';
import { generateQuestion, scoreGuess } from './game.js';
import path from 'node:path';

interface Player {
  id: string;
  token: string;
  socketId: string;
  name: string;
  avatar: number;
  connected: boolean;
  score: number;
  correctAnswers: number;
  guess: number | null;
}

interface Room {
  code: string;
  hostId: string;
  players: Map<string, Player>;
  settings: GameSettings;
  phase: RoomView['phase'];
  round: number;
  question: { text: string; answer: number; endsAt: number } | null;
  results: AnswerResult[] | null;
  roundWinnerId: string | null;
  nextRoundAt: number | null;
  timer: NodeJS.Timeout | null;
  nextRoundTimer: NodeJS.Timeout | null;
  cleanupTimer: NodeJS.Timeout | null;
}

const app = express();
const httpServer = createServer(app);
const allowedOrigins = (process.env.CLIENT_ORIGIN ?? 'http://localhost:3001').split(',')
  .map(origin => origin.trim())
  .filter(Boolean);
function isLocalViteOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    const host = url.hostname;
    const localHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ||
      host.endsWith('.local') ||
      /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host);
    return url.protocol === 'http:' && url.port === '5173' && localHost;
  } catch {
    return false;
  }
}
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin) || (process.env.NODE_ENV !== 'production' && isLocalViteOrigin(origin))) callback(null, true);
      else callback(new Error('Origin is not allowed by MathRush.'));
    },
    methods: ['GET', 'POST'],
  },
});
const rooms = new Map<string, Room>();

app.get('/health', (_request, response) => response.json({ status: 'ok' }));

function ackError(ack: Ack, error: string): void {
  ack({ ok: false, error });
}

function sanitizeSettings(input: GameSettings): GameSettings | null {
  const rounds = [5, 10, 15, 20].includes(input?.rounds) ? input.rounds : null;
  const secondsPerRound = [5, 10, 15, 20, 30].includes(input?.secondsPerRound) ? input.secondsPerRound : null;
  const difficulty: Difficulty | null = ['easy', 'medium', 'hard'].includes(input?.difficulty) ? input.difficulty : null;
  const validOperations: Operation[] = ['addition', 'subtraction', 'multiplication', 'division'];
  const operations = Array.isArray(input?.operations)
    ? [...new Set(input.operations)].filter((operation): operation is Operation => validOperations.includes(operation))
    : [];
  if (!rounds || !secondsPerRound || !difficulty || operations.length === 0) return null;
  return { rounds: rounds as GameSettings['rounds'], secondsPerRound: secondsPerRound as GameSettings['secondsPerRound'], difficulty, operations };
}

function publicRoom(room: Room): RoomView {
  const question = room.question
    ? {
        text: room.question.text,
        round: room.round,
        totalRounds: room.settings.rounds,
        endsAt: room.question.endsAt,
        ...(room.phase === 'results' || room.phase === 'final' ? { answer: room.question.answer } : {}),
      }
    : null;
  const players: PlayerView[] = [...room.players.values()].map((player) => ({
    id: player.id,
    name: player.name,
    avatar: player.avatar,
    isHost: player.id === room.hostId,
    connected: player.connected,
    score: player.score,
    correctAnswers: player.correctAnswers,
    submitted: room.phase === 'question' && player.guess !== null,
  }));

  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    players,
    settings: room.settings,
    question: question ? { ...question } : null,
    results: room.phase === 'results' || room.phase === 'final' ? room.results : null,
    roundWinnerId: room.phase === 'results' || room.phase === 'final' ? room.roundWinnerId : null,
    nextRoundAt: room.nextRoundAt,
  };
}

function broadcast(room: Room): void {
  io.to(room.code).emit('roomState', publicRoom(room));
}

function sendSession(socketId: string, token: string, roomCode: string, playerId: string): void {
  io.to(socketId).emit('session', { token, roomCode, playerId });
}

function generateCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = Array.from(randomBytes(6), (byte) => alphabet[byte % alphabet.length]).join('');
  } while (rooms.has(code));
  return code;
}

function playerFromSocket(room: Room, socketId: string): Player | undefined {
  return [...room.players.values()].find((player) => player.socketId === socketId && player.connected);
}

function clearRoomTimers(room: Room): void {
  if (room.timer) clearTimeout(room.timer);
  if (room.nextRoundTimer) clearTimeout(room.nextRoundTimer);
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  room.timer = null;
  room.nextRoundTimer = null;
  room.cleanupTimer = null;
}

function resetGuesses(room: Room): void {
  for (const player of room.players.values()) player.guess = null;
}

function finishRound(room: Room): void {
  if (room.phase !== 'question' || !room.question) return;
  if (room.timer) clearTimeout(room.timer);
  room.timer = null;

  const answer = room.question.answer;
  const results: AnswerResult[] = [...room.players.values()].map((player) => {
    const points = scoreGuess(player.guess, answer);
    const difference = player.guess === null ? null : Math.abs(player.guess - answer);
    player.score += points;
    if (points === 1000) player.correctAnswers += 1;
    return {
      playerId: player.id,
      name: player.name,
      guess: player.guess,
      difference,
      points,
      correct: points === 1000,
    };
  });
  const answered = results.filter((result) => result.guess !== null);
  const closest = answered.length
    ? Math.min(...answered.map((result) => result.difference ?? Number.POSITIVE_INFINITY))
    : null;
  room.roundWinnerId = closest === null
    ? null
    : results.find((result) => result.difference === closest)?.playerId ?? null;
  room.results = results;
  room.phase = room.round >= room.settings.rounds ? 'final' : 'results';
  const nextRoundAt = room.phase === 'results' ? Date.now() + 6000 : null;
  room.nextRoundAt = nextRoundAt;
  broadcast(room);

  if (nextRoundAt !== null) {
    room.nextRoundTimer = setTimeout(() => {
      if (rooms.get(room.code) === room && room.phase === 'results') startRound(room);
    }, Math.max(0, nextRoundAt - Date.now()));
  } else {
    room.cleanupTimer = setTimeout(() => removeRoom(room), 5 * 60 * 1000);
  }
}

function startRound(room: Room): void {
  room.round += 1;
  resetGuesses(room);
  room.results = null;
  room.roundWinnerId = null;
  room.nextRoundAt = null;
  const generated = generateQuestion(room.settings.difficulty, room.settings.operations);
  const endsAt = Date.now() + room.settings.secondsPerRound * 1000;
  room.question = { ...generated, endsAt };
  room.phase = 'question';
  room.timer = setTimeout(() => finishRound(room), room.settings.secondsPerRound * 1000);
  broadcast(room);
}

function removeRoom(room: Room): void {
  clearRoomTimers(room);
  rooms.delete(room.code);
  io.to(room.code).emit('roomError', 'This game room has closed.');
  io.in(room.code).socketsLeave(room.code);
}

function addPlayer(room: Room, socketId: string, name: string): Player {
  const player: Player = {
    id: randomUUID(),
    token: randomBytes(24).toString('hex'),
    socketId,
    name,
    avatar: Math.floor(Math.random() * 8),
    connected: true,
    score: 0,
    correctAnswers: 0,
    guess: null,
  };
  room.players.set(player.id, player);
  return player;
}

function cleanName(name: string): string | null {
  const clean = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  return clean.length >= 1 && clean.length <= 18 ? clean : null;
}

io.on('connection', (socket) => {
  socket.on('createRoom', ({ name, settings }, ack) => {
    const clean = cleanName(name);
    const safeSettings = sanitizeSettings(settings);
    if (!clean || !safeSettings) return ackError(ack, 'Enter a name (1–18 characters) and valid game settings.');

    const room: Room = {
      code: generateCode(),
      hostId: '',
      players: new Map(),
      settings: safeSettings,
      phase: 'lobby',
      round: 0,
      question: null,
      results: null,
      roundWinnerId: null,
      nextRoundAt: null,
      timer: null,
      nextRoundTimer: null,
      cleanupTimer: null,
    };
    const player = addPlayer(room, socket.id, clean);
    room.hostId = player.id;
    rooms.set(room.code, room);
    void socket.join(room.code);
    sendSession(socket.id, player.token, room.code, player.id);
    broadcast(room);
    ack({ ok: true });
  });

  socket.on('joinRoom', ({ code, name }, ack) => {
    const clean = cleanName(name);
    const room = rooms.get(typeof code === 'string' ? code.trim().toUpperCase() : '');
    if (!clean) return ackError(ack, 'Enter a name between 1 and 18 characters.');
    if (!room) return ackError(ack, 'We could not find that room. Check the code and try again.');
    if (room.phase !== 'lobby') return ackError(ack, 'This game has already started.');
    if ([...room.players.values()].filter((player) => player.connected).length >= 12) {
      return ackError(ack, 'This room is full (12 players max).');
    }

    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    const player = addPlayer(room, socket.id, clean);
    void socket.join(room.code);
    sendSession(socket.id, player.token, room.code, player.id);
    broadcast(room);
    ack({ ok: true });
  });

  socket.on('resumeRoom', ({ token }, ack) => {
    const room = [...rooms.values()].find((candidate) =>
      [...candidate.players.values()].some((player) => player.token === token),
    );
    const player = room && [...room.players.values()].find((candidate) => candidate.token === token);
    if (!room || !player) return ackError(ack, 'Your game session could not be restored. Join the room again.');
    player.socketId = socket.id;
    player.connected = true;
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    void socket.join(room.code);
    sendSession(socket.id, player.token, room.code, player.id);
    broadcast(room);
    ack({ ok: true });
  });

  socket.on('updateSettings', ({ settings }, ack) => {
    const room = [...rooms.values()].find((candidate) => playerFromSocket(candidate, socket.id));
    const player = room && playerFromSocket(room, socket.id);
    const safeSettings = sanitizeSettings(settings);
    if (!room || !player) return ackError(ack, 'You are not in a room.');
    if (room.hostId !== player.id) return ackError(ack, 'Only the host can change game settings.');
    if (room.phase !== 'lobby') return ackError(ack, 'Settings can only be changed in the lobby.');
    if (!safeSettings) return ackError(ack, 'Choose valid settings and at least one operation.');
    room.settings = safeSettings;
    broadcast(room);
    ack({ ok: true });
  });

  socket.on('startGame', (ack) => {
    const room = [...rooms.values()].find((candidate) => playerFromSocket(candidate, socket.id));
    const player = room && playerFromSocket(room, socket.id);
    if (!room || !player) return ackError(ack, 'You are not in a room.');
    if (room.hostId !== player.id) return ackError(ack, 'Only the host can start the game.');
    if (room.phase !== 'lobby') return ackError(ack, 'The game has already started.');
    if ([...room.players.values()].filter((candidate) => candidate.connected).length < 2) {
      return ackError(ack, 'At least 2 connected players are needed to start.');
    }
    startRound(room);
    ack({ ok: true });
  });

  socket.on('submitAnswer', ({ guess }, ack) => {
    const room = [...rooms.values()].find((candidate) => playerFromSocket(candidate, socket.id));
    const player = room && playerFromSocket(room, socket.id);
    if (!room || !player) return ackError(ack, 'You are not in a room.');
    if (room.phase !== 'question' || !room.question || Date.now() >= room.question.endsAt) {
      return ackError(ack, 'Time is up for this round.');
    }
    if (player.guess !== null) return ackError(ack, 'You have already submitted an answer.');
    if (typeof guess !== 'number' || !Number.isFinite(guess)) return ackError(ack, 'Enter a valid number.');
    player.guess = guess;
    broadcast(room);
    ack({ ok: true });
    if ([...room.players.values()].filter((candidate) => candidate.connected).every((candidate) => candidate.guess !== null)) {
      finishRound(room);
    }
  });

  socket.on('playAgain', (ack) => {
    const room = [...rooms.values()].find((candidate) => playerFromSocket(candidate, socket.id));
    const player = room && playerFromSocket(room, socket.id);
    if (!room || !player) return ackError(ack, 'You are not in a room.');
    if (room.phase !== 'final') return ackError(ack, 'This game is not finished yet.');
    if (room.hostId !== player.id) return ackError(ack, 'Only the host can start another game.');
    clearRoomTimers(room);
    room.round = 0;
    room.question = null;
    room.results = null;
    room.roundWinnerId = null;
    room.nextRoundAt = null;
    room.phase = 'lobby';
    for (const participant of room.players.values()) {
      participant.score = 0;
      participant.correctAnswers = 0;
      participant.guess = null;
    }
    broadcast(room);
    ack({ ok: true });
  });

  socket.on('leaveRoom', (ack) => {
    const room = [...rooms.values()].find((candidate) => playerFromSocket(candidate, socket.id));
    const player = room && playerFromSocket(room, socket.id);
    if (!room || !player) return ackError(ack, 'You are not in a room.');
    room.players.delete(player.id);
    void socket.leave(room.code);
    if (room.players.size === 0) removeRoom(room);
    else {
      if (room.hostId === player.id) {
        room.hostId = [...room.players.values()].find((candidate) => candidate.connected)?.id ?? room.players.keys().next().value!;
      }
      broadcast(room);
    }
    ack({ ok: true });
  });

  socket.on('disconnect', () => {
    const room = [...rooms.values()].find((candidate) => playerFromSocket(candidate, socket.id));
    const player = room && playerFromSocket(room, socket.id);
    if (!room || !player) return;
    player.connected = false;
    if (room.hostId === player.id) {
      room.hostId = [...room.players.values()].find((candidate) => candidate.connected)?.id ?? player.id;
    }
    broadcast(room);

    if (![...room.players.values()].some((candidate) => candidate.connected)) {
      room.cleanupTimer = setTimeout(() => removeRoom(room), 90 * 1000);
    }
  });
});

const rootDir = process.cwd();
const distPath = path.join(rootDir, 'dist');

app.use(express.static(distPath));

app.get('/{*path}', (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

const port = Number(process.env.PORT ?? 3001);
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`MathRush server listening on ${port}`);
});
