import type { ReactNode } from "react";
import { useResolvedTheme } from "../lib/themePrefs";
import { Icon } from "./Icon";
import s from "./EmptyState.module.css";

/**
 * What a view shows with nothing in it: Inbox's circular icon badge with a
 * heading and hint under it, or for an empty inbox its sunny (or moonlit)
 * "Inbox zero" sky.
 */
export const EmptyState = ({
  icon,
  color,
  title,
  hint,
  children,
}: {
  icon: string;
  color?: string;
  title: string;
  hint?: ReactNode;
  /** Shown under the text, e.g. an offer to bring in older mail. */
  children?: ReactNode;
}) => (
  <div className={s.root}>
    <div className={s.badge} aria-hidden="true">
      <Icon name={icon} className={s.icon} style={color ? { color } : undefined} />
    </div>
    <p className={s.title}>{title}</p>
    {hint && <p className={s.hint}>{hint}</p>}
    {children && <div className={s.extra}>{children}</div>}
  </div>
);

export const InboxZero = () => {
  const dark = useResolvedTheme() === "dark";
  return (
    <>
      <div className={s.sky} aria-hidden="true" />
      <div className={s.root} role="img" aria-label="You're all done">
        {dark ? <MoonArt className={s.sun} /> : <SunArt className={s.sun} />}
      </div>
    </>
  );
};

/** The sun-and-clouds illustration, drawn here rather than copied. */
const SunArt = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 220 170" aria-hidden="true">
    <defs>
      {/* The lower-right half of the sun's points sits in shadow. */}
      <clipPath id="inbox-zero-shade">
        <path d="M60 -60 V60 H-60 Z" />
      </clipPath>
    </defs>

    <g className={s.cloudFar}>
      <Cloud x={8} y={42} scale={0.62} opacity={0.75} />
    </g>
    <g className={s.cloudNear}>
      <Cloud x={150} y={8} scale={0.48} opacity={0.6} />
    </g>

    <g transform="translate(115 105)">
      <rect x="-37" y="-37" width="74" height="74" fill="#f6c343" />
      <rect x="-37" y="-37" width="74" height="74" fill="#e8a93a" transform="rotate(45)" />
      <g clipPath="url(#inbox-zero-shade)">
        <rect x="-37" y="-37" width="74" height="74" fill="#d9a032" />
        <rect x="-37" y="-37" width="74" height="74" fill="#c58f2b" transform="rotate(45)" />
      </g>
      <circle r="34" fill="#fdd94a" />
      <path d="M-34 0 A34 34 0 0 1 24 -24 L-24 24 A34 34 0 0 1 -34 0 Z" fill="#ffe27a" />
    </g>

    <Cloud x={118} y={102} scale={0.82} />
  </svg>
);

/** Dark-mode twin of SunArt: a geometric crescent moon, stars, and night clouds. */
const MoonArt = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 220 170" aria-hidden="true">
    <defs>
      <mask id="inbox-zero-crescent">
        <rect x="-50" y="-50" width="100" height="100" fill="#fff" />
        <circle cx="17" cy="-12" r="30" fill="#000" />
      </mask>
      <clipPath id="inbox-zero-moon-shade">
        <path d="M50 -50 V50 H-50 Z" />
      </clipPath>
    </defs>

    {/* Scattered stars & four-point sparkles */}
    <g fill="#fdf3c8">
      <path d="M46 18 L48 23 L53 25 L48 27 L46 32 L44 27 L39 25 L44 23 Z" opacity={0.9} />
      <path d="M174 44 L175.5 48 L179.5 49.5 L175.5 51 L174 55 L172.5 51 L168.5 49.5 L172.5 48 Z" opacity={0.85} />
      <circle cx="24" cy="24" r="1.8" opacity={0.65} />
      <circle cx="80" cy="16" r="2.2" opacity={0.8} />
      <circle cx="136" cy="24" r="1.6" opacity={0.7} />
      <circle cx="196" cy="26" r="2" opacity={0.55} />
      <circle cx="62" cy="56" r="1.5" opacity={0.5} />
      <circle cx="192" cy="82" r="1.6" opacity={0.6} />
      <circle cx="34" cy="96" r="1.5" opacity={0.45} />
    </g>

    <g className={s.cloudFar}>
      <Cloud x={8} y={42} scale={0.62} opacity={0.55} fill="#2b3d61" />
    </g>
    <g className={s.cloudNear}>
      <Cloud x={150} y={8} scale={0.48} opacity={0.45} fill="#2b3d61" />
    </g>

    <g transform="translate(115 98)" mask="url(#inbox-zero-crescent)">
      <circle r="36" fill="#f5e39d" />
      <g clipPath="url(#inbox-zero-moon-shade)">
        <circle r="36" fill="#e0ca7a" />
      </g>
      <circle cx="-18" cy="-8" r="5" fill="#e5d182" opacity={0.65} />
      <circle cx="-10" cy="14" r="3.5" fill="#d2ba68" opacity={0.6} />
      <circle cx="6" cy="22" r="4.5" fill="#d2ba68" opacity={0.55} />
    </g>

    <Cloud x={118} y={102} scale={0.82} opacity={0.9} fill="#344a73" />
  </svg>
);

const Cloud = ({
  x,
  y,
  scale,
  opacity = 1,
  fill = "#fff",
}: {
  x: number;
  y: number;
  scale: number;
  opacity?: number;
  fill?: string;
}) => (
  <g transform={`translate(${x} ${y}) scale(${scale})`} fill={fill} opacity={opacity}>
    <circle cx="26" cy="30" r="14" />
    <circle cx="46" cy="22" r="20" />
    <circle cx="66" cy="32" r="12" />
    <rect x="12" y="30" width="66" height="14" rx="7" />
  </g>
);
