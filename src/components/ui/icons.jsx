const Icon = ({ size = 22, children, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>{children}</svg>
);
export const SoundOn = (p) => <Icon {...p}><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></Icon>;
export const SoundOff = (p) => <Icon {...p}><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5" /></Icon>;
export const Exit = (p) => <Icon {...p}><path d="M13 4H5v16h8M10 12h11M17.5 8.5 21 12l-3.5 3.5" /></Icon>;
export const Copy = (p) => <Icon {...p}><path d="M9 9h11v11H9zM5 15H4V4h11v1" /></Icon>;
export const Check = (p) => <Icon {...p}><path d="m5 12.5 5 5L19.5 7" /></Icon>;
export const Share = (p) => <Icon {...p}><path d="M12 15V3.5M7.5 7.5 12 3l4.5 4.5M5 12v8.5h14V12" /></Icon>;
export const Back = (p) => <Icon {...p}><path d="M20 12H4M10 6l-6 6 6 6" /></Icon>;
export const Up = (p) => <Icon {...p}><path d="M12 20V5M5.5 11.5 12 5l6.5 6.5" /></Icon>;
export const Down = (p) => <Icon {...p}><path d="M12 4v15M5.5 12.5 12 19l6.5-6.5" /></Icon>;
export const Erase = (p) => <Icon {...p}><path d="M9 5h12v14H9l-6-7zM12.5 9.5l5 5M17.5 9.5l-5 5" /></Icon>;
export const Pad = (p) => <Icon {...p}><path d="M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01" strokeWidth="4" /></Icon>;
export const DialIcon = (p) => <Icon {...p}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3" /><path d="M12 3v3M21 12h-3M12 21v-3M3 12h3" /></Icon>;
export const Smile = (p) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01" /></Icon>;
