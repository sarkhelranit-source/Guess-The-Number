import { HEATS } from '../../lib/guesses';

/** What each temperature means, as distance from the number. `active` marks the latest result. */
export default function HeatKey({ active = null, title = true, className = '' }) {
  return (
    <div className={`font-plate font-semibold leading-none ${className}`}>
      {title && <p className="text-base mb-1.5">How far a guess is from the number</p>}
      <ul className="grid grid-cols-5 gap-1 text-center text-dial" aria-label="Temperature key: how far a guess is from the number">
        {Object.entries(HEATS).map(([heat, { word, range, color }]) => (
          <li key={heat} aria-current={heat === active || undefined} className="rounded py-1.5"
            style={{ background: color, boxShadow: heat === active ? '0 0 0 2px #182925, 0 0 0 4px #FFE9C2' : undefined }}>
            <span className="block text-sm leading-none">{word}</span>
            <span className="block text-lg leading-none font-bold mt-0.5">{range}<span className="sr-only"> away</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
