import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Dial from './ui/Dial';
import Keypad from './ui/Keypad';
import RangeStrip from './ui/RangeStrip';
import ConfirmButton from './ui/ConfirmButton';
import SoundToggle from './ui/SoundToggle';
import { PlayerTag } from './ui/Nameplate';
import { ReactionButton } from './ui/Reactions';
import { DialIcon, Down, Exit, Pad, Up } from './ui/icons';
import { HEATS, openRange, typeDigit } from '../lib/guesses';
import { modeById } from '../lib/modes';
import { buzz } from '../lib/haptics';
import { playAlarm, playBolt, playClick, playGuessSubmit, playHeat, playHigher, playLower } from '../services/soundManager';

const names = (list) => (list.length > 2 ? `${list.length} players` : list.join(' and '));

/** Guesses drop in, then the number shows, then the verdict. Fits the server's 5 s pause. */
function RoundReveal({ results, me }) {
  const { target, guesses, eliminated, isTiebreaker } = results;
  const [verdict, setVerdict] = useState(false);
  const sorted = useMemo(() => [...guesses].sort((a, b) => a.diff - b.diff), [guesses]);

  useEffect(() => {
    playBolt();
    const timer = setTimeout(() => {
      setVerdict(true);
      if (eliminated.length) { playAlarm(); buzz(eliminated.includes(me) ? 'alarm' : 'hint'); }
    }, 1900);
    return () => clearTimeout(timer);
  }, [eliminated, me]);

  const out = verdict ? eliminated : [];
  return (
    <motion.div role="dialog" aria-label="Round results" className="fixed inset-0 z-30 bg-enamel-deep overflow-y-auto grid place-items-center screen"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <div className="w-full max-w-xl">
        <p className="text-xl">The number was</p>
        <motion.p className="font-plate font-bold text-8xl leading-none mb-5" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.2, type: 'spring', stiffness: 300, damping: 18 }}>{target}</motion.p>
        <RangeStrip height={52} target={target} targetDelay={1.2} dropDelay={0.15}
          marks={sorted.map((g) => ({ id: g.name, n: g.guess, color: out.includes(g.name) ? HEATS.boiling.color : '#C5CCC6' }))}
          label={`Number ${target}. ${sorted.map((g) => `${g.name} guessed ${g.guess}`).join(', ')}`} />
        <ul className="mt-5 grid gap-1.5">
          {sorted.map((g) => (
            <li key={g.name} className={`flex items-baseline gap-3 rounded px-3 py-1.5 font-plate font-semibold text-xl transition-colors ${out.includes(g.name) ? 'bg-alarm-light text-dial' : 'bg-enamel'}`}>
              <span className="truncate">{g.name}{g.name === me && ' (you)'}</span>
              <span className="ml-auto">{g.guess}</span>
              <span className="w-20 text-right">{g.diff === 0 ? 'exact' : `${g.diff} away`}</span>
            </li>
          ))}
        </ul>
        <p className="mt-5 min-h-[2.5em] font-plate font-bold text-2xl" aria-live="assertive">
          {verdict && (eliminated.length ? `${names(eliminated)} ${eliminated.length === 1 ? 'is' : 'are'} out.${isTiebreaker ? ' Everyone else tied.' : ''}`
            : isTiebreaker ? 'A dead tie. Nobody is out, so go again.' : 'Nobody is out.')}
        </p>
      </div>
    </motion.div>
  );
}

