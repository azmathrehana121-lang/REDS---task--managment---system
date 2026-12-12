import type { ReactNode } from "react";

// Navigation artwork from the supplied REDS homepage.
const artwork: Record<string, ReactNode> = {
"Summary": <> <path d="M2.5 13h4l2.6-6.5 4.3 12 2.7-5.5h5.4"/> </>,
"People": <> <circle cx="8.5" cy="8" r="3.2"/><circle cx="17" cy="9" r="2.5"/><path d="M2.5 19.5c.8-3.4 3.1-5.3 6-5.3s5.2 1.9 6 5.3M14.6 14.7c.8-.4 1.6-.6 2.4-.6 2.3 0 4 1.5 4.6 4.2"/> </>,
"Backlog": <> <rect x="2.5" y="6" width="6" height="12" rx="1.8"/><rect x="10" y="6" width="6" height="12" rx="1.8"/><path d="M18 8.5l3.5 3.5-3.5 3.5"/> </>,
"Board": <> <rect x="3" y="4" width="5" height="13" rx="1.6"/><rect x="9.5" y="4" width="5" height="8.5" rx="1.6"/><rect x="16" y="4" width="5" height="16" rx="1.6"/> </>,
"Issues": <> <rect x="7.5" y="7.5" width="9" height="12.5" rx="4.5"/><path d="M9.6 7.8a2.4 2.4 0 0 1 4.8 0M12 11.5V20M3.5 10.5l4 1.6M20.5 10.5l-4 1.6M3.5 17.5l4-1.6M20.5 17.5l-4-1.6M3.5 14h4M16.5 14h4"/> </>,
"Reports": <> <rect x="3.5" y="5" width="17" height="15.5" rx="3.2"/><path d="M3.5 10h17M8 3v4M16 3v4M12 12.8v3.2l2.2 1.3"/> </>,
"Settings": <> <path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/><circle cx="12" cy="10.3" r="2.3"/><path d="M8.3 16.6c.8-1.6 2.1-2.4 3.7-2.4s2.9.8 3.7 2.4"/> </>,
Notifications: <><path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></>,
};
export function GlassIcon({view}:{view:string}) { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{artwork[view]}</svg>; }
