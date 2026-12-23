interface LogoMarkProps {
  size?: number;
  className?: string;
}

/** The stacked-shelf mark from the app icon, as inline SVG. */
export function LogoMark({ size = 40, className }: LogoMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="cs-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f2636" />
          <stop offset="0.6" stopColor="#121724" />
          <stop offset="1" stopColor="#0a0d14" />
        </linearGradient>
        <linearGradient id="cs-amber" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd277" />
          <stop offset="1" stopColor="#f3a53a" />
        </linearGradient>
        <linearGradient id="cs-coral" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff9a83" />
          <stop offset="1" stopColor="#f06a5b" />
        </linearGradient>
        <linearGradient id="cs-teal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#64d9c3" />
          <stop offset="1" stopColor="#2ba596" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="11" fill="url(#cs-bg)" />
      <rect x="0.4" y="0.4" width="47.2" height="47.2" rx="10.6" fill="none" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="0.8" />
      <g transform="rotate(-5 24 24)">
        <rect x="11" y="27.5" width="26" height="6.6" rx="2.3" fill="url(#cs-teal)" />
        <rect x="12.5" y="20.6" width="24" height="7.2" rx="2.3" fill="url(#cs-coral)" />
        <rect x="9.8" y="12.6" width="28.4" height="8.4" rx="2.7" fill="url(#cs-amber)" />
        <circle cx="14.4" cy="16.8" r="1.05" fill="#2a1c08" fillOpacity="0.72" />
        <rect x="17.2" y="15.3" width="13.8" height="1.5" rx="0.75" fill="#2a1c08" fillOpacity="0.78" />
        <rect x="17.2" y="18" width="8.6" height="1.05" rx="0.52" fill="#2a1c08" fillOpacity="0.45" />
      </g>
      <rect x="8.2" y="37.6" width="31.6" height="2.3" rx="1.15" fill="#f8f3e9" />
    </svg>
  );
}
