import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ConfirmButton from './ui/ConfirmButton';
import HeatKey from './ui/HeatKey';
import RangeStrip from './ui/RangeStrip';
import SoundToggle from './ui/SoundToggle';
import { Check, Copy, Exit, Share } from './ui/icons';
import { copyText, shareInvite } from '../lib/invite';
import { HEATS } from '../lib/guesses';
import { MODES, modeById } from '../lib/modes';
import { buzz } from '../lib/haptics';
import { playBolt, playClick, playJoin } from '../services/soundManager';

const STEEL = '#C5CCC6';
const DEMOS = {
  trap: { lo: 31, hi: 58, pick: 47, label: 'Example: misses have closed the range to 31 to 58' },
  duel: { lo: 31, hi: 58, pick: 47, label: "Example: a rival's number is somewhere from 31 to 58" },
  heist: {
    marks: [['freezing', 12], ['warm', 50], ['boiling', 74]].map(([h, n]) => ({ n, color: HEATS[h].color, label: HEATS[h].word })),
    label: 'Example: 12 was freezing, 50 was warm, 74 was boiling',
  },
  elimination: {
    marks: [{ n: 20, color: HEATS.boiling.color, label: 'Out' }, { n: 58, color: STEEL, label: 'Safe' }, { n: 76, color: STEEL, label: 'Safe' }],
    target: 66, label: 'Example: the number was 66, so the guess of 20 is out',
  },
};

export default function Lobby({ players, roomId, me, isHost, mode, status, onSetMode, onStart, onLeave, onKick, hostName, notify }) {
  const [copied, setCopied] = useState(false);
  const present = players.filter((p) => !p.isDisconnected);
  const count = useRef(present.length);
  const active = modeById(mode);
  const tooFew = present.length < active.min;

  useEffect(() => {
    if (present.length > count.current) { playJoin(); buzz('tap'); }
    count.current = present.length;
  }, [present.length]);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    playClick();
    if (await copyText(roomId)) setCopied(true);
    else notify("Couldn't copy the code. It's " + roomId, 'error');
  };
  const share = async () => {
    playClick();
    const outcome = await shareInvite(roomId);
    if (outcome === 'copied') notify('Invite link copied');
    if (outcome === 'failed') notify("Couldn't copy the link. Share the code instead.", 'error');
  };
  const pick = (id) => {
    if (!isHost || id === mode) return;
    playBolt();
    buzz('tap');
    onSetMode(id);
  };

  return (
    <main className="screen max-w-5xl mx-auto flex flex-col gap-6 !pb-0 lg:pt-8">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl">Lobby</h1>
        <div className="flex gap-2">
          <SoundToggle />
          <button type="button" className="btn btn-quiet btn-icon" aria-label="Leave room" onClick={() => { playClick(); onLeave(); }}><Exit /></button>
        </div>
      </header>

      <section aria-label="Room code" className="flex flex-col sm:flex-row sm:items-end gap-4">
        <div className="grid grid-cols-4 gap-2 w-full sm:max-w-sm" role="img" aria-label={`Room code ${roomId.split('').join(' ')}`}>
          {roomId.split('').map((char, i) => (
            <span key={i} className="h-20 rounded-md bg-dial grid place-items-center overflow-hidden font-plate font-bold text-6xl" style={{ boxShadow: 'inset 0 0 0 2px #8B9791' }}>
              <motion.span initial={{ y: 70 }} animate={{ y: 0 }} transition={{ delay: 0.1 + i * 0.09, type: 'spring', stiffness: 300, damping: 22 }}>{char}</motion.span>
            </span>
          ))}
        </div>
        <div className="flex gap-3 flex-1 sm:flex-none">
          <button type="button" className="btn btn-steel flex-1" onClick={share}><Share /> Invite</button>
          <button type="button" className="btn btn-quiet flex-1" onClick={copy}>{copied ? <><Check /> Copied</> : <><Copy /> Copy code</>}</button>
        </div>
      </section>

      <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:gap-12">
        <section aria-labelledby="mode-title">
          <h2 id="mode-title" className="text-2xl mb-3">{isHost ? 'Choose a mode' : `${hostName} is choosing the mode`}</h2>
          <div role="radiogroup" aria-labelledby="mode-title" className="grid grid-cols-2 sm:grid-cols-4 rounded-md bg-dial p-1" style={{ boxShadow: 'inset 0 0 0 1.5px #5C7A71' }}
            onKeyDown={(e) => {
              const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
              if (!step || !isHost) return;
              e.preventDefault();
              const next = (MODES.indexOf(active) + step + MODES.length) % MODES.length;
              pick(MODES[next].id);
              e.currentTarget.children[next].focus();
            }}>
            {MODES.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={m.id === mode} tabIndex={m.id === mode ? 0 : -1} disabled={!isHost}
                className={`relative h-12 rounded font-plate font-bold text-xl sm:text-lg md:text-xl transition-colors ${m.id === mode ? 'text-dial' : 'text-lamp'} ${isHost ? '' : 'cursor-default'}`}
                onClick={() => pick(m.id)}>
                {m.id === mode && <motion.span layoutId="mode-bolt" className="absolute inset-0 rounded bg-brass" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                <span className="relative">{m.name}</span>
              </button>
            ))}
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={mode} className="mt-5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
              <h3 className="text-xl mb-1">{active.summary}</h3>
              <p className="max-w-[56ch] mb-4 lg:min-h-[4.5em]">{active.rules}</p>
              <RangeStrip {...DEMOS[active.id]} dropDelay={0.15} targetDelay={0.7} />
              {active.id === 'heist' && <HeatKey className="mt-4" />}
            </motion.div>
          </AnimatePresence>
        </section>

        <section aria-labelledby="players-title">
          <h2 id="players-title" className="text-2xl mb-3">{present.length === 1 ? '1 player' : `${present.length} players`}</h2>
          <ul className="grid gap-2.5">
            <AnimatePresence initial={false}>
              {present.map((p) => (
                <motion.li key={p.name} layout="position" className="nameplate h-14 pl-4 pr-1.5 text-2xl"
                  initial={{ x: 60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 60, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
                  <span className="truncate">{p.name}{p.name === me && ' (you)'}</span>
                  {p.name === hostName && <span className="ml-auto mr-2 text-base font-bold bg-dial text-lamp rounded px-2 py-0.5">Host</span>}
                  {isHost && p.name !== me && (
                    <ConfirmButton className="ml-auto !min-h-[44px] !px-3 !text-lg hover:bg-steel-shade" armedClassName="bg-alarm-light" confirm="Remove?" aria-label={`Remove ${p.name}`} onConfirm={() => onKick(p.name)}>Remove</ConfirmButton>
                  )}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      </div>

      <div className="sticky bottom-0 mt-auto -mx-4 px-4 pt-3 bg-enamel-deep border-t border-enamel-light lg:static lg:mt-2 lg:border-0" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
        {isHost ? (
          <>
            {tooFew && <p className="text-center lg:text-left mb-2">{active.name} needs at least {active.min} players.</p>}
            <button type="button" className="btn btn-brass w-full lg:w-80 min-h-[56px] !text-2xl" disabled={tooFew} onClick={() => { playBolt(); buzz('lock'); onStart(); }}>Start game</button>
          </>
        ) : (
          <p className="text-center lg:text-left text-lg min-h-[56px] flex items-center justify-center lg:justify-start">{status === 'finished' ? `${hostName} is still looking at the results.` : `Waiting for ${hostName} to start.`}</p>
        )}
      </div>
    </main>
  );
}
