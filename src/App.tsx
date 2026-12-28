import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Copy,
  Crown,
  DoorOpen,
  LogOut,
  Medal,
  Plus,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  Wifi,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { io, Socket } from 'socket.io-client';
import type {
  Ack,
  ClientToServerEvents,
  Difficulty,
  GameSettings,
  Operation,
  RoomView,
  ServerToClientEvents,
} from '../shared/protocol';
import { DEFAULT_SETTINGS, OPERATION_LABELS } from '../shared/protocol';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

const avatars = [
  { emoji: '🦊', color: 'coral' },
  { emoji: '🐼', color: 'sky' },
  { emoji: '🐸', color: 'mint' },
  { emoji: '🐯', color: 'yellow' },
  { emoji: '🐨', color: 'lilac' },
  { emoji: '🐙', color: 'pink' },
  { emoji: '🦁', color: 'orange' },
  { emoji: '🐧', color: 'blue' },
];

function resolveSocketUrl(): string {
  const configured = import.meta.env.VITE_SERVER_URL;
  const serverUrl = new URL(configured || `${window.location.protocol}//${window.location.hostname}:3001`);
  if (configured && ['localhost', '127.0.0.1', '::1'].includes(serverUrl.hostname) &&
      !['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)) {
    serverUrl.hostname = window.location.hostname;
  }
  return serverUrl.toString().replace(/\/$/, '');
}

const socketUrl = resolveSocketUrl();
const tokenKey = 'mathrush-session-token';
const playerKey = 'mathrush-player-id';
const soundKey = 'mathrush-sound';

function getSocket(): GameSocket {
  return io(socketUrl, { autoConnect: false, reconnection: true, reconnectionAttempts: Infinity, timeout: 8000 });
}

function Avatar({ index, size = 'normal' }: { index: number; size?: 'normal' | 'small' | 'large' }) {
  const avatar = avatars[index % avatars.length]!;
  return <span className={`avatar avatar-${avatar.color} avatar-${size}`} aria-hidden="true">{avatar.emoji}</span>;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
}

function App() {
  const [socket, setSocket] = useState<GameSocket | null>(null);
  const [connection, setConnection] = useState<ConnectionStatus>('connecting');
  const [room, setRoom] = useState<RoomView | null>(null);
  const [playerId, setPlayerId] = useState(localStorage.getItem(playerKey) ?? '');
  const [playerName, setPlayerName] = useState(localStorage.getItem('mathrush-player-name') ?? '');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [answer, setAnswer] = useState('');
  const [timeLeft, setTimeLeft] = useState(0);
  const [nextRoundTimeLeft, setNextRoundTimeLeft] = useState(0);
  const [waitingForReplay, setWaitingForReplay] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem(soundKey) !== 'off');
  const inputRef = useRef<HTMLInputElement>(null);
  const previousPhase = useRef<RoomView['phase'] | null>(null);
  const soundOnRef = useRef(soundOn);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  const playSound = useCallback((frequency: number, duration = 0.12) => {
    if (!soundOnRef.current) return;
    try {
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.035, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + duration);
      oscillator.onended = () => void context.close();
    } catch (soundError) {
      console.warn('Sound playback was unavailable.', soundError);
    }
  }, []);

  useEffect(() => {
    const connectionSocket = getSocket();
    setSocket(connectionSocket);
    const onConnect = () => {
      setConnection('connected');
      const token = localStorage.getItem(tokenKey);
      if (token) connectionSocket.emit('resumeRoom', { token }, (response) => {
        if (!response.ok) {
          localStorage.removeItem(tokenKey);
          localStorage.removeItem(playerKey);
          setPlayerId('');
          setRoom(null);
          setError(response.error);
        }
      });
    };
    const onDisconnect = () => setConnection('reconnecting');
    const onConnectError = () => setConnection('offline');
    connectionSocket.on('connect', onConnect);
    connectionSocket.on('disconnect', onDisconnect);
    connectionSocket.on('connect_error', onConnectError);
    connectionSocket.on('roomState', (nextRoom) => {
      setRoom(nextRoom);
      if (nextRoom.phase === 'lobby') setWaitingForReplay(false);
      setError('');
      if (previousPhase.current !== nextRoom.phase) {
        if (nextRoom.phase === 'question') playSound(540);
        if (nextRoom.phase === 'results') playSound(680, 0.2);
        if (nextRoom.phase === 'final') playSound(880, 0.34);
        previousPhase.current = nextRoom.phase;
      }
    });
    connectionSocket.on('roomError', (message) => {
      setError(message);
      if (message.includes('closed')) {
        localStorage.removeItem(tokenKey);
        localStorage.removeItem(playerKey);
        setPlayerId('');
        setRoom(null);
      }
    });
    connectionSocket.on('session', ({ token, roomCode, playerId: ownId }) => {
      localStorage.setItem(tokenKey, token);
      localStorage.setItem(playerKey, ownId);
      setPlayerId(ownId);
      setRoomCodeInput(roomCode);
    });
    connectionSocket.connect();
    return () => {
      connectionSocket.disconnect();
    };
  }, [playSound]);

  useEffect(() => {
    if (room) setSettings(room.settings);
  }, [room?.settings]);

  useEffect(() => {
    if (!room?.question || room.phase !== 'question') {
      setTimeLeft(0);
      return;
    }
    const update = () => setTimeLeft(Math.max(0, Math.ceil((room.question!.endsAt - Date.now()) / 1000)));
    update();
    const interval = window.setInterval(update, 100);
    return () => window.clearInterval(interval);
  }, [room?.question?.endsAt, room?.phase]);

  useEffect(() => {
    if (!room?.nextRoundAt || room.phase !== 'results') {
      setNextRoundTimeLeft(0);
      return;
    }
    const update = () => setNextRoundTimeLeft(Math.max(0, Math.ceil((room.nextRoundAt! - Date.now()) / 1000)));
    update();
    const interval = window.setInterval(update, 100);
    return () => window.clearInterval(interval);
  }, [room?.nextRoundAt, room?.phase]);

  useEffect(() => {
    if (room?.phase === 'question' && room.players.find((player) => player.id === playerId)?.submitted === false) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [room?.phase, room?.question?.round, playerId]);

  useEffect(() => {
    if (room?.phase === 'question') setAnswer('');
  }, [room?.phase, room?.question?.round]);

  const ownPlayer = room?.players.find((player) => player.id === playerId);
  const orderedPlayers = useMemo(
    () => room ? [...room.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)) : [],
    [room],
  );
  const sortedResults = useMemo(() => room?.results
    ? [...room.results].sort((a, b) => b.points - a.points || (a.difference ?? Infinity) - (b.difference ?? Infinity))
    : [], [room?.results]);

  const request = useCallback((event: 'createRoom', payload: { name: string; settings: GameSettings }) =>
    new Promise<void>((resolve, reject) => {
      if (!socket?.connected) return reject(new Error('Connecting to MathRush. Try again in a moment.'));
      socket.emit(event, payload, (result) => result.ok ? resolve() : reject(new Error(result.error)));
    }), [socket]);

  const runAction = useCallback((action: (ack: Ack) => void) => {
    setError('');
    action((response) => {
      setBusy(false);
      if (!response.ok) setError(response.error);
    });
  }, []);

  const saveName = (value: string) => {
    const clean = value.trim().replace(/\s+/g, ' ');
    if (!clean || clean.length > 18) {
      setError('Your name needs to be between 1 and 18 characters.');
      return null;
    }
    localStorage.setItem('mathrush-player-name', clean);
    setPlayerName(clean);
    setError('');
    return clean;
  };

  const createRoom = async () => {
    const clean = saveName(playerName);
    if (!clean) return;
    setBusy(true);
    try {
      await request('createRoom', { name: clean, settings });
      setBusy(false);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Could not create the room.');
      setBusy(false);
    }
  };

  const joinRoom = () => {
    const clean = saveName(playerName);
    if (!clean) return;
    if (!/^[A-Z0-9]{5,6}$/i.test(roomCodeInput.trim())) {
      setError('Enter a valid 5–6 character room code.');
      return;
    }
    setBusy(true);
    runAction((ack) => socket?.emit('joinRoom', { code: roomCodeInput.trim(), name: clean }, ack));
  };

  const submitAnswer = (event?: FormEvent) => {
    event?.preventDefault();
    const guess = Number(answer);
    if (!answer.trim() || !Number.isFinite(guess)) {
      setError('Enter a number to lock in your answer.');
      return;
    }
    setError('');
    runAction((ack) => socket?.emit('submitAnswer', { guess }, (response) => {
      ack(response);
      if (response.ok) {
        setAnswer('');
        setNotice('Answer locked in — nice work!');
        playSound(760);
        window.setTimeout(() => setNotice(''), 2500);
      }
    }));
  };

  useEffect(() => {
    if (room?.phase !== 'question' || ownPlayer?.submitted || timeLeft === 0) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const target = event.target;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable)) return;

      if (event.key === 'Enter' && answer.trim()) {
        if (target instanceof Element && target.closest('button, a')) return;
        event.preventDefault();
        submitAnswer();
        return;
      }

      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        setAnswer((current) => current + event.key);
      } else if ((event.key === '.' || event.key === ',') && !answer.includes('.')) {
        event.preventDefault();
        setAnswer((current) => current.includes('.') ? current : `${current}.`);
      } else if (event.key === '-' && !answer) {
        event.preventDefault();
        setAnswer('-');
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        if (answer) setAnswer((current) => current.slice(0, -1));
      } else {
        return;
      }

      inputRef.current?.focus({ preventScroll: true });
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [answer, ownPlayer?.submitted, room?.phase, timeLeft]);

  const leaveRoom = () => {
    if (socket?.connected && room) socket.emit('leaveRoom', () => {});
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(playerKey);
    setPlayerId('');
    setRoom(null);
    setAnswer('');
    setError('');
    previousPhase.current = null;
  };

  const updateSetting = <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    const next = { ...settings, [key]: value };
    setSettings(next);
    if (ownPlayer?.isHost && socket?.connected) {
      socket.emit('updateSettings', { settings: next }, (response) => {
        if (!response.ok) setError(response.error);
      });
    }
  };

  const toggleOperation = (operation: Operation) => {
    const selected = settings.operations.includes(operation)
      ? settings.operations.filter((item) => item !== operation)
      : [...settings.operations, operation];
    if (selected.length === 0) {
      setError('Choose at least one operation.');
      return;
    }
    setError('');
    updateSetting('operations', selected);
  };

  const copyRoomCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not access your clipboard. You can copy the code manually.');
    }
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    localStorage.setItem(soundKey, next ? 'on' : 'off');
    if (next) playSound(650);
  };

  const handleAnswerKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') submitAnswer();
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => room ? undefined : window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="MathRush home">
          <span className="brand-mark"><Zap size={19} fill="currentColor" /></span>
          <span>math<span className="brand-rush">rush</span></span>
          <span className="brand-beta">BETA</span>
        </button>
        <div className="topbar-right">
          {room && <div className={`connection-pill connection-${connection}`}><span className="connection-dot" />{connection === 'connected' ? 'Connected' : connection === 'reconnecting' ? 'Reconnecting' : 'Offline'}</div>}
          <button className="sound-toggle" onClick={toggleSound} aria-label={soundOn ? 'Turn sound off' : 'Turn sound on'}>
            {soundOn ? <Volume2 size={17} /> : <VolumeX size={17} />}<span>Sound {soundOn ? 'on' : 'off'}</span>
          </button>
          {room && <button className="icon-button" onClick={leaveRoom} aria-label="Leave room" title="Leave room"><LogOut size={17} /></button>}
          {!room && <a className="how-link" href="#how-it-works"><CircleHelp size={16} />How to play</a>}
        </div>
      </header>

      <AnimatePresence mode="wait">
        {!room ? (
          <motion.div className="page-container landing-page" key="landing" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>
            <section className="hero-grid">
              <div className="hero-copy">
                <div className="eyebrow"><span className="eyebrow-dot" />THE QUICK-THINKING GAME</div>
                <h1>Think sharp.<br /><span className="highlight-word">Score big.</span></h1>
                <p className="hero-description">A little math. A lot of friendly competition. Challenge your friends and see who can get closest.</p>

                <div className="setup-card">
                  <label className="field-label" htmlFor="player-name">YOUR PLAYER NAME</label>
                  <div className="name-input-wrap">
                    <Avatar index={0} size="small" />
                    <input id="player-name" maxLength={18} value={playerName} onChange={(event) => setPlayerName(event.target.value)} placeholder="e.g. Alex" autoComplete="nickname" onKeyDown={(event) => { if (event.key === 'Enter') void createRoom(); }} />
                    <span className="input-count">{playerName.length}/18</span>
                  </div>
                  <button className="primary-button create-button" onClick={() => void createRoom()} disabled={busy || connection !== 'connected'}>
                    {busy ? <span className="button-spinner" /> : <><Plus size={19} strokeWidth={2.5} />Create a room<ArrowRight className="button-arrow" size={17} /></>}
                  </button>
                  <div className="divider"><span />OR JOIN A ROOM<span /></div>
                  <div className="join-row">
                    <div className="code-input-wrap">
                      <input aria-label="Room code" maxLength={6} value={roomCodeInput} onChange={(event) => setRoomCodeInput(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="ENTER CODE" onKeyDown={(event) => { if (event.key === 'Enter') joinRoom(); }} />
                    </div>
                    <button className="secondary-button" onClick={joinRoom} disabled={busy || connection !== 'connected'}>Join room<ArrowRight size={16} /></button>
                  </div>
                  {(error || connection !== 'connected') && <p className={`inline-feedback ${error ? 'error-text' : ''}`}>{error || (connection === 'connecting' ? 'Connecting to game server…' : 'Game server is unavailable. Try refreshing in a moment.')}</p>}
                </div>
                <div className="hero-proof"><span className="proof-avatars"><Avatar index={0} size="small" /><Avatar index={3} size="small" /><Avatar index={6} size="small" /></span><span>Made for a little friendly rivalry</span><span className="proof-sparkle"><Sparkles size={15} /></span></div>
              </div>

              <div className="hero-art" aria-label="MathRush game preview">
                <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
                <span className="float-star star-one">✳</span><span className="float-star star-two">✦</span>
                <div className="preview-card">
                  <div className="preview-header"><div><span className="live-dot" />LIVE ROUND</div><span>01 / 10</span></div>
                  <div className="preview-question">24 <span>×</span> 7 <span className="question-mark">= ?</span></div>
                  <div className="preview-timer"><div className="timer-track"><span /></div><span>0:12</span></div>
                  <div className="preview-player-row"><Avatar index={0} size="small" /><span>Jamie</span><div className="preview-score">+940</div></div>
                  <div className="preview-player-row"><Avatar index={3} size="small" /><span>You</span><div className="preview-score score-second">+820</div></div>
                </div>
                <div className="floating-score"><span className="floating-score-icon"><Medal size={17} /></span><div><strong>+940</strong><span>Nice one!</span></div></div>
                <div className="accuracy-note"><span className="accuracy-check"><Check size={12} /></span>Accuracy beats speed</div>
              </div>
            </section>

            <section className="feature-strip" id="how-it-works">
              <div className="feature-item"><span className="feature-icon feature-icon-coral"><Wifi size={18} /></span><div><strong>Play together</strong><span>Invite friends with one code</span></div></div>
              <div className="feature-item"><span className="feature-icon feature-icon-yellow"><Zap size={18} /></span><div><strong>Think it through</strong><span>Accuracy wins, not just speed</span></div></div>
              <div className="feature-item"><span className="feature-icon feature-icon-mint"><Medal size={18} /></span><div><strong>Climb the ranks</strong><span>Every point brings you closer</span></div></div>
            </section>
            <footer className="landing-footer"><span>© 2026 MathRush</span><span>Made for curious minds <span className="footer-heart">♥</span></span><a href="#how-it-works">How to play <ArrowRight size={13} /></a></footer>
          </motion.div>
        ) : room.phase === 'lobby' || (room.phase === 'final' && waitingForReplay) ? (
          <motion.div className="page-container room-page" key={room.phase === 'final' ? 'return-lobby' : 'lobby'} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            <button className="back-link" onClick={leaveRoom}><ArrowLeft size={16} /> Leave room</button>
            <div className="lobby-layout">
              <section className="lobby-main">
                <div className="section-kicker"><span className="eyebrow-dot" />GAME LOBBY</div>
                <h1 className="page-title">{room.phase === 'final' ? <>Back in the <span className="highlight-word">room.</span></> : <>The game is <span className="highlight-word">almost on.</span></>}</h1>
                <p className="page-subtitle">{room.phase === 'final' ? 'You’re still in the room. The host can start another game whenever they’re ready.' : 'Gather your crew. The more minds, the merrier.'}</p>
                <div className="room-code-card">
                  <div><span className="field-label">YOUR ROOM CODE</span><div className="room-code">{room.code}</div></div>
                  <button className={`copy-button ${copied ? 'copied' : ''}`} onClick={() => void copyRoomCode()}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Copied!' : 'Copy code'}</button>
                </div>
                <div className="player-list-head"><div><h2>Players <span className="count-badge">{room.players.length}</span></h2><p>{room.players.filter((player) => player.connected).length} online · up to 12 players</p></div><span className="waiting-indicator"><span />{room.phase === 'final' ? 'Waiting for the host' : 'Waiting for players'}</span></div>
                <div className="lobby-player-grid">
                  {room.players.map((player, index) => <PlayerCard key={player.id} player={player} index={index} />)}
                  {room.players.length < 2 && <div className="waiting-card"><div className="waiting-pulse"><Plus size={20} /></div><div><strong>Your friends go here</strong><span>Share the room code to invite them</span></div><span className="dot-loader"><i /><i /><i /></span></div>}
                </div>
                <div className="lobby-tip"><Sparkles size={16} /><span>Tip: The closest answer earns the most points — no need to rush!</span></div>
              </section>
              <aside className="settings-card">
                <div className="settings-heading"><div className="settings-icon"><Zap size={17} /></div><div><h2>Game settings</h2><span>{room.phase === 'final' ? 'These settings will carry into the next game' : ownPlayer?.isHost ? 'Make it your kind of challenge' : 'The host is choosing the challenge'}</span></div></div>
                <SettingSelect label="NUMBER OF ROUNDS" value={String(settings.rounds)} disabled={!ownPlayer?.isHost} options={['5', '10', '15', '20']} onChange={(value) => updateSetting('rounds', Number(value) as GameSettings['rounds'])} />
                <SettingSelect label="TIME PER QUESTION" value={String(settings.secondsPerRound)} suffix="seconds" disabled={!ownPlayer?.isHost} options={['5', '10', '15', '20', '30']} onChange={(value) => updateSetting('secondsPerRound', Number(value) as GameSettings['secondsPerRound'])} />
                <div className="setting-group"><span className="field-label">DIFFICULTY</span><div className="difficulty-options">
                  {(['easy', 'medium', 'hard'] as Difficulty[]).map((difficulty) => <button key={difficulty} className={`difficulty-option ${settings.difficulty === difficulty ? 'selected' : ''}`} disabled={!ownPlayer?.isHost} onClick={() => updateSetting('difficulty', difficulty)}><span className={`difficulty-dot ${difficulty}`} />{difficulty[0]!.toUpperCase() + difficulty.slice(1)}</button>)}
                </div></div>
                <div className="setting-group"><span className="field-label">OPERATIONS</span><div className="operation-options">
                  {(Object.keys(OPERATION_LABELS) as Operation[]).map((operation) => <button key={operation} className={`operation-chip ${settings.operations.includes(operation) ? 'selected' : ''}`} disabled={!ownPlayer?.isHost} onClick={() => toggleOperation(operation)}>{operation === 'addition' ? '+' : operation === 'subtraction' ? '−' : operation === 'multiplication' ? '×' : '÷'}<span>{OPERATION_LABELS[operation]}</span></button>)}
                </div></div>
                <div className="settings-divider" />
                {ownPlayer?.isHost ? <button className="primary-button start-button" onClick={() => { setBusy(true); runAction((ack) => socket?.emit('startGame', ack)); }} disabled={busy || room.players.filter((player) => player.connected).length < 2}><span>Start the game</span><ArrowRight size={17} /></button> : <div className="host-wait-message"><span className="host-crown"><Crown size={15} /></span>Waiting for {room.players.find((player) => player.isHost)?.name ?? 'the host'} to start…</div>}
                {ownPlayer?.isHost && room.players.filter((player) => player.connected).length < 2 && <p className="min-player-hint">At least 2 players needed to start</p>}
                {error && <p className="inline-feedback error-text">{error}</p>}
                <p className="host-note"><Wifi size={13} /> Settings sync live for everyone</p>
              </aside>
            </div>
          </motion.div>
        ) : room.phase === 'question' ? (
          <motion.div className="page-container game-page" key={`question-${room.question?.round}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            <div className="game-topline">
              <button className="back-link" onClick={leaveRoom}><DoorOpen size={16} /> Exit game</button>
              <button className="game-room-tag" onClick={() => void copyRoomCode()}><span>ROOM</span>{room.code}<Copy size={13} /></button>
            </div>
            <div className="game-grid">
              <section className="question-panel">
                <div className="round-meta"><span>ROUND <strong>{room.question?.round.toString().padStart(2, '0')}</strong> <span className="round-of">/ {room.question?.totalRounds.toString().padStart(2, '0')}</span></span><span className="players-online"><span className="online-dot" />{room.players.filter((player) => player.connected).length} playing</span></div>
                <div className="round-progress"><span style={{ width: `${((room.question?.round ?? 1) / (room.question?.totalRounds ?? 1)) * 100}%` }} /></div>
                <div className="question-stage">
                  <div className="question-overline"><span className="question-spark">✳</span>MAKE IT COUNT</div>
                  <motion.div className="math-question" key={room.question?.text} initial={{ opacity: 0, scale: 0.93, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 220, damping: 18 }}>{room.question?.text}</motion.div>
                  <div className={`countdown ${timeLeft <= 5 ? 'countdown-urgent' : ''}`}><span className="countdown-ring"><span>{timeLeft.toString().padStart(2, '0')}</span></span><span>seconds left</span></div>
                  <form className="answer-form" onSubmit={submitAnswer}>
                    <label className="field-label" htmlFor="answer-input">YOUR ANSWER</label>
                    <div className={`answer-input-wrap ${ownPlayer?.submitted ? 'answer-submitted' : ''}`}>
                      <input ref={inputRef} id="answer-input" type="number" inputMode="decimal" step="any" autoFocus value={answer} disabled={ownPlayer?.submitted || (timeLeft === 0 && Date.now() >= (room.question?.endsAt ?? 0))} onChange={(event) => setAnswer(event.target.value)} onKeyDown={handleAnswerKey} placeholder="Type your answer…" />
                      {ownPlayer?.submitted && <span className="submitted-check"><Check size={19} /></span>}
                    </div>
                    <button className="primary-button submit-button" type="submit" disabled={ownPlayer?.submitted || timeLeft === 0 || !answer.trim()}>{ownPlayer?.submitted ? <><CheckCircle2 size={18} />Answer locked in</> : <>Lock in answer<Send size={16} /></>}</button>
                    <p className="answer-hint">{ownPlayer?.submitted ? 'Your answer is in. Good luck!' : 'Start typing to answer · Press enter to submit'}</p>
                    {(error || notice) && <p className={`inline-feedback ${error ? 'error-text' : 'success-text'}`}>{error || notice}</p>}
                  </form>
                </div>
              </section>
              <aside className="scoreboard-card">
                <div className="scoreboard-head"><div><h2>Scoreboard</h2><span>Scores update after each round</span></div><span className="live-pill"><i />LIVE</span></div>
                <div className="scoreboard-list">{orderedPlayers.map((player, index) => <ScoreRow key={player.id} player={player} index={index} isOwn={player.id === playerId} showSubmitted />)}</div>
                <div className="scoreboard-foot"><span><span className="legend-dot legend-submitted" /> Answer in</span><span><span className="legend-dot legend-waiting" /> Thinking</span></div>
              </aside>
            </div>
          </motion.div>
        ) : room.phase === 'results' ? (
          <motion.div className="page-container results-page" key={`results-${room.question?.round}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            <div className="section-kicker"><span className="eyebrow-dot" />ROUND {room.question?.round.toString().padStart(2, '0')} RESULTS</div>
            <h1 className="page-title results-title">And the answer is…</h1>
            <div className="answer-reveal"><span>{room.question?.text.replace(' = ?', '')}</span><span className="answer-equals">=</span><strong>{formatNumber(room.question?.answer ?? 0)}</strong><span className="answer-reveal-label">THE ANSWER</span></div>
            <div className="results-layout">
              <section className="results-table-card"><div className="results-table-head"><div><h2>Round recap</h2><span>Here’s how everyone did</span></div><span className="next-round-chip"><span className="live-dot" />{nextRoundTimeLeft > 0 ? `Next round in ${nextRoundTimeLeft}s` : 'Next round starting…'}</span></div>
                <div className="result-rows">{sortedResults.map((result, index) => {
                  const player = room.players.find((candidate) => candidate.id === result.playerId);
                  return <div key={result.playerId} className={`result-row ${result.playerId === room.roundWinnerId ? 'round-winner' : ''}`}><span className="result-rank">{String(index + 1).padStart(2, '0')}</span><Avatar index={player?.avatar ?? index} size="small" /><span className="result-name">{result.name}{result.playerId === room.roundWinnerId && <span className="closest-badge"><Sparkles size={12} />Closest!</span>}</span><span className="result-guess">{result.guess === null ? <span className="no-guess">No answer</span> : formatNumber(result.guess)}</span><span className="result-diff">{result.difference === null ? '—' : `±${formatNumber(result.difference)}`}</span><span className={`result-points ${result.points === 1000 ? 'perfect-points' : ''}`}>+{result.points.toLocaleString()}<small>pts</small></span></div>;
                })}</div>
              </section>
              <aside className="round-callout"><div className="callout-icon"><Medal size={21} /></div><div className="callout-label">CLOSEST THIS ROUND</div><strong>{room.players.find((player) => player.id === room.roundWinnerId)?.name ?? 'No answers yet'}</strong><p>{room.roundWinnerId ? 'Nailed it! That’s some seriously sharp thinking.' : 'No one got an answer in this round.'}</p><div className="mini-scoreboard">{orderedPlayers.slice(0, 3).map((player, index) => <div key={player.id}><span className="mini-rank">{index + 1}</span><span>{player.name}</span><strong>{player.score.toLocaleString()}</strong></div>)}</div></aside>
            </div>
          </motion.div>
        ) : (
          <motion.div className="page-container final-page" key="final" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            <Confetti />
            <div className="final-kicker"><span className="eyebrow-dot" />GAME COMPLETE</div>
            <div className="champion-medal"><Crown size={29} fill="currentColor" /></div>
            <h1 className="final-title">{orderedPlayers[0]?.id === playerId ? 'You did it!' : 'What a game!'}</h1>
            <p className="final-subtitle">{orderedPlayers[0]?.name ?? 'Nobody'} takes the crown. The numbers don’t lie.</p>
            <div className="podium">{orderedPlayers.slice(0, 3).map((player, index) => <div key={player.id} className={`podium-player podium-${index + 1} ${player.id === playerId ? 'podium-own' : ''}`}><span className="podium-medal">{index === 0 ? '👑' : index === 1 ? '🥈' : '🥉'}</span><Avatar index={player.avatar} size="large" /><strong>{player.name}</strong><span className="podium-score">{player.score.toLocaleString()} pts</span><span className="podium-correct">{player.correctAnswers} perfect {player.correctAnswers === 1 ? 'answer' : 'answers'}</span><div className="podium-block"><span>{index + 1}</span></div></div>)}</div>
            <section className="leaderboard-card"><div className="leaderboard-heading"><div><h2>Final leaderboard</h2><span>All {room.players.length} players · {room.settings.rounds} rounds played</span></div><span className="leaderboard-cup"><Medal size={19} /></span></div>
              {orderedPlayers.map((player, index) => <div className={`leaderboard-row ${player.id === playerId ? 'own-leaderboard-row' : ''}`} key={player.id}><span className="leaderboard-place">{String(index + 1).padStart(2, '0')}</span><Avatar index={player.avatar} size="small" /><span className="leaderboard-name">{player.name}{player.id === room.hostId && <Crown size={13} />}{player.id === playerId && <span className="you-tag">YOU</span>}</span><span className="leaderboard-accuracy">{player.correctAnswers} perfect</span><strong>{player.score.toLocaleString()}<small> pts</small></strong></div>)}
            </section>
            <div className="final-actions">{ownPlayer?.isHost ? <button className="primary-button" onClick={() => { setBusy(true); runAction((ack) => socket?.emit('playAgain', ack)); }} disabled={busy}><Zap size={17} />Play again<ArrowRight size={17} /></button> : <div className="host-wait-message"><Crown size={15} />Waiting for the host to start another game</div>}{ownPlayer?.isHost ? <button className="secondary-button" onClick={leaveRoom}>Back to home<ArrowLeft size={16} /></button> : <button className="secondary-button" onClick={() => setWaitingForReplay(true)}>Return to room<DoorOpen size={16} /></button>}</div>
            {error && <p className="inline-feedback error-text">{error}</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

function PlayerCard({ player, index }: { player: RoomView['players'][number]; index: number }) {
  return <div className={`lobby-player-card ${!player.connected ? 'player-offline' : ''}`}><div className="player-avatar-wrap"><Avatar index={player.avatar} /><span className={`player-status ${player.connected ? 'online' : ''}`} /></div><div className="lobby-player-info"><strong>{player.name}</strong><span>{player.isHost ? <><Crown size={12} /> Host</> : player.connected ? 'Ready to play' : 'Reconnecting…'}</span></div><span className="player-number">{String(index + 1).padStart(2, '0')}</span></div>;
}

function SettingSelect({ label, value, options, disabled, suffix, onChange }: { label: string; value: string; options: string[]; disabled: boolean; suffix?: string; onChange: (value: string) => void }) {
  return <label className="setting-group"><span className="field-label">{label}</span><span className="select-wrap"><select disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option value={option} key={option}>{option}{suffix ? ` ${suffix}` : ''}</option>)}</select><ChevronDown size={16} /></span></label>;
}

function ScoreRow({ player, index, isOwn, showSubmitted }: { player: RoomView['players'][number]; index: number; isOwn: boolean; showSubmitted: boolean }) {
  return <div className={`score-row ${isOwn ? 'score-row-own' : ''}`}><span className={`score-rank ${index === 0 ? 'rank-leader' : ''}`}>{index === 0 ? <Crown size={14} /> : String(index + 1).padStart(2, '0')}</span><Avatar index={player.avatar} size="small" /><div className="score-player"><strong>{player.name}{isOwn && <small>YOU</small>}</strong><span className={!player.connected ? 'offline-label' : ''}>{player.connected ? 'Online' : 'Reconnecting…'}</span></div><strong className="score-total">{player.score.toLocaleString()}</strong>{showSubmitted && <span className={`submission-status ${player.submitted ? 'status-done' : 'status-waiting'}`} title={player.submitted ? 'Answer submitted' : 'Thinking'}>{player.submitted ? <Check size={12} /> : <span />}</span>}</div>;
}

function Confetti() {
  return <div className="confetti" aria-hidden="true">{Array.from({ length: 30 }, (_, index) => <i key={index} style={{ left: `${(index * 37 + 7) % 100}%`, animationDelay: `-${index * 0.17}s`, transform: `rotate(${index * 21}deg)` }} />)}</div>;
}

export default App;
