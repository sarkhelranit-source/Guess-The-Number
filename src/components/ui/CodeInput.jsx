import { useState } from 'react';
import { motion } from 'framer-motion';
import { cleanCode } from '../../lib/names';
import { codeFromUrl } from '../../lib/invite';
import { playDialTick } from '../../services/soundManager';

/** Four tumblers over one real input, so typing, paste and autofill all work. */
export default function CodeInput({ value, onChange, invalid, describedBy, autoFocus }) {
  const [focused, setFocused] = useState(false);
  const update = (text) => { playDialTick(); onChange(cleanCode(text)); };
  return (
    <div className="relative grid grid-cols-4 gap-2">
      {[0, 1, 2, 3].map((i) => {
        const active = focused && i === Math.min(value.length, 3);
        return (
          <div key={i} aria-hidden="true" className="h-16 rounded-md bg-dial grid place-items-center overflow-hidden font-plate font-bold text-4xl"
            style={{ boxShadow: `inset 0 0 0 ${active || invalid ? 2.5 : 1.5}px ${invalid ? '#FF9A85' : active ? '#D0A047' : '#5C7A71'}` }}>
            {value[i] && (
              <motion.span key={value[i]} initial={{ y: 40 }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 30 }}>{value[i]}</motion.span>
            )}
          </div>
        );
      })}
      <input
        id="room-code" className="absolute inset-0 w-full h-full opacity-0 cursor-text text-base" value={value}
        onChange={(e) => update(e.target.value)}
        onPaste={(e) => {
          const code = codeFromUrl(e.clipboardData.getData('text').trim());
          if (code) { e.preventDefault(); update(code); }
        }}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoFocus={autoFocus}
        aria-invalid={invalid} aria-describedby={describedBy}
      />
    </div>
  );
}
