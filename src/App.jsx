import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import DOMPurify from 'dompurify';
import LandingPage from './components/LandingPage';
import Lobby from './components/Lobby';
import GamePhase from './components/GamePhase';
import ResultPhase from './components/ResultPhase';
import Toast from './components/ui/Toast';
import { ReactionLayer } from './components/ui/Reactions';
import { wsService } from './services/websocket';
import { playPop } from './services/soundManager';
import { DEFAULT_MODE } from './lib/modes';
import { codeFromUrl } from './lib/invite';
import { isOutdated } from './lib/rooms';

const WS_URL = import.meta.env.VITE_WS_URL;
if (!WS_URL) console.error('CRITICAL: VITE_WS_URL is not defined in environment variables!');

const SESSION_KEY = 'gtn_session';
const LOG_KEY = 'gtn_log';
const RETRY_DELAYS = [0, 1000, 2000, 4000, 8000, 8000];
const REPLY_TIMEOUT = 3000;
const JOIN_TIMEOUT = 10000;
const AWAY_CHECK = 5000;
const LATE_GUESS = 1000; // a guess sent on the last second gets this long to arrive
// The only answers to a reconnect that mean the seat is really lost
const SEAT_LOST = ['Room not found', 'Player not found in room', 'Game already started', 'Name already taken in this room'];

const read = (key) => { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } };
const forget = (key) => { try { sessionStorage.removeItem(key); } catch { /* storage blocked */ } };
const clean = (text) => DOMPurify.sanitize(text ?? '');
const phaseFor = (status) => ({ playing: 'playing', finished: 'result' }[status] || 'lobby');

class ErrorBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error, info) { console.error('ErrorBoundary caught an error', error, info); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="screen grid place-content-center gap-4 text-center">
        <h1 className="text-4xl">The game jammed</h1>
        <p>Reload to get back to your room.</p>
        <button type="button" className="btn btn-brass" onClick={() => window.location.reload()}>Reload</button>
      </main>
    );
  }
}

const NO_TARGET = { winner: '', target: null };

