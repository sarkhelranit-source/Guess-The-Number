import { useEffect, useState } from 'react';
import { playClick, playError } from '../../services/soundManager';

/** First tap arms it, second tap within 3 seconds does it. */
export default function ConfirmButton({ children, confirm, onConfirm, className = '', armedClassName = '', ...rest }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button type="button" {...rest} aria-label={armed ? confirm : rest['aria-label']} className={`btn ${className} ${armed ? armedClassName : ''}`}
      onClick={() => { if (armed) { playClick(); onConfirm(); } else { playError(); setArmed(true); } }}>
      {armed ? confirm : children}
    </button>
  );
}
