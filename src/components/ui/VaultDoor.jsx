import { motion, useReducedMotion } from 'framer-motion';

const RIVETS = [['4%', '4%'], ['96%', '4%'], ['4%', '96%'], ['96%', '96%'], ['50%', '3.5%'], ['50%', '96.5%']];

/** A safe seen head-on. `children` sit on the door; `inside` is what it hides. */
export default function VaultDoor({ open = false, children, inside }) {
  const reduced = useReducedMotion();
  return (
    <div className="relative w-full h-full rounded-xl bg-steel p-[3.5%]" style={{ perspective: 1100, boxShadow: '0 6px 0 #6F7B75' }}>
      <div className="relative w-full h-full" style={{ transformStyle: 'preserve-3d' }}>
        {inside && (
          <motion.div className="absolute inset-0 rounded-lg bg-lamp text-dial grid place-items-center overflow-hidden"
            style={{ boxShadow: 'inset 0 0 0 10px #8A6526, inset 0 14px 40px #8A6526' }}
            initial={false} animate={{ opacity: open ? 1 : 0 }} transition={{ duration: 0.25 }}>
            {inside}
          </motion.div>
        )}
        <motion.div className="absolute inset-0 rounded-lg bg-enamel" initial={false}
          style={{ transformOrigin: 'left center', boxShadow: 'inset 0 0 0 2px #182925, inset 0 0 0 9px #3D5E55', pointerEvents: open ? 'none' : 'auto', backfaceVisibility: 'hidden' }}
          animate={reduced ? { opacity: open ? 0 : 1 } : { rotateY: open ? -112 : 0 }}
          transition={{ duration: reduced ? 0.3 : 1.1, ease: [0.5, 0, 0.2, 1] }}>
          {RIVETS.map(([left, top]) => (
            <span key={left + top} className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-steel-shade" style={{ left, top, boxShadow: 'inset 0 -2px 0 #182925' }} />
          ))}
          <div className="absolute inset-[8%]">{children}</div>
        </motion.div>
      </div>
    </div>
  );
}
