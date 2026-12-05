/** Единый векторный набор иконок для HUD, главной и модалок (stroke 1.9, round). */
const svg = (body: string, cls = 'ico') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  battery: svg('<rect x="2.5" y="7" width="16.5" height="10" rx="2.4"/><path d="M21 10.2v3.6"/><path d="M11.6 9.2L9.4 12.2h3l-2.2 2.8" fill="none"/>'),
  wrench: svg('<path d="M14.7 6.3a4.5 4.5 0 0 0-5.6 5.6L4.3 16.7a1.8 1.8 0 0 0 2.6 2.6l4.8-4.8a4.5 4.5 0 0 0 5.6-5.6l-2.4 2.4-2.6-2.6 2.4-2.4Z"/>'),
  police: svg('<path d="M5 17h14"/><path d="M7 17v-3a5 5 0 0 1 10 0v3"/><path d="M12 4v2.2M5.5 6.8l1.6 1.6M18.5 6.8l-1.6 1.6"/>'),
  shield: svg('<path d="M12 3l7 3v5.5c0 4.4-3 7.8-7 9.5-4-1.7-7-5.1-7-9.5V6l7-3Z"/><path d="M9.3 12.2l1.9 1.9 3.8-4"/>'),
  soundOn: svg('<path d="M11 5L6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.8a8.8 8.8 0 0 1 0 12.4"/>'),
  soundOff: svg('<path d="M11 5L6 9H3v6h3l5 4V5Z"/><path d="M21 9.5l-5 5M16 9.5l5 5"/>'),
  spark: svg('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/>'),
  exit: svg('<path d="M5 19V9a4 4 0 0 1 4-4h9"/><path d="M14.5 1.8L18.5 5l-4 3.2"/>'),
  calendar: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'),
  alert: svg('<path d="M12 4L3.5 19h17L12 4Z"/><path d="M12 10v4.2M12 16.8h.01"/>'),
  traffic: svg('<rect x="4" y="9" width="16" height="7" rx="2"/><path d="M6.5 9l1.8-3.5h7.4L17.5 9M7.5 16v2M16.5 16v2M7.5 12.5h.01M16.5 12.5h.01"/>'),
  hazard: svg('<path d="M12 3.8L3 19.2h18L12 3.8Z"/><path d="M12 9.2L7.8 16.5h8.4L12 9.2Z"/>'),
  oncoming: svg('<path d="M8 19V5M8 5l-3.2 3.4M8 5l3.2 3.4"/><path d="M16 5v14M16 19l-3.2-3.4M16 19l3.2-3.4"/>'),
  roadNarrow: svg('<path d="M6 20L9.5 12V4"/><path d="M18 20L14.5 12V4"/><path d="M12 18v-3M12 11V8"/>'),
} as const;
