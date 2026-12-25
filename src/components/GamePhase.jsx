import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Dial from './ui/Dial';
import Keypad from './ui/Keypad';
import HeatKey from './ui/HeatKey';
import RangeStrip from './ui/RangeStrip';
import ConfirmButton from './ui/ConfirmButton';
import SoundToggle from './ui/SoundToggle';
import { PlayerTag } from './ui/Nameplate';
import Countdown from './ui/Countdown';
import { ReactionButton } from './ui/Reactions';
import { DialIcon, Down, Exit, Pad, Up } from './ui/icons';
import { HEATS, typeDigit } from '../lib/guesses';
import { modeById } from '../lib/modes';
import { buzz } from '../lib/haptics';
import { playAlarm, playBolt, playClick, playDoor, playGuessSubmit, playHeat, playHigher, playLower } from '../services/soundManager';

const FULL = { lo: 1, hi: 100 };
const NO_FEED = [];
const names = (list) => (list.length > 2 ? `${list.length} players` : list.join(' and '));

const REVEALS = { trap: 'The alarm was set on', safe: 'The safe opened on' };

function revealVerdict({ kind, eliminated, isTiebreaker, safe, safes, left }) {
  if (kind === 'safe') return `Safe ${safe} of ${safes} is open. ${left === 0 ? 'But you are out of guesses.' : left === 1 ? '1 guess left.' : `${left} guesses left.`}`;
  if (eliminated.length) return `${names(eliminated)} ${eliminated.length === 1 ? 'is' : 'are'} out.${isTiebreaker ? ' Everyone else tied.' : ''}`;
  return isTiebreaker ? 'A dead tie. Nobody is out, so go again.' : 'Nobody is out.';
}

/** Guesses drop in, then the number shows, then the verdict. Fits the server's 5 s pause. */
function RoundReveal({ results, me }) {
  const { kind, target, guesses, eliminated } = results;
  const [verdict, setVerdict] = useState(false);
  const sorted = useMemo(() => [...guesses].sort((a, b) => a.diff - b.diff), [guesses]);

  useEffect(() => {
    playBolt();
    const timer = setTimeout(() => {
      setVerdict(true);
      if (kind === 'safe') { playDoor(); buzz('win'); }
      if (eliminated.length) { playAlarm(); buzz(eliminated.includes(me) ? 'alarm' : 'hint'); }
    }, 1900);
    return () => clearTimeout(timer);
  }, [eliminated, kind, me]);

  const out = verdict ? eliminated : [];
  return (
    <motion.div role="dialog" aria-label="Round results" className="fixed inset-0 z-30 bg-enamel-deep overflow-y-auto grid place-items-center screen"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <div className="w-full max-w-xl">
        <p className="text-xl">{REVEALS[kind] || 'The number was'}</p>
        <motion.p className="font-plate font-bold text-8xl leading-none mb-5" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.2, type: 'spring', stiffness: 300, damping: 18 }}>{target}</motion.p>
        <RangeStrip height={52} target={target} targetDelay={1.2} dropDelay={0.15}
          marks={sorted.map((g, i) => ({ id: i, n: g.guess, color: g.heat ? HEATS[g.heat].color : out.includes(g.name) ? HEATS.boiling.color : '#C5CCC6' }))}
          label={`Number ${target}. ${sorted.map((g) => (g.name ? `${g.name} guessed ${g.guess}` : `${g.guess} was ${g.heat}`)).join(', ')}`} />
        {!kind && <ul className="mt-5 grid gap-1.5">
          {sorted.map((g) => (
            <li key={g.name} className={`flex items-baseline gap-3 rounded px-3 py-1.5 font-plate font-semibold text-xl transition-colors ${out.includes(g.name) ? 'bg-alarm-light text-dial' : 'bg-enamel'}`}>
              <span className="truncate">{g.name}{g.name === me && ' (you)'}</span>
              <span className="ml-auto">{g.guess}</span>
              <span className="w-20 text-right">{g.diff === 0 ? 'exact' : `${g.diff} away`}</span>
            </li>
          ))}
        </ul>}
        <p className="mt-5 min-h-[2.5em] font-plate font-bold text-2xl" aria-live="assertive">
          {verdict && revealVerdict(results)}
        </p>
      </div>
    </motion.div>
  );
}

