import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import VaultDoor from './ui/VaultDoor';
import RangeStrip from './ui/RangeStrip';
import SoundToggle from './ui/SoundToggle';
import { Exit } from './ui/icons';
import { HEATS } from '../lib/guesses';
import { buzz } from '../lib/haptics';
import { playBolt, playClick, playDoor, playVictory } from '../services/soundManager';

const count = (n, thing, many = `${thing}s`) => `${n} ${n === 1 ? thing : many}`;

function verdict({ gameMode: mode, heist, crewWon }, winner, won) {
  if (mode === 'heist') {
    const { opened, safes, left } = heist;
    if (crewWon) return [`All ${safes} safes cracked`, left ? `The crew had ${count(left, 'guess', 'guesses')} to spare.` : 'The crew did it on the very last guess.'];
    return ['Out of guesses', opened.length ? `The crew opened ${opened.length} of ${safes} safes.` : 'The crew never got a safe open.'];
  }
  if (winner === 'No one') return ['Nobody made it', 'The last players went out together.'];
  if (mode === 'trap') return won ? ['You never set off the alarm', 'You are the last one left.'] : [`${winner} never set off the alarm`, 'They are the last one left.'];
  if (mode === 'duel') return won ? ['Your safe held', 'Yours is the last one still shut.'] : [`${winner}'s safe held`, 'Theirs is the last one still shut.'];
  return won ? ['You outlasted them all', 'Every round, someone else was further off.'] : [`${winner} is the last one left`, 'Everyone else was too far off.'];
}

/** How the game went: a row per round, per safe or per player's number. */
function Recap({ room, log, target, winner, me }) {
  const { gameMode: mode, heist, messages, secrets } = room;
  if (mode === 'heist') {
    const shut = room.crewWon || !messages.length ? [] : [{ target, tries: [...messages].reverse(), shut: true }];
    const safes = [...heist.opened, ...shut];
    return (
      <Section title="Safe by safe">
        {safes.map((s, i) => (
          <li key={i}>
            <p className="font-plate font-semibold text-lg mb-1">Safe {i + 1}: {s.target}. {s.shut ? `Still shut after ${count(s.tries.length, 'guess', 'guesses')}` : `Opened on guess ${s.tries.length + 1}`}</p>
            <RangeStrip ends={false} height={26} target={s.target} label={s.tries.map((g) => `${g.guess} was ${g.heat}`).join(', ')}
              marks={s.tries.map((g, n) => ({ id: n, n: g.guess, color: HEATS[g.heat].color }))} />
          </li>
        ))}
      </Section>
    );
  }
  if (mode === 'duel') {
    if (!secrets) return null;
    return (
      <Section title="What everyone was hiding">
        {Object.entries(secrets).map(([name, n]) => (
          <li key={name} className="nameplate h-11 px-4 text-xl"><span className="truncate">{name}{name === me && ' (you)'}</span>
            <span className="ml-auto">{n}</span><span className="w-20 text-right">{name === winner ? 'Held' : 'Cracked'}</span></li>
        ))}
      </Section>
    );
  }
  if (!log.length) return null;
  return (
    <Section title="Round by round">
      {log.map((r, i) => (
        <li key={i}>
          <p className="font-plate font-semibold text-lg mb-1">Round {i + 1}: {r.target}. {r.eliminated.length ? `Out: ${r.eliminated.join(', ')}` : 'A tie'}</p>
          <RangeStrip ends={false} height={26} target={r.target} label={r.guesses.map((g) => `${g.name} guessed ${g.guess}`).join(', ')}
            marks={r.guesses.map((g) => ({ id: g.name, n: g.guess, color: r.eliminated.includes(g.name) ? HEATS.boiling.color : g.name === me ? '#D0A047' : '#C5CCC6' }))} />
        </li>
      ))}
    </Section>
  );
}
const Section = ({ title, children }) => (
  <section className="mt-7"><h2 className="text-2xl mb-3">{title}</h2><ul className="grid gap-3">{children}</ul></section>
);

export default function ResultPhase({ winner, me, isHost, room, target, log, onPlayAgain, onBackToRoom, onLeave }) {
  const { hostName } = room;
  const won = room.gameMode === 'heist' ? Boolean(room.crewWon) : winner === me;
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const [title, line] = verdict(room, winner, won);

  useEffect(() => {
    playBolt();
    const timers = [
      setTimeout(() => { setOpen(true); playDoor(); }, 650),
      setTimeout(() => { if (won) { playVictory(); buzz('win'); } }, 1500),
    ];
    return () => timers.forEach(clearTimeout);
  }, [won]);

  return (
    <main className="screen result">
      <div className="result-door">
        <VaultDoor open={open} inside={
          <motion.div className="text-center font-plate font-bold leading-none" initial={{ scale: 0.6 }} animate={{ scale: open ? 1 : 0.6 }} transition={{ delay: 0.35, type: 'spring', stiffness: 200, damping: 14 }}>
            <span className="block text-2xl mb-1">{target == null ? 'Open' : 'The number'}</span>
            {target != null && <span className="block text-[9rem] lg:text-[14rem] leading-[0.85]">{target}</span>}
          </motion.div>
        }>
          <div className="w-full h-full grid place-items-center">
            <motion.svg viewBox="-100 -100 200 200" className="h-3/4 w-3/4" initial={{ rotate: 0 }} animate={{ rotate: 220 }} transition={{ duration: 0.65, ease: 'easeInOut' }} aria-hidden="true">
              {[0, 72, 144, 216, 288].map((a) => <g key={a} transform={`rotate(${a})`}><rect x="-7" y="-92" width="14" height="80" rx="4" fill="#C5CCC6" /><circle cy="-86" r="13" fill="#D0A047" /></g>)}
              <circle r="30" fill="#D0A047" /><circle r="13" fill="#121513" />
            </motion.svg>
          </div>
        </VaultDoor>
      </div>

      <div className="result-text">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: open ? 1 : 0, y: open ? 0 : 16 }} transition={{ delay: 0.5 }}>
          <h1 className="text-5xl lg:text-7xl leading-[0.95]" aria-live="polite">{title}</h1>
          <p className="text-lg lg:text-xl mt-2">{line}</p>
          <Recap room={room} log={log} target={target} winner={winner} me={me} />
        </motion.div>
      </div>

      <div className="result-actions flex gap-3">
        <button type="button" className="btn btn-brass flex-1 min-h-[56px] !px-3" disabled={asked} onClick={() => { playBolt(); buzz('lock'); onPlayAgain(); if (!isHost) setAsked(true); }}>
          {isHost ? 'Play again' : asked ? `Asked ${hostName}` : 'Ask for a rematch'}
        </button>
        <button type="button" className="btn btn-steel flex-1 min-h-[56px] !px-3" onClick={() => { playClick(); onBackToRoom(); }}>{isHost ? 'Change mode' : 'Back to lobby'}</button>
      </div>
      <div className="result-tools flex gap-2">
        <SoundToggle />
        <button type="button" className="btn btn-quiet btn-icon" aria-label="Leave room" onClick={() => { playClick(); onLeave(); }}><Exit /></button>
      </div>
    </main>
  );
}
