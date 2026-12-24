import { memo, useCallback, useEffect, useRef } from 'react';
import { animate, useMotionValue, useReducedMotion } from 'framer-motion';
import { playDialTick } from '../../services/soundManager';
import { buzz } from '../../lib/haptics';

const STEP = 3.6; // degrees per number
const numberAt = (rotation) => ((((Math.round(-rotation / STEP) - 1) % 100) + 100) % 100) + 1;
const clamp = (n) => Math.min(100, Math.max(1, n));

/** The numbered disc. Redrawn only when the open range or the marks change. */
const Face = memo(function Face({ lo, hi, marks }) {
  return (
    <>
      <circle r="178" fill="#121513" />
      {Array.from({ length: 100 }, (_, i) => i + 1).map((n) => {
        const major = n % 10 === 0;
        const open = n >= lo && n <= hi;
        return (
          <g key={n} transform={`rotate(${n * STEP})`} opacity={open ? 1 : 0.22}>
            <line y1="-173" y2={major ? -151 : n % 5 === 0 ? -158 : -163} stroke="#FFE9C2" strokeWidth={major ? 3.5 : 1.8} />
            {major && (
              <text y="-122" textAnchor="middle" fill="#FFE9C2" fontSize="29" fontWeight="600" fontFamily="'Barlow Condensed', sans-serif">{n}</text>
            )}
          </g>
        );
      })}
      {marks.map((m, i) => (
        <circle key={`${m.n}-${i}`} transform={`rotate(${m.n * STEP})`} cy="-163" r="7.5" fill={m.color} stroke="#121513" strokeWidth="2.5" />
      ))}
      {/* Knurled grip turns with the disc, so motion is visible at the centre too */}
      <circle r="92" fill="#8A6526" />
      <circle r="89" fill="none" stroke="#D0A047" strokeWidth="9" strokeDasharray="5 4.32" />
      <circle r="84" fill="#D0A047" />
    </>
  );
});

const NO_MARKS = [];

/**
 * A combination dial, 1 to 100. Drag to spin, tap a number to bring it to the pointer,
 * or use the arrow, Page and Home/End keys.
 */
export default function Dial({ value, onChange, disabled = false, lo = 1, hi = 100, marks = NO_MARKS, label = 'Combination dial' }) {
  const reduced = useReducedMotion();
  const rotation = useMotionValue(-(value ?? 50) * STEP);
  const disc = useRef(null);
  const shown = useRef(value ?? 50); // number under the pointer
  const byHand = useRef(false); // is the user (or their flick) turning it?
  const motion = useRef(null);
  const drag = useRef(null);
  const emit = useRef(onChange);
  emit.current = onChange;

  useEffect(() => {
    const draw = (deg) => {
      disc.current?.setAttribute('transform', `rotate(${deg})`);
      const n = numberAt(deg);
      if (n === shown.current) return;
      shown.current = n;
      playDialTick();
      if (byHand.current) {
        buzz('tick');
        emit.current?.(n);
      }
    };
    disc.current?.setAttribute('transform', `rotate(${rotation.get()})`);
    const stop = rotation.on('change', draw);
    return () => { stop(); motion.current?.stop(); };
  }, [rotation]);

  const spinTo = useCallback((deg, spring) => {
    motion.current?.stop();
    if (reduced) rotation.set(deg);
    else motion.current = animate(rotation, deg, { type: 'spring', stiffness: 170, damping: 24, restDelta: 0.05, ...spring });
  }, [reduced, rotation]);

  // Number changed elsewhere (keypad, ±1): turn the short way round to it
  useEffect(() => {
    if (value === null || value === undefined || value === shown.current) return;
    byHand.current = false;
    const now = rotation.get();
    const delta = ((((-value * STEP - now) % 360) + 540) % 360) - 180;
    spinTo(now + delta);
  }, [value, rotation, spinTo]);

  // Turn ended mid-drag or mid-flick: stop taking input
  useEffect(() => {
    if (!disabled) return;
    drag.current = null;
    if (byHand.current) {
      byHand.current = false;
      spinTo(Math.round(rotation.get() / STEP) * STEP);
    }
  }, [disabled, rotation, spinTo]);

  const polar = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left - box.width / 2;
    const y = e.clientY - box.top - box.height / 2;
    return { angle: (Math.atan2(y, x) * 180) / Math.PI, radius: Math.hypot(x, y) / (box.width / 2) };
  };

  const onPointerDown = (e) => {
    if (disabled || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    motion.current?.stop();
    byHand.current = true;
    drag.current = { id: e.pointerId, ...polar(e), x: e.clientX, y: e.clientY, moved: false, speed: 0, time: e.timeStamp };
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    const { angle, radius } = polar(e);
    const delta = ((angle - d.angle + 540) % 360) - 180;
    d.angle = angle;
    if (!d.moved) { d.moved = true; d.time = e.timeStamp; return; }
    if (radius < 0.12) return; // angle is meaningless at the very centre
    const dt = Math.max(1, e.timeStamp - d.time);
    d.speed = d.speed * 0.6 + (delta / dt) * 0.4;
    d.time = e.timeStamp;
    rotation.set(rotation.get() + delta);
  };

  const onPointerUp = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    let goal = rotation.get();
    if (d.moved) {
      const resting = e.timeStamp - d.time > 60;
      if (!resting && Math.abs(d.speed) > 0.15) goal += d.speed * 190;
    } else if (d.radius > 0.5) {
      goal -= ((d.angle + 90 + 540) % 360) - 180; // tapped a number: bring it under the pointer
    }
    spinTo(Math.round(goal / STEP) * STEP, { velocity: d.moved ? d.speed * 1000 : 0, damping: 28 });
  };

  const onKeyDown = (e) => {
    const from = value ?? shown.current;
    const next = {
      ArrowUp: from + 1, ArrowRight: from + 1, ArrowDown: from - 1, ArrowLeft: from - 1,
      PageUp: from + 10, PageDown: from - 10, Home: 1, End: 100,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    if (!disabled) onChange?.(clamp(next));
  };

  return (
    <svg
      className="dial" viewBox="-200 -200 400 400"
      role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={100}
      aria-valuenow={value ?? shown.current} aria-disabled={disabled}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    >
      <circle r="199" fill="#8B9791" />
      <circle r="194" fill="#C5CCC6" />
      <circle r="181" fill="#6F7B75" />
      <g ref={disc}><Face lo={lo} hi={hi} marks={marks} /></g>
      <circle r="74" fill="#121513" />
      <text y="30" textAnchor="middle" fontSize="88" fontWeight="700" fontFamily="'Barlow Condensed', sans-serif"
        fill={disabled ? '#A9B5AF' : '#FFE9C2'}>{value ?? '–'}</text>
      <path d="M0 -160 -13 -198 H13 Z" fill={disabled ? '#A9B5AF' : '#D0A047'} stroke="#121513" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}
