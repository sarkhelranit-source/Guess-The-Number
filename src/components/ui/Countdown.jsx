import { useEffect, useState } from 'react';

const URGENT = 10;
const secondsTo = (ends) => Math.max(0, Math.round((ends - Date.now()) / 1000));

/** Seconds left to play. Stands out when it is `mine` and nearly over. Nothing if `ends` is null. */
export default function Countdown({ ends, mine }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (ends === null) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(timer);
  }, [ends]);
  if (ends === null) return null;

  const left = secondsTo(ends);
  return (
    <span role="timer" aria-label={`${left} seconds left`}
      className={`flex-none min-w-[2.75rem] rounded px-2 py-1 text-center font-plate font-bold text-xl leading-none tabular-nums ${mine && left <= URGENT ? 'bg-alarm-light text-dial' : ''}`}>
      {left}s
    </span>
  );
}
