import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Smile } from './icons';

const FACES = [['laugh', '😂', 'Laugh'], ['wow', '😮', 'Wow'], ['fire', '🔥', 'Fire'], ['cold', '🥶', 'Freezing'], ['clap', '👏', 'Clap']];
const COOLDOWN = 1100; // the server allows one a second

export function ReactionButton({ onReact }) {
  const [open, setOpen] = useState(false);
  const [resting, setResting] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (e.key === 'Escape' || (e.type === 'pointerdown' && !box.current?.contains(e.target))) setOpen(false); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', close); };
  }, [open]);

  useEffect(() => {
    if (!resting) return undefined;
    const timer = setTimeout(() => setResting(false), COOLDOWN);
    return () => clearTimeout(timer);
  }, [resting]);

  return (
    <div ref={box} className="relative">
      <button type="button" className="btn btn-quiet btn-icon" aria-label="Send a reaction" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Smile /></button>
      <AnimatePresence>
        {open && (
          <motion.div className="absolute right-0 top-[52px] z-40 flex bg-steel rounded-md p-1" style={{ transformOrigin: 'top right', boxShadow: '0 4px 0 #121513' }}
            initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }} transition={{ duration: 0.12 }}>
            {FACES.map(([id, face, label]) => (
              <button key={id} type="button" aria-label={label} disabled={resting}
                className="w-11 h-11 text-2xl rounded active:scale-90 transition-transform disabled:opacity-40"
                onClick={() => { onReact(id); setResting(true); }}>{face}</button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Reactions drift up the right edge, tagged with the sender. */
export function ReactionLayer({ reactions }) {
  return (
    <div className="fixed right-4 bottom-40 z-40 pointer-events-none" aria-live="polite">
      <AnimatePresence>
        {reactions.map((r) => (
          <motion.div key={r.id} className="absolute right-0 bottom-0 whitespace-nowrap rounded-md bg-lamp text-dial font-plate font-semibold text-lg px-3 py-1"
            initial={{ y: 30, scale: 0.4, opacity: 0 }} animate={{ y: -r.lane * 46, scale: 1, opacity: 1 }} exit={{ y: -r.lane * 46 - 60, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}>
            <span className="text-2xl align-middle">{FACES.find(([id]) => id === r.reaction)?.[1]}</span> {r.name}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
