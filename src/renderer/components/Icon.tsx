import type { ReactNode } from 'react';

export type IconName =
  | 'grid'
  | 'gift'
  | 'checkCircle'
  | 'store'
  | 'sliders'
  | 'lock'
  | 'shield'
  | 'clock'
  | 'search'
  | 'download'
  | 'refresh'
  | 'external'
  | 'star'
  | 'x'
  | 'login'
  | 'logout'
  | 'folder'
  | 'trash'
  | 'alert'
  | 'info'
  | 'bell'
  | 'monitor'
  | 'tray'
  | 'sparkles'
  | 'chevronDown'
  | 'chevronRight'
  | 'arrowRight'
  | 'calendar'
  | 'bolt'
  | 'list'
  | 'check'
  | 'sun'
  | 'moon';

interface IconProps {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  filled?: boolean;
  className?: string;
}

function iconBody(name: IconName, filled: boolean): ReactNode {
  switch (name) {
    case 'grid':
      return (
        <>
          <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
          <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
          <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
          <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
        </>
      );
    case 'gift':
      return (
        <>
          <path d="M20 12v8.5a.5.5 0 0 1-.5.5h-15a.5.5 0 0 1-.5-.5V12" />
          <rect x="2.5" y="7.5" width="19" height="4.5" rx="1.4" />
          <path d="M12 7.5V21" />
          <path d="M12 7.5H7.6a2.3 2.3 0 0 1 0-4.6C10.5 2.9 12 7.5 12 7.5z" />
          <path d="M12 7.5h4.4a2.3 2.3 0 0 0 0-4.6C13.5 2.9 12 7.5 12 7.5z" />
        </>
      );
    case 'checkCircle':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8.3 12.4 2.7 2.7 4.9-5.4" />
        </>
      );
    case 'store':
      return (
        <>
          <path d="M4 10v9.5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10" />
          <path d="M3 10l2-6h14l2 6" />
          <path d="M3 10c0 1.4 1.1 2.5 2.5 2.5S8 11.4 8 10c0 1.4 1.3 2.5 3 2.5s3-1.1 3-2.5c0 1.4 1.1 2.5 2.5 2.5S19 11.4 19 10c0 1.4.7 2.5 2 2.5" />
          <path d="M9.5 20.5V15h5v5.5" />
        </>
      );
    case 'sliders':
      return (
        <>
          <path d="M4 6h3.2M11.2 6H20" />
          <circle cx="9.2" cy="6" r="2.1" />
          <path d="M4 12h8.2M16.2 12H20" />
          <circle cx="14.2" cy="12" r="2.1" />
          <path d="M4 18h2.2M10.2 18H20" />
          <circle cx="8.2" cy="18" r="2.1" />
        </>
      );
    case 'lock':
      return (
        <>
          <rect x="4.5" y="10.5" width="15" height="10.5" rx="2.6" />
          <path d="M8 10.5V7.4a4 4 0 0 1 8 0v3.1" />
          <circle cx="12" cy="15.6" r="1.2" fill="currentColor" stroke="none" />
        </>
      );
    case 'shield':
      return (
        <>
          <path d="M12 3l7.2 3v5.8c0 4.4-2.9 7.7-7.2 9.2-4.3-1.5-7.2-4.8-7.2-9.2V6L12 3z" />
          <path d="m8.8 12 2.2 2.2 4.2-4.5" />
        </>
      );
    case 'clock':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.2v5l3.2 1.9" />
        </>
      );
    case 'search':
      return (
        <>
          <circle cx="11" cy="11" r="6.8" />
          <path d="m16.2 16.2 4.3 4.3" />
        </>
      );
    case 'download':
      return (
        <>
          <path d="M12 3.5v11.8" />
          <path d="m7.2 10.7 4.8 4.8 4.8-4.8" />
          <path d="M4.5 20h15" />
        </>
      );
    case 'refresh':
      return (
        <>
          <path d="M20 11a8 8 0 0 0-14.4-4.6L4 8.2" />
          <path d="M4 4v4.2h4.2" />
          <path d="M4 13a8 8 0 0 0 14.4 4.6L20 15.8" />
          <path d="M20 20v-4.2h-4.2" />
        </>
      );
    case 'external':
      return (
        <>
          <path d="M14 4h6v6" />
          <path d="M20 4 10.5 13.5" />
          <path d="M18.5 14v4.5a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 18.5V7a1.5 1.5 0 0 1 1.5-1.5H10" />
        </>
      );
    case 'star':
      return (
        <path
          d="M12 3.5l2.6 5.3 5.9.85-4.25 4.15 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.65l5.9-.85L12 3.5z"
          fill={filled ? 'currentColor' : 'none'}
        />
      );
    case 'x':
      return (
        <>
          <path d="m6 6 12 12" />
          <path d="M18 6 6 18" />
        </>
      );
    case 'login':
      return (
        <>
          <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
          <path d="m10 16.5 4.5-4.5L10 7.5" />
          <path d="M14.5 12H4" />
        </>
      );
    case 'logout':
      return (
        <>
          <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
          <path d="m16 16.5 4.5-4.5L16 7.5" />
          <path d="M20.5 12H10" />
        </>
      );
    case 'folder':
      return (
        <>
          <path d="M3 7.2A2.2 2.2 0 0 1 5.2 5h3.6l2.2 2.5h7.8A2.2 2.2 0 0 1 21 9.7v7.6a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 17.3V7.2z" />
        </>
      );
    case 'trash':
      return (
        <>
          <path d="M4 7h16" />
          <path d="M9.2 7V4.2h5.6V7" />
          <path d="m6.5 7 .9 12.4a1.4 1.4 0 0 0 1.4 1.3h6.4a1.4 1.4 0 0 0 1.4-1.3L17.5 7" />
          <path d="M10 11v5.5" />
          <path d="M14 11v5.5" />
        </>
      );
    case 'alert':
      return (
        <>
          <path d="M12 3.8 2.9 19.6h18.2L12 3.8z" />
          <path d="M12 9.6v4.2" />
          <circle cx="12" cy="16.7" r="0.9" fill="currentColor" stroke="none" />
        </>
      );
    case 'info':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5.2" />
          <circle cx="12" cy="7.8" r="0.95" fill="currentColor" stroke="none" />
        </>
      );
    case 'bell':
      return (
        <>
          <path d="M18 9.3a6 6 0 0 0-12 0c0 5.8-2.4 6.7-2.4 6.7h16.8S18 15.1 18 9.3z" />
          <path d="M10 19.5a2.2 2.2 0 0 0 4 0" />
        </>
      );
    case 'monitor':
      return (
        <>
          <rect x="3" y="4" width="18" height="12.5" rx="2.2" />
          <path d="M8.5 20.5h7" />
          <path d="M12 16.5v4" />
        </>
      );
    case 'tray':
      return (
        <>
          <path d="M4 13.5h4l1.5 2.8h5L16 13.5h4" />
          <path d="M5.8 5.5h12.4L21 13.5v5.4a1.1 1.1 0 0 1-1.1 1.1H4.1A1.1 1.1 0 0 1 3 18.9v-5.4l2.8-8z" />
        </>
      );
    case 'sparkles':
      return (
        <>
          <path d="M11 3.5l1.9 4.9 4.9 1.9-4.9 1.9L11 17.1l-1.9-4.9-4.9-1.9 4.9-1.9L11 3.5z" />
          <path d="M18.6 14.5l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8.8-2.1z" />
        </>
      );
    case 'chevronDown':
      return <path d="m6.5 9.2 5.5 5.5 5.5-5.5" />;
    case 'chevronRight':
      return <path d="m9.2 6.5 5.5 5.5-5.5 5.5" />;
    case 'arrowRight':
      return (
        <>
          <path d="M4 12h15.5" />
          <path d="m14 6.5 5.5 5.5-5.5 5.5" />
        </>
      );
    case 'calendar':
      return (
        <>
          <rect x="3.5" y="5" width="17" height="16" rx="2.4" />
          <path d="M8 3v4" />
          <path d="M16 3v4" />
          <path d="M3.5 10h17" />
        </>
      );
    case 'bolt':
      return (
        <path
          d="M13.2 2.5 5 13.4h5.8L10 21.5l8.2-10.9h-5.8l.8-8.1z"
          fill={filled ? 'currentColor' : 'none'}
        />
      );
    case 'list':
      return (
        <>
          <path d="M8.5 6h11.5" />
          <path d="M8.5 12h11.5" />
          <path d="M8.5 18h11.5" />
          <circle cx="4.2" cy="6" r="1.1" fill="currentColor" stroke="none" />
          <circle cx="4.2" cy="12" r="1.1" fill="currentColor" stroke="none" />
          <circle cx="4.2" cy="18" r="1.1" fill="currentColor" stroke="none" />
        </>
      );
    case 'check':
      return <path d="m5 12.6 4.4 4.4L19 7" />;
    case 'sun':
      return (
        <>
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
        </>
      );
    case 'moon':
      return (
        <path d="M20.2 14.5A8.5 8.5 0 0 1 9.5 3.8a7.4 7.4 0 1 0 10.7 10.7z" />
      );
  }
}

export function Icon({ name, size = 18, strokeWidth = 1.8, filled = false, className }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {iconBody(name, filled)}
    </svg>
  );
}
