import { playClick } from '../../services/soundManager';
import { buzz } from '../../lib/haptics';
import { Erase } from './icons';

export default function Keypad({ onDigit, onErase, onClear, disabled }) {
  const press = (action) => () => { playClick(); buzz('tap'); action(); };
  const digit = (d) => (
    <button key={d} type="button" className="btn btn-steel key" disabled={disabled} onClick={press(() => onDigit(d))}>{d}</button>
  );
  return (
    <div className="keys h-full" role="group" aria-label="Number keypad">
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit)}
      <button type="button" className="btn btn-quiet key !text-lg" disabled={disabled} onClick={press(onClear)}>Clear</button>
      {digit(0)}
      <button type="button" className="btn btn-quiet key" disabled={disabled} onClick={press(onErase)} aria-label="Delete last digit"><Erase /></button>
    </div>
  );
}