const Heat = ({ heat }) => <span className="rounded px-1.5 text-dial" style={{ background: HEATS[heat].color }}>{HEATS[heat].word}</span>;

/** What the latest guess told everyone. */
function News({ last, me }) {
  const who = (name, end = '') => (name === me ? (end ? 'your' : 'You') : name + end);
  if (last.heat) return <>{last.nickname === me ? 'Your' : `${last.nickname}'s`} {last.guess} is <Heat key={last.at} heat={last.heat} />, {HEATS[last.heat].range} away.</>;
  if (last.hint === 'cracked') return <>{who(last.nickname)} cracked {who(last.target, "'s")} safe. It was {last.guess}.</>;
  if (last.hint === 'missed') return last.target === me ? <>{last.nickname} guessed wrong. Your vault is safe for now.</> : <>{last.nickname} guessed wrong on {last.target}'s safe.</>;
  const higher = last.hint === 'higher';
  const arrow = <span className="inline-block align-[-3px] text-brass">{higher ? <Up size={20} /> : <Down size={20} />}</span>;
  if (last.target) return <>{last.target}'s number is {arrow} {last.hint} than {last.guess}.</>;
  return <>{who(last.nickname)} survived {last.guess}. The alarm is {arrow} {last.hint}.</>;
}

/** The latest news, big enough to read at a glance. */
function Hint({ mode, setting, last, me, turnName, myTurn, locked, waitingFor, out, gone, aim, alone, range }) {
  if (gone) return 'You ran out of time twice, so the others are playing on.';
  if (setting || mode === 'elimination') {
    if (out) return "You're out. Watch how it ends.";
    if (locked) return waitingFor.length ? `Locked in. Waiting for ${names(waitingFor)}.` : 'Locked in.';
    return setting ? 'Choose the number that guards your safe. Rivals will try to guess it.' : 'One blind guess. Furthest from the number is out.';
  }
  let next = myTurn ? 'Your turn.' : `${turnName}'s turn.`;
  if (myTurn && mode === 'duel' && aim && !last) next = `Your turn. Crack ${aim}'s safe.`;
  if (myTurn && mode === 'trap') {
    if (alone) next = 'Everyone else has gone. Pick any number to win.';
    else if (range.lo === range.hi) next = `Only ${range.lo} is left. Bad luck!`;
    else if (!last) next = "Your turn. Don't hit the hidden number.";
  }
  if (!last) return mode === 'heist' && myTurn ? 'Your turn. Hotter means closer.' : next;
  return <><News last={last} me={me} /> {next}</>;
}

