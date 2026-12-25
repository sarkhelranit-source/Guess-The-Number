import { forwardRef } from 'react';
import { motion } from 'framer-motion';

/** A small sliding bolt: out while thinking, home when locked in. */
const Bolt = ({ shut }) => (
  <svg width="30" height="16" viewBox="0 0 30 16" aria-hidden="true" className="flex-none">
    <rect x="0.75" y="2" width="28.5" height="12" rx="2" fill="#121513" />
    <motion.rect y="4.5" height="7" width="15" rx="1.5" initial={false} animate={{ x: shut ? 12 : 3, fill: shut ? '#D0A047' : '#8B9791' }}
      transition={{ type: 'spring', stiffness: 500, damping: 24 }} />
  </svg>
);

/**
 * In-game player tag. `lock`: undefined hides the bolt, otherwise open/shut.
 * `note` is extra text. With `onAim` the tag is a button that picks this player's safe.
 */
export const PlayerTag = forwardRef(function PlayerTag({ name, isMe, turn, out, lock, away, note, aimed, onAim }, ref) {
  const status = out ? 'out' : away ? 'disconnected' : turn ? 'their turn' : lock === undefined ? '' : lock ? 'locked in' : 'still choosing';
  return (
    <motion.li ref={ref} layout="position" className={`nameplate h-9 px-3 flex-none text-lg ${turn ? 'is-turn' : ''} ${aimed ? 'is-aim' : ''} ${out ? 'is-out' : ''} ${away && !out ? 'opacity-60' : ''}`}
      initial={{ opacity: 0, y: -8 }} animate={{ opacity: away && !out ? 0.6 : 1, y: 0 }}>
      {onAim
        ? <button type="button" className="font-plate font-semibold after:absolute after:-inset-1 after:rounded focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-[3px] focus-visible:after:outline-lamp" aria-pressed={aimed} aria-label={`Aim at ${name}'s safe`} onClick={onAim}>{name}</button>
        : <span>{name}{isMe && ' (you)'}</span>}
      {note && <span className="text-base font-bold whitespace-nowrap">{note}</span>}
      {away && !out && <span className="text-sm">Away</span>}
      {lock !== undefined && !out && !away && <Bolt shut={lock} />}
      {status && <span className="sr-only">, {status}</span>}
    </motion.li>
  );
});