function Game() {
  // Opening an invite to a different room wins over resuming the old one
  const [start] = useState(() => {
    const invite = codeFromUrl(window.location.href);
    const saved = read(SESSION_KEY);
    const resume = saved?.sessionId && saved.roomId && saved.nickname && (!invite || invite === saved.roomId) ? saved : null;
    return { invite, resume };
  });

  const [invite, setInvite] = useState(start.invite); // spent once a room has been entered
  const [phase, setPhase] = useState('landing'); // landing, lobby, playing, result
  const [session, setSession] = useState(start.resume); // { sessionId, roomId, nickname }
  const [room, setRoom] = useState(null);
  const [mode, setMode] = useState(''); // host's pick, ahead of the server's echo
  const [busy, setBusy] = useState(Boolean(start.resume));
  const [landingError, setLandingError] = useState('');
  const [toast, setToast] = useState(null);
  const [reconnecting, setReconnecting] = useState(Boolean(start.resume));
  const [log, setLog] = useState([]); // results of finished rounds (trap, elimination)
  const [submitting, setSubmitting] = useState(false);
  const [localLock, setLocalLock] = useState(false);
  const [roundResults, setRoundResults] = useState(null);
  const [outcome, setOutcome] = useState(NO_TARGET);
  const [reactions, setReactions] = useState([]);

  // Socket callbacks outlive renders, so they read the present through this
  const now = useRef({});
  Object.assign(now.current, { phase, session, room, busy });
  const pendingGuess = useRef(null);
  const attempt = useRef(null); // reconnect attempt number, or null
  const timers = useRef({});

  const later = useCallback((name, fn, ms) => {
    clearTimeout(timers.current[name]);
    timers.current[name] = setTimeout(fn, ms);
  }, []);
  const cancel = useCallback((...names) => names.forEach((n) => clearTimeout(timers.current[n])), []);

  const notify = useCallback((text, tone = 'info') => {
    setToast({ id: Date.now(), text, tone });
    later('toast', () => setToast(null), tone === 'error' ? 4500 : 3000);
  }, [later]);

  const goTo = useCallback((next) => {
    now.current.phase = next;
    setPhase(next);
  }, []);

  // Updates can arrive out of order, so an older room never replaces a newer one. False if it was older
  const applyRoom = useCallback((next) => {
    if (isOutdated(next, now.current.room)) return false;
    now.current.room = next;
    setRoom(next);
    return true;
  }, []);

  const saveSession = useCallback((next) => {
    now.current.session = next;
    setSession(next);
    if (next?.roomId) write(SESSION_KEY, next);
    else forget(SESSION_KEY);
  }, []);

  const resetGame = useCallback(() => {
    cancel('round', 'result', 'reply');
    pendingGuess.current = null;
    setLog([]);
    setSubmitting(false);
    setLocalLock(false);
    setRoundResults(null);
    setOutcome(NO_TARGET);
  }, [cancel]);

  const exitToLanding = useCallback((message = '') => {
    cancel('retry', 'join', 'grace');
    attempt.current = null;
    wsService.disconnect();
    forget(LOG_KEY);
    saveSession(null);
    resetGame();
    setReconnecting(false);
    setBusy(false);
    setRoom(null);
    setMode('');
    setLandingError(message);
    goTo('landing');
  }, [cancel, goTo, resetGame, saveSession]);

  const settled = useCallback(() => { // the server has answered our guess
    cancel('reply');
    setSubmitting(false);
  }, [cancel]);

  // ── Staying connected ───────────────────────────
  const reconnect = useCallback((n = 0) => {
    if (n >= RETRY_DELAYS.length) {
      exitToLanding("Couldn't get back to the room. Check your connection and join again.");
      return;
    }
    attempt.current = n;
    setReconnecting(true);
    const retry = () => { cancel('grace'); reconnect(n + 1); };
    later('retry', () => {
      wsService.connect(WS_URL, {
        onOpen: () => {
          const { roomId, sessionId } = now.current.session;
          wsService.send({ action: 'reconnect', roomId, sessionId });
          // Connected but no answer: drop it and try again
          later('grace', () => { wsService.disconnect(); retry(); }, 6000);
        },
        onClose: retry,
      });
    }, RETRY_DELAYS[n]);
  }, [cancel, exitToLanding, later]);

  // Safe to call on every room message: true if it completed a reconnect
  const reconnected = useCallback(() => {
    if (attempt.current === null) return false;
    attempt.current = null;
    cancel('retry', 'grace');
    setReconnecting(false);
    setBusy(false);
    settled();
    return true;
  }, [cancel, settled]);

  const enter = useCallback((nickname, message) => {
    const sessionId = crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36);
    saveSession({ sessionId, nickname, roomId: '' });
    setBusy(true);
    setLandingError('');
    const fail = () => {
      cancel('join');
      if (now.current.phase === 'landing') {
        wsService.disconnect();
        setBusy(false);
        setLandingError("Couldn't reach the game server. Check your connection and try again.");
      } else reconnect();
    };
    later('join', fail, JOIN_TIMEOUT);
    wsService.connect(WS_URL, { onOpen: () => wsService.send({ ...message, playerName: nickname, sessionId }), onClose: fail });
  }, [cancel, later, reconnect, saveSession]);

  // Tidy the address bar, resume a saved game, and wake up with the phone
  useEffect(() => {
    if (start.invite) window.history.replaceState(null, '', window.location.pathname);
    if (start.resume) reconnect();
    const wake = () => {
      if (document.visibilityState === 'visible' && attempt.current !== null && !wsService.isOpen()) reconnect();
    };
    document.addEventListener('visibilitychange', wake);
    const running = timers.current;
    return () => {
      document.removeEventListener('visibilitychange', wake);
      Object.values(running).forEach(clearTimeout);
    };
  }, [start, reconnect]);

  useEffect(() => {
    if (room?.status && room.status !== 'waiting') write(LOG_KEY, { roomId: room.roomId, startedAt: room.startedAt, log });
  }, [log, room]);

  // ── Server messages ─────────────────────────────
  useEffect(() => {
    const arrive = (data) => { // created or joined
      cancel('join');
      setBusy(false);
      // Even a late answer lets us in from the landing page; the newer room is kept
      if (!applyRoom(data.room) && now.current.phase !== 'landing') return;
      const wasReconnecting = reconnected();
      if (now.current.phase === 'landing' || wasReconnecting) {
        saveSession({ ...now.current.session, roomId: data.room.roomId });
        setInvite('');
        goTo('lobby');
      }
    };

    const handlers = {
      roomCreated: arrive,
      playerJoined: arrive,

      gameStarted: ({ room: next }) => {
        if (!applyRoom(next)) return;
        resetGame();
        setMode('');
        goTo('playing');
      },

      gameUpdated: ({ room: next }) => {
        const previous = now.current.room;
        if (!applyRoom(next)) return;
        const wasReconnecting = reconnected();
        const left = previous && next.players.find((p) => p.gone && previous.players.some((old) => old.name === p.name && !old.gone));
        if (left && !wasReconnecting && left.name !== now.current.session?.nickname) notify(`${clean(left.name)} has gone`);

        if (wasReconnecting) {
          const saved = read(LOG_KEY);
          const sameGame = saved?.roomId === next.roomId && saved?.startedAt === next.startedAt;
          setLog(sameGame && next.status !== 'waiting' ? saved.log : []);
          setLocalLock(false);
          goTo(phaseFor(next.status));
        } else if (previous && next.status !== previous.status && next.status !== 'finished') {
          // Overtook gameStarted or returnedToLobby, which will now be ignored as older
          resetGame();
          setMode('');
          goTo(phaseFor(next.status));
        }
        if (pendingGuess.current !== null) {
          const locking = next.gameMode === 'elimination' || next.phase === 'setting';
          if (!locking || next.lockedPlayers.includes(now.current.session?.nickname)) {
            pendingGuess.current = null;
            settled();
            setLocalLock(false); // lockedPlayers has it from here, even if roundEnded is ignored as older
          }
        }
        if (next.status === 'finished') setOutcome((prev) => ({ winner: clean(next.winner), target: next.target ?? prev.target }));
      },

      roundEnded: ({ room: next, roundResults: results }) => {
        if (!applyRoom(next)) return;
        pendingGuess.current = null;
        settled();
        setLocalLock(false);
        setRoundResults(results);
        setLog((prev) => [...prev, results]);
        later('round', () => setRoundResults(null), 4800);
      },

      gameOver: ({ winner, target, delay, crewWon }) => {
        settled();
        setRoom((prev) => prev && { ...prev, status: 'finished', winner, crewWon });
        setOutcome({ winner: clean(winner), target: target ?? null });
        later('result', () => goTo('result'), delay || 0);
      },

      returnedToLobby: ({ room: next }) => {
        if (!applyRoom(next)) return;
        resetGame();
        goTo('lobby');
      },

      playerLeft: ({ room: next, leftPlayer }) => {
        if (!applyRoom(next)) return;
        notify(`${clean(leftPlayer)} was removed`);
      },

      timeUp: ({ players }) => {
        if (!players.length) return;
        const mine = players.includes(now.current.session?.nickname);
        notify(mine ? 'You ran out of time' : players.length > 1 ? `${players.length} players ran out of time` : `${clean(players[0])} ran out of time`);
      },

      rematchRequested: ({ playerName }) => notify(`${clean(playerName)} wants a rematch`),

      reaction: ({ playerName, reaction }) => {
        const id = `${Date.now()}-${Math.random()}`;
        playPop();
        setReactions((prev) => {
          const taken = new Set(prev.map((r) => r.lane));
          const lane = [0, 1, 2, 3, 4].find((l) => !taken.has(l)) ?? 0;
          return [...prev, { id, name: clean(playerName), reaction, lane }];
        });
        setTimeout(() => setReactions((prev) => prev.filter((r) => r.id !== id)), 2200);
      },

      kicked: () => exitToLanding('The host removed you from the room.'),

      error: ({ message }) => {
        if (attempt.current !== null) {
          // The lobby forgets players who drop, so walk back in under the same name
          const { session: s, phase: p, room: r } = now.current;
          if (message === 'Player not found in room' && (p === 'landing' || r?.status === 'waiting')) {
            wsService.send({ action: 'joinRoom', roomId: s.roomId, playerName: s.nickname, sessionId: s.sessionId });
          } else if (SEAT_LOST.includes(message)) {
            exitToLanding(message === 'Room not found' ? 'That room has closed.' : message);
          } // anything else is a hiccup: the grace timer will try again
          return;
        }
        if (now.current.phase === 'landing') {
          cancel('join');
          setBusy(false);
          setLandingError(message);
          return;
        }
        settled();
        pendingGuess.current = null;
        setLocalLock(message === 'You already guessed this round!' || message === 'Your number is already locked in!');
        notify(message, 'error');
      },
    };
    const offs = Object.entries(handlers).map(([type, fn]) => wsService.on(type, fn));
    return () => offs.forEach((off) => off());
  }, [applyRoom, cancel, exitToLanding, goTo, later, notify, reconnected, resetGame, saveSession, settled]);

  // Someone is missing: keep asking the server whether their time is up
  const missing = Boolean(room?.players.some((p) => p.isDisconnected && !p.gone));
  useEffect(() => {
    if (!missing) return undefined;
    const timer = setInterval(() => wsService.send({ action: 'checkAway', roomId: now.current.session?.roomId }), AWAY_CHECK);
    return () => clearInterval(timer);
  }, [missing]);

  // The same goes for a player who is here but not playing. Every room message restarts this
  const turnEnds = useMemo(() => (room?.status === 'playing' && room.turnLeft !== undefined ? Date.now() + room.turnLeft : null), [room]);
  useEffect(() => {
    if (turnEnds === null) return undefined;
    let timer;
    const ask = () => {
      wsService.send({ action: 'checkAway', roomId: now.current.session?.roomId });
      timer = setTimeout(ask, AWAY_CHECK);
    };
    timer = setTimeout(ask, Math.max(0, turnEnds - Date.now()) + LATE_GUESS);
    return () => clearTimeout(timer);
  }, [turnEnds]);

  // ── Player actions ──────────────────────────────
  const me = session?.nickname || '';
  const roomId = session?.roomId || '';
  const isHost = room?.hostName === me;
  const shownMode = (isHost && mode) || room?.gameMode || DEFAULT_MODE;
  const send = (message) => {
    const sent = wsService.send({ ...message, roomId });
    if (!sent) notify('Not connected yet. Try again in a moment.', 'error');
    return sent;
  };

  const leave = () => {
    wsService.send({ action: 'leaveRoom', roomId }); // on purpose, so nobody waits for us
    exitToLanding();
  };

  const chooseMode = (next) => {
    setMode(next);
    if (room.status === 'waiting') send({ action: 'setGameMode', gameMode: next });
  };
  const startGame = () => send({ action: 'startGame', gameMode: shownMode });
  const guess = useCallback((n, targetPlayerName) => {
    const { gameMode, phase: step } = now.current.room;
    const setting = step === 'setting';
    if (!wsService.send({ action: setting ? 'setSecret' : 'guess', roomId, guess: String(n), targetPlayerName })) return;
    pendingGuess.current = n;
    setSubmitting(true);
    if (setting || gameMode === 'elimination') setLocalLock(true);
    later('reply', () => {
      setSubmitting(false);
      // No confirmation: let them try again unless the server says otherwise
      if (pendingGuess.current !== null) setLocalLock(false);
    }, REPLY_TIMEOUT);
  }, [later, roomId]);

  const screens = {
    landing: () => (
      <LandingPage inviteCode={invite} initialName={me || start.resume?.nickname} busy={busy} error={landingError} onClearError={() => setLandingError('')}
        onCreateRoom={(name) => enter(name, { action: 'createRoom', gameMode: DEFAULT_MODE })}
        onJoinRoom={(name, code) => enter(name, { action: 'joinRoom', roomId: code })} />
    ),
    lobby: () => (
      <Lobby players={room.players} roomId={roomId} me={me} isHost={isHost} hostName={room.hostName} mode={shownMode} status={room.status} notify={notify}
        onSetMode={chooseMode} onStart={startGame} onLeave={leave} onKick={(name) => send({ action: 'kickPlayer', targetPlayerName: name })} />
    ),
    playing: () => (
      <GamePhase gameState={room} me={me} submitting={submitting} localLock={localLock} roundResults={roundResults} offline={reconnecting} turnEnds={turnEnds}
        onReturn={() => send({ action: 'reconnect', sessionId: session.sessionId })}
        onGuess={guess} onReact={(reaction) => send({ action: 'reaction', reaction })} onLeave={leave} />
    ),
    result: () => (
      <ResultPhase {...outcome} room={room} me={me} isHost={isHost} log={log}
        onPlayAgain={() => (isHost ? startGame() : send({ action: 'rematchRequest', playerName: me }))}
        onBackToRoom={() => (isHost ? send({ action: 'returnToLobby' }) : goTo('lobby'))} onLeave={leave} />
    ),
  };
  const screen = phase === 'landing' || room ? phase : 'landing';

  return (
    <>
      <Toast toast={toast} onDismiss={() => setToast(null)} />
      {reconnecting && (
        <p role="status" className="fixed inset-x-0 bottom-0 z-50 bg-brass text-dial text-center font-plate font-semibold text-lg py-2" style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}>
          {phase === 'landing' ? 'Getting you back in…' : 'Connection lost. Getting you back in…'}
        </p>
      )}
      <ReactionLayer reactions={reactions} />
      {/* No exit animation: a new screen must never wait on the old one */}
      <motion.div key={screen} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
        {screens[screen]()}
      </motion.div>
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user"><Game /></MotionConfig>
    </ErrorBoundary>
  );
}
