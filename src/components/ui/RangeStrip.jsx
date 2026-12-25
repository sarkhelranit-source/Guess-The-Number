import { motion } from 'framer-motion';

const at = (n) => `${((n - 0.5) / 100) * 100}%`;
const slide = { type: 'spring', stiffness: 260, damping: 26 };
// Labels near either end lean inwards so they never leave the strip
const lean = (n) => (n < 12 ? '-12%' : n > 88 ? '-88%' : '-50%');

/**
 * The whole 1–100 range as a slot. Shutters cover what is ruled out;
 * marks, the current pick and the revealed target sit where they fall.
 */
export default function RangeStrip({ lo = 1, hi = 100, marks = [], pick = null, target = null, targetDelay = 0, dropDelay = 0, ends = true, height = 34, label }) {
  const named = marks.some((m) => m.label);
  return (
    <div role="img" aria-label={label || (lo === 1 && hi === 100 ? 'Range 1 to 100' : `Still possible: ${lo} to ${hi}`)}>
      <div className="relative rounded bg-dial overflow-hidden" style={{ height, boxShadow: 'inset 0 0 0 1.5px #5C7A71' }}>
        {Array.from({ length: 9 }, (_, i) => (i + 1) * 10).map((n) => (
          <span key={n} className="absolute bottom-0 w-px bg-lamp/40" style={{ left: at(n), height: n === 50 ? '45%' : '25%' }} />
        ))}
        <motion.div className="absolute inset-y-0 left-0 bg-steel-shade border-r-[3px] border-brass" initial={false}
          animate={{ width: `${lo - 1}%`, opacity: lo > 1 ? 1 : 0 }} transition={slide} />
        <motion.div className="absolute inset-y-0 right-0 bg-steel-shade border-l-[3px] border-brass" initial={false}
          animate={{ width: `${100 - hi}%`, opacity: hi < 100 ? 1 : 0 }} transition={slide} />
        {marks.map((m, i) => (
          <motion.span key={m.id ?? `${m.n}-${i}`} className="absolute top-[15%] bottom-[15%] w-[6px] -ml-[3px] rounded-sm"
            style={{ left: at(m.n), background: m.color }}
            initial={{ y: -height, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...slide, delay: dropDelay ? dropDelay * (i + 1) : 0 }} />
        ))}
        {pick !== null && (
          <span className="absolute inset-y-0 w-[3px] -ml-[1.5px] bg-brass" style={{ left: at(pick) }} />
        )}
        {target !== null && (
          <motion.span className="absolute inset-y-0 w-[8px] -ml-[4px] bg-lamp" style={{ left: at(target) }}
            initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: targetDelay, duration: 0.2 }} />
        )}
      </div>
      {named && (
        <div className="relative h-5 mt-1 font-plate font-semibold text-sm" aria-hidden="true">
          {marks.filter((m) => m.label).map((m, i) => (
            <span key={m.id ?? i} className="absolute whitespace-nowrap" style={{ left: at(m.n), transform: `translateX(${lean(m.n)})` }}>{m.label}</span>
          ))}
        </div>
      )}
      {ends && !named && (
        <div className="flex justify-between font-plate font-semibold text-base leading-none mt-1.5" aria-hidden="true">
          <span>{lo}</span>
          {(lo > 1 || hi < 100) && <span>{hi - lo + 1 === 1 ? '1 number left' : `${hi - lo + 1} numbers left`}</span>}
          <span>{hi}</span>
        </div>
      )}
    </div>
  );
}