export default function GamePhase({ gameState, me, submitting, localLock, roundResults, offline, turnEnds, onGuess, onReturn, onReact, onLeave }) {
  const mode = gameState.gameMode;
  const [value, setValue] = useState(50);
  const live = useRef(50); // the same number, readable before the next render (fast typing, then Enter)
  const change = useCallback((next) => { live.current = next(live.current); setValue(live.current); }, []);
  const fresh = useRef(true); // the next digit starts a new number
  const [pad, setPad] = useState(() => { try { return localStorage.getItem('gtn_pad') || 'dial'; } catch { return 'dial'; } });

  const { players, lockedPlayers = [], heist } = gameState;
  const setting = gameState.phase === 'setting'; // duel: everyone is choosing their own number
  const locking = setting || mode === 'elimination'; // all at once, rather than in turns
  const outNames = gameState.eliminated || [];
  const out = outNames.includes(me);
  const gone = !out && Boolean(players.find((p) => p.name === me)?.gone); // idle for too long
  const locked = locking && (localLock || lockedPlayers.includes(me));
  const turnName = locking ? null : players[gameState.currentTurnIndex]?.name;
  const myTurn = locking ? !out && !locked : turnName === me;
  const rivals = players.filter((p) => p.name !== me && !outNames.includes(p.name));
  const present = rivals.filter((p) => !p.gone);
  const waitingFor = present.filter((p) => !lockedPlayers.includes(p.name)).map((p) => p.name);

  const cracking = gameState.phase === 'cracking';
  const [picked, setPicked] = useState(null); // whose safe we are aiming at
  const aim = cracking ? (rivals.find((p) => p.name === picked) || rivals[0])?.name : undefined;
  const { lo, hi } = gameState.range || gameState.ranges?.[aim] || FULL;
  const inRange = value !== null && value >= lo && value <= hi;
  const blocked = !myTurn || offline || Boolean(roundResults) || gameState.status === 'finished';
  const ready = !blocked && !submitting;

  // When the range moves, bring the number along to its nearest edge
  useEffect(() => { fresh.current = true; change((v) => Math.min(hi, Math.max(lo, v ?? lo))); }, [change, lo, hi]);

  const feed = gameState.messages || NO_FEED; // newest first
  const last = feed[0];
  // Older guesses. In a duel, only our own on the safe we are aiming at
  const earlier = feed.slice(1).filter((g) => mode !== 'duel' || (g.nickname === me && g.target === aim && g.hint !== 'cracked'));
  const marks = useMemo(() => (mode === 'heist' ? feed.map((g) => ({ id: g.at, n: g.guess, color: HEATS[g.heat].color })) : []), [mode, feed]);

  // Sound and buzz for whatever just happened
  const heard = useRef(last?.at);
  useEffect(() => {
    if (last && last.at !== heard.current) {
      if (last.heat) playHeat(last.heat);
      else if (last.hint === 'cracked') (last.target === me ? playAlarm : playDoor)();
      else if (last.hint === 'missed') playBolt();
      else if (last.hint === 'higher') playHigher();
      else playLower();
      buzz(last.hint === 'cracked' && last.target === me ? 'alarm' : 'hint');
    }
    heard.current = last?.at;
  }, [last, me]);
  useEffect(() => { if (!locking && myTurn) buzz('lock'); }, [locking, myTurn]);

  const turnTo = useCallback((n) => { fresh.current = true; change(() => n); }, [change]);
  const nudge = useCallback((by) => { fresh.current = true; change((v) => Math.min(hi, Math.max(lo, (v ?? 50) + by))); }, [change, lo, hi]);
  const digit = useCallback((d) => {
    const startOver = fresh.current;
    fresh.current = false;
    change((v) => typeDigit(v, d, startOver));
  }, [change]);
  const erase = useCallback(() => { fresh.current = false; change((v) => (v >= 10 ? Math.floor(v / 10) : null)); }, [change]);
  const clear = useCallback(() => change(() => null), [change]);
  const submit = useCallback(() => {
    const n = live.current;
    if (!ready || n === null || n < lo || n > hi) return;
    playGuessSubmit();
    buzz('lock');
    fresh.current = true;
    onGuess(n, aim);
  }, [aim, hi, lo, onGuess, ready]);

  useEffect(() => {
    const onKey = (e) => {
      if (blocked || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) digit(Number(e.key));
      else if (e.key === 'Backspace') erase();
      else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') nudge(1);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') nudge(-1);
      // Enter works other buttons as usual, but on the safe already aimed at it means "guess"
      else if (e.key === 'Enter' && !e.target.closest?.('button:not([aria-pressed="true"])')) submit();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [blocked, digit, erase, nudge, submit]);

  const swapPad = () => {
    const next = pad === 'dial' ? 'keys' : 'dial';
    playClick();
    setPad(next);
    try { localStorage.setItem('gtn_pad', next); } catch { /* storage blocked */ }
  };

  const action = out ? 'Out' : gone ? "I'm back" : locked ? 'Locked in' : !myTurn ? 'Wait' : submitting ? 'Trying…'
    : value !== null && !inRange ? (lo === hi ? `Only ${lo}` : `${lo} to ${hi}`) : `${setting ? 'Lock in' : 'Try'} ${value ?? ''}`;
  const lockFor = (p) => (!locking ? undefined : p.name === me ? locked : lockedPlayers.includes(p.name));
  const noteFor = (p) => {
    if (mode !== 'duel') return null;
    if (p.name === me) return gameState.secret;
    const range = cracking && !outNames.includes(p.name) && gameState.ranges?.[p.name];
    return range ? (range.lo === range.hi ? range.lo : `${range.lo}–${range.hi}`) : null;
  };

  return (
    <main className="screen game" data-pad={pad}>
      <header className="area-head flex items-center gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="text-2xl lg:text-4xl leading-none">{modeById(mode).name}</h1>
          {heist && <p className="font-plate font-semibold text-base lg:text-xl leading-none mt-1 whitespace-nowrap">Safe {heist.safe}/{heist.safes}, {heist.left} {heist.left === 1 ? 'guess' : 'guesses'} left</p>}
        </div>
        <Countdown ends={turnEnds} mine={myTurn} />
        <ReactionButton onReact={onReact} />
        <SoundToggle />
        <ConfirmButton className="btn-quiet btn-icon" armedClassName="!w-auto !px-3 !bg-alarm-light !text-dial" confirm="Leave?" aria-label="Leave game" onConfirm={onLeave}><Exit /></ConfirmButton>
      </header>

      <ul className={`area-players flex gap-2 overflow-x-auto no-scrollbar lg:flex-wrap lg:overflow-visible ${cracking ? 'gap-3 p-1' : 'pb-0.5'}`} aria-label="Players">
        {(cracking ? [...players].sort((a, b) => (a.name === me) - (b.name === me)) : players).map((p) => ( // rivals first, to tap
          <PlayerTag key={p.name} name={p.name} isMe={p.name === me} away={p.isDisconnected || p.gone} turn={p.name === turnName} out={outNames.includes(p.name)}
            lock={lockFor(p)} note={noteFor(p)} aimed={p.name === aim}
            onAim={cracking && rivals.includes(p) ? () => { playClick(); setPicked(p.name); } : undefined} />
        ))}
      </ul>

      <div className="area-strip"><RangeStrip lo={lo} hi={hi} marks={marks} pick={value} /></div>
      {mode === 'heist' && <HeatKey active={last?.heat} title={false} className="area-heat" />}

      <div className="area-hint min-h-[2.75rem] flex flex-col justify-center gap-2 min-w-0">
        <p className="font-plate font-semibold text-xl lg:text-2xl leading-tight" aria-live="polite">
          <Hint mode={mode} setting={setting} last={last} me={me} turnName={turnName} myTurn={myTurn} locked={locked} waitingFor={waitingFor}
            out={out} gone={gone} aim={aim} alone={!present.length} range={{ lo, hi }} />
        </p>
        {earlier.length > 0 && (
          <ol className="game-tape flex gap-3 overflow-x-auto no-scrollbar font-plate font-semibold text-base leading-none" aria-label="Earlier guesses, newest first">
            {mode === 'duel' && <li className="flex-none">Your guesses:</li>}
            {earlier.map((g) => (
              <li key={g.at} className="flex-none flex items-center gap-1.5">
                {g.heat && <><span className="w-3 h-3 rounded-sm" style={{ background: HEATS[g.heat].color }} />{g.guess} {HEATS[g.heat].word}</>}
                {!g.heat && <>{g.guess} {g.hint === 'higher' ? <Up size={15} /> : <Down size={15} />}<span className={mode === 'duel' ? '' : 'sr-only'}>{g.hint}</span></>}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="area-dial dial-slot"><Dial value={value} onChange={turnTo} disabled={blocked} lo={lo} hi={hi} marks={marks} label={setting ? 'Your secret number' : 'Your guess'} /></div>
      <div className="area-keys min-h-0"><Keypad onDigit={digit} onErase={erase} onClear={clear} disabled={blocked} /></div>

      <div className="area-act flex gap-2 pb-1">
        <button type="button" className="btn btn-quiet pad-toggle !w-14 !px-0 min-h-[56px]" aria-label={pad === 'dial' ? 'Use keypad' : 'Use dial'} onClick={swapPad}>{pad === 'dial' ? <Pad /> : <DialIcon />}</button>
        <button type="button" className="btn btn-steel !px-0 w-14 min-h-[56px] flex-none" aria-label="One lower" disabled={blocked || (value !== null && value <= lo)} onClick={() => { playClick(); nudge(-1); }}>−1</button>
        <button type="button" className="btn btn-brass flex-1 min-h-[56px] !px-2 !text-2xl" disabled={gone ? offline : !ready || !inRange} onClick={gone ? onReturn : submit}>{action}</button>
        <button type="button" className="btn btn-steel !px-0 w-14 min-h-[56px] flex-none" aria-label="One higher" disabled={blocked || (value !== null && value >= hi)} onClick={() => { playClick(); nudge(1); }}>+1</button>
      </div>

      <AnimatePresence>{roundResults && <RoundReveal key="reveal" results={roundResults} me={me} />}</AnimatePresence>
    </main>
  );
}
