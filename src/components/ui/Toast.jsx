import { AnimatePresence, motion } from 'framer-motion';

/** One message at a time, top of screen. `toast`: { id, text, tone: 'info' | 'error' } */
export default function Toast({ toast, onDismiss }) {
  return (
    <div className="fixed inset-x-0 z-50 flex justify-center px-4 pointer-events-none" style={{ top: 'max(12px, env(safe-area-inset-top))' }} aria-live="polite">
      <AnimatePresence>
        {toast && (
          <motion.button key={toast.id} type="button" onClick={onDismiss}
            className={`pointer-events-auto min-h-[44px] rounded-md px-5 py-2 font-plate font-semibold text-lg leading-tight text-left ${toast.tone === 'error' ? 'bg-alarm-light text-dial' : 'bg-lamp text-dial'}`}
            style={{ boxShadow: '0 4px 0 #121513' }}
            initial={{ y: -70 }} animate={{ y: 0 }} exit={{ y: -90 }} transition={{ type: 'spring', stiffness: 420, damping: 32 }}>
            {toast.text}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
