import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Dial from './ui/Dial';
import VaultDoor from './ui/VaultDoor';
import CodeInput from './ui/CodeInput';
import SoundToggle from './ui/SoundToggle';
import { Back } from './ui/icons';
import { cleanName, MAX_NAME } from '../lib/names';
import { playBolt, playClick, playError } from '../services/soundManager';
import { buzz } from '../lib/haptics';

// Server errors that belong to a field rather than a toast
const CODE_ERRORS = {
  'Room not found': 'No room has that code. Check it with the host.',
  'Game already started': 'That game has already started. Ask the host to let you in next time.',
};
const NAME_ERRORS = { 'Name already taken in this room': 'Someone in that room has this name. Pick another.' };

export default function LandingPage({ onCreateRoom, onJoinRoom, inviteCode, busy, error, onClearError, initialName }) {
  const [view, setView] = useState(inviteCode ? 'join' : 'menu');
  const [name, setName] = useState(initialName || '');
  const [code, setCode] = useState(inviteCode || '');
  const [dial, setDial] = useState(50);

  useEffect(() => { if (error) { playError(); buzz('alarm'); } }, [error]);

  const go = (next) => { playClick(); onClearError(); setView(next); };
  const joining = view === 'join';
  const nameError = NAME_ERRORS[error];
  const codeError = joining && CODE_ERRORS[error];
  const otherError = error && !nameError && !codeError ? error : '';
  const ready = name.trim() && (!joining || code.length === 4);

  const submit = (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    playBolt();
    buzz('lock');
    onClearError();
    if (joining) onJoinRoom(name.trim(), code);
    else onCreateRoom(name.trim());
  };

  return (
    <main className="screen landing" data-view={view === 'menu' ? 'menu' : 'form'}>
      <div className="landing-sound"><SoundToggle /></div>
      <div className="landing-door">
        <VaultDoor>
          <div className="dial-slot w-full h-full"><Dial value={dial} onChange={setDial} label="Practice dial" /></div>
        </VaultDoor>
      </div>

      <div className="landing-panel">
        <h1 className="text-[2.6rem] min-[360px]:text-5xl min-[400px]:text-6xl lg:text-8xl leading-[0.9]">Guess The Number</h1>
        <p className="landing-intro mt-3 mb-6 text-lg lg:text-xl max-w-[34ch]">The safe opens on one number from 1 to 100. Find it before your friends do.</p>

        <AnimatePresence mode="wait" initial={false}>
          {view === 'menu' ? (
            <motion.div key="menu" className="grid gap-4 min-[400px]:grid-cols-2" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.15 }}>
              <button type="button" className="btn btn-brass min-h-[56px]" disabled={busy} onClick={() => go('create')}>Create room</button>
              <button type="button" className="btn btn-steel min-h-[56px]" disabled={busy} onClick={() => go('join')}>Join room</button>
            </motion.div>
          ) : (
            <motion.form key={view} onSubmit={submit} noValidate className="landing-form grid gap-4" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} transition={{ duration: 0.15 }}>
              {joining && (
                <div>
                  <label htmlFor="room-code" className="block font-medium mb-1.5">Room code</label>
                  <CodeInput value={code} onChange={(c) => { setCode(c); if (codeError) onClearError(); }} invalid={Boolean(codeError)} describedBy="code-error" />
                  <p id="code-error" className="text-alarm-light mt-1.5 empty:hidden" role="alert">{codeError}</p>
                </div>
              )}
              <div>
                <label htmlFor="player-name" className="block font-medium mb-1.5">Your name</label>
                <input id="player-name" className="field" value={name} maxLength={MAX_NAME + 5} autoComplete="nickname" enterKeyHint="go"
                  autoFocus={window.matchMedia('(pointer: fine)').matches}
                  onChange={(e) => { setName(cleanName(e.target.value)); if (nameError) onClearError(); }}
                  aria-invalid={Boolean(nameError)} aria-describedby="name-error" />
                <p id="name-error" className="text-alarm-light mt-1.5 empty:hidden" role="alert">{nameError}</p>
              </div>
              <div className="flex gap-3">
                <button type="button" className="btn btn-quiet !px-4 min-h-[56px]" aria-label="Back" onClick={() => go('menu')}><Back /></button>
                <button type="submit" className="btn btn-brass flex-1 min-h-[56px]" disabled={!ready || busy}>
                  {busy ? (joining ? 'Joining…' : 'Creating…') : joining ? 'Join room' : 'Create room'}
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
        <p className="text-alarm-light mt-4 empty:hidden" role="alert">{otherError}</p>
      </div>
    </main>
  );
}
