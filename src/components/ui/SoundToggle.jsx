import { useSyncExternalStore } from 'react';
import { isMuted, playClick, setMuted, subscribeMuted } from '../../services/soundManager';
import { SoundOff, SoundOn } from './icons';

export default function SoundToggle() {
  const muted = useSyncExternalStore(subscribeMuted, isMuted);
  return (
    <button type="button" className="btn btn-quiet btn-icon" aria-label="Sound" aria-pressed={!muted}
      onClick={() => { setMuted(!muted); playClick(); }}>
      {muted ? <SoundOff /> : <SoundOn />}
    </button>
  );
}