/** The latest news, big enough to read at a glance. */
function Hint({ mode, last, me, turnName, myTurn, locked, waitingFor, out }) {
  if (mode === 'elimination') {
    if (out) return "You're out. Watch how it ends.";
    if (locked) return waitingFor.length ? `Locked in. Waiting for ${names(waitingFor)}.` : 'Locked in.';
    return 'One blind guess. Furthest from the number is out.';
  }
  if (mode === 'race') {
    if (!last) return 'Pick a number and try it.';
    const higher = last.hint === 'higher';
    return (
      <span className="inline-flex items-center gap-2 text-3xl">
        <motion.span initial={{ y: higher ? 14 : -14 }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 400, damping: 12 }} className="text-brass">{higher ? <Up size={30} /> : <Down size={30} />}</motion.span>
        {higher ? 'Higher' : 'Lower'} than {last.guess}
      </span>
    );
  }
  const next = myTurn ? 'Your turn.' : `${turnName}'s turn.`;
  if (!last) return `${next} ${myTurn ? 'Everyone will see how hot you are.' : ''}`;
  return (
    <span>
      {last.name === me ? 'Your' : `${last.name}'s`} {last.guess} is{' '}
      <span className="rounded px-1.5 text-dial" style={{ background: HEATS[last.heat].color }}>{HEATS[last.heat].word}</span>. {next}
    </span>
  );
}

