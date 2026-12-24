import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import VaultDoor from './ui/VaultDoor';
import RangeStrip from './ui/RangeStrip';
import SoundToggle from './ui/SoundToggle';
import { Exit } from './ui/icons';
import { HEATS, openRange } from '../lib/guesses';
import { buzz } from '../lib/haptics';
import { playBolt, playClick, playDoor, playVictory } from '../services/soundManager';

function verdict(mode, winner, won) {
  if (mode === 'elimination') {
    if (winner === 'No one') return ['Nobody made it', 'The last players went out together.'];
    return won ? ['You outlasted them all', 'Every round, someone else was further off.'] : [`${winner} is the last one left`, 'Everyone else was too far off.'];
  }
  if (won) return ['You cracked it', mode === 'race' ? 'You got there first.' : 'You read the heat better than anyone.'];
  return [`${winner} cracked it`, mode === 'race' ? 'They got there first.' : 'They put the clues together before you.'];
}

/** How the number was closed in on, one row per guess or round. */
function Recap({ mode, log, target, me }) {
  if (mode === 'elimination') {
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
  const tries = log.filter((g) => g.hint !== 'hit');
  if (mode === 'proximity') {
    if (!tries.length) return null;
    return (
      <Section title={tries.length === 1 ? '1 miss before it opened' : `${tries.length} misses before it opened`}>
        <li><RangeStrip target={target} height={40} targetDelay={0.8} dropDelay={0.05} marks={tries.map((g, i) => ({ id: i, n: g.guess, color: HEATS[g.heat].color }))} /></li>
        <li>
          <ol className="grid gap-1">
            {tries.map((g, i) => (
              <li key={i} className="flex items-center gap-2.5 font-plate font-semibold text-lg">
                <span className="w-3.5 h-3.5 rounded-sm flex-none" style={{ background: HEATS[g.heat].color }} />
                <span className="w-8">{g.guess}</span><span className="w-20">{HEATS[g.heat].word}</span><span className="truncate">{g.name === me ? 'You' : g.name}</span>
              </li>
            ))}
          </ol>
        </li>
      </Section>
    );
  }
  if (!tries.length) return null;
  return (
    <Section title={tries.length === 1 ? 'Your 1 miss' : `Your ${tries.length} misses`}>
      {tries.map((g, i) => {
        const { lo, hi } = openRange(tries.slice(0, i + 1));
        return (
          <li key={i} className="flex items-center gap-3">
            <span className="font-plate font-bold text-xl w-8 text-right">{g.guess}</span>
            <div className="flex-1"><RangeStrip ends={false} height={22} lo={lo} hi={hi} target={target} label={`After ${g.guess}: ${lo} to ${hi} still possible`} /></div>
          </li>
        );
      })}
    </Section>
  );
}
const Section = ({ title, children }) => (
  <section className="mt-7"><h2 className="text-2xl mb-3">{title}</h2><ul className="grid gap-3">{children}</ul></section>
);

export default function ResultPhase({ winner, me, isHost, hostName, mode, target, log, onPlayAgain, onBackToRoom, onLeave }) {
  const won = winner === me;
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const [title, line] = verdict(mode, winner, won);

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
          <Recap mode={mode} log={log} target={target} me={me} />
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