export default function GamePhase({ gameState, me, log, submitting, localLock, roundResults, offline, onGuess, onReact, onLeave }) {
  const mode = gameState.gameMode;
  const [value, setValue] = useState(50);
  const fresh = useRef(true); // the next digit starts a new number
  const [pad, setPad] = useState(() => { try { return localStorage.getItem('gtn_pad') || 'dial'; } catch { return 'dial'; } });

  const lockedNames = gameState.lockedPlayers; // undefined on older servers
  const outNames = (mode === 'elimination' && gameState.eliminated) || [];
  const out = outNames.includes(me);
  const locked = mode === 'elimination' && (localLock || Boolean(lockedNames?.includes(me)));
  const turnName = mode === 'proximity' ? gameState.players[gameState.currentTurnIndex]?.name : null;
  const myTurn = mode === 'proximity' ? turnName === me : !out && !locked;
  const blocked = !myTurn || offline || Boolean(roundResults) || gameState.status === 'finished';
  const canSubmit = !blocked && !submitting && value !== null;
  const waitingFor = gameState.players.filter((p) => !p.isDisconnected && p.name !== me && !outNames.includes(p.name) && !lockedNames?.includes(p.name)).map((p) => p.name);

  const last = log[log.length - 1];
  const { lo, hi } = mode === 'race' ? openRange(log) : { lo: 1, hi: 100 };
  const marks = useMemo(() => (mode === 'proximity' ? log.map((g, i) => ({ id: i, n: g.guess, color: HEATS[g.heat].color })) : []), [mode, log]);

  // Sound and buzz for whatever just happened
  const heard = useRef(log.length);
  useEffect(() => {
    if (log.length > heard.current && last) {
      if (last.heat) playHeat(last.heat);
      else if (last.hint === 'higher') playHigher();
      else if (last.hint === 'lower') playLower();
      buzz('hint');
    }
    heard.current = log.length;
  }, [log, last]);
  useEffect(() => { if (mode === 'proximity' && myTurn) buzz('lock'); }, [mode, myTurn]);

  const turnTo = useCallback((n) => { fresh.current = true; setValue(n); }, []);
  const nudge = useCallback((by) => { fresh.current = true; setValue((v) => Math.min(100, Math.max(1, (v ?? 50) + by))); }, []);
  const digit = useCallback((d) => {
    const startOver = fresh.current;
    fresh.current = false;
    setValue((v) => typeDigit(v, d, startOver));
  }, []);
  const erase = useCallback(() => { fresh.current = false; setValue((v) => (v >= 10 ? Math.floor(v / 10) : null)); }, []);
  const clear = useCallback(() => setValue(null), []);
  const submit = useCallback(() => {
    if (!canSubmit) return;
    playGuessSubmit();
    buzz('lock');
    fresh.current = true;
    onGuess(value);
  }, [canSubmit, onGuess, value]);

  useEffect(() => {
    const onKey = (e) => {
      if (blocked || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) digit(Number(e.key));
      else if (e.key === 'Backspace') erase();
      else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') nudge(1);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') nudge(-1);
      else if (e.key === 'Enter' && !e.target.closest?.('button')) submit();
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

  const action = out ? 'Out' : locked ? 'Locked in' : mode === 'proximity' && !myTurn ? 'Wait' : submitting ? 'Trying…' : `Try ${value ?? ''}`;

  return (
    <main className="screen game" data-pad={pad}>
      <header className="area-head flex items-center gap-2">
        <h1 className="text-2xl lg:text-4xl mr-auto">{modeById(mode).name}</h1>
        {lockedNames && <ReactionButton onReact={onReact} />}
        <SoundToggle />
        <ConfirmButton className="btn-quiet btn-icon" armedClassName="!w-auto !px-3 !bg-alarm-light !text-dial" confirm="Leave?" aria-label="Leave game" onConfirm={onLeave}><Exit /></ConfirmButton>
      </header>

      <ul className="area-players flex gap-2 overflow-x-auto no-scrollbar pb-0.5 lg:flex-wrap lg:overflow-visible" aria-label="Players">
        {gameState.players.map((p) => (
          <PlayerTag key={p.name} name={p.name} isMe={p.name === me} away={p.isDisconnected} turn={mode === 'proximity' && p.name === turnName}
            out={outNames.includes(p.name)}
            lock={mode !== 'elimination' ? undefined : p.name === me ? locked : lockedNames ? lockedNames.includes(p.name) : undefined} />
        ))}
      </ul>

      <div className="area-strip"><RangeStrip lo={lo} hi={hi} marks={marks} pick={value} /></div>

      <div className="area-hint min-h-[2.75rem] flex flex-col justify-center gap-2 min-w-0">
        <p className="font-plate font-semibold text-xl lg:text-2xl leading-tight" aria-live="polite">
          <Hint mode={mode} last={last} me={me} turnName={turnName} myTurn={myTurn} locked={locked} waitingFor={waitingFor} out={out} />
        </p>
        {mode !== 'elimination' && log.length > 1 && (
          <ol className="game-tape flex gap-3 overflow-x-auto no-scrollbar font-plate font-semibold text-base leading-none" aria-label="Earlier guesses, newest first">
            {log.slice(0, -1).map((g, i) => (
              <li key={i} className="flex-none flex items-center gap-1.5">
                {g.heat ? <><span className="w-3 h-3 rounded-sm" style={{ background: HEATS[g.heat].color }} />{g.guess} {HEATS[g.heat].word}</>
                  : <>{g.guess} {g.hint === 'higher' ? <Up size={15} /> : <Down size={15} />}<span className="sr-only">{g.hint}</span></>}
              </li>
            )).reverse()}
          </ol>
        )}
      </div>

      <div className="area-dial dial-slot"><Dial value={value} onChange={turnTo} disabled={blocked} lo={lo} hi={hi} marks={marks} label="Your guess" /></div>
      <div className="area-keys min-h-0"><Keypad onDigit={digit} onErase={erase} onClear={clear} disabled={blocked} /></div>

      <div className="area-act flex gap-2 pb-1">
        <button type="button" className="btn btn-quiet pad-toggle !w-14 !px-0 min-h-[56px]" aria-label={pad === 'dial' ? 'Use keypad' : 'Use dial'} onClick={swapPad}>{pad === 'dial' ? <Pad /> : <DialIcon />}</button>
        <button type="button" className="btn btn-steel !px-0 w-14 min-h-[56px] flex-none" aria-label="One lower" disabled={blocked || value === 1} onClick={() => { playClick(); nudge(-1); }}>−1</button>
        <button type="button" className="btn btn-brass flex-1 min-h-[56px] !px-2 !text-2xl" disabled={!canSubmit} onClick={submit}>{action}</button>
        <button type="button" className="btn btn-steel !px-0 w-14 min-h-[56px] flex-none" aria-label="One higher" disabled={blocked || value === 100} onClick={() => { playClick(); nudge(1); }}>+1</button>
      </div>

      <AnimatePresence>{roundResults && <RoundReveal key="reveal" results={roundResults} me={me} />}</AnimatePresence>
    </main>
  );
}
