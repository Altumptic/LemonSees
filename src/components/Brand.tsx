import { useId } from "react";

// Знак Glinko (by Altumptic): глиняна піала, що читається і як око, яке дивиться вниз.
// Кольори й форми взято з brand/glinko.svg без змін; id градієнта унікальні, бо знак може бути на сторінці не один раз.
export function BrandMark({ className = "h-8 w-8" }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  const bg = `glinko-bg-${uid}`;
  const clip = `glinko-clip-${uid}`;
  return (
    <svg viewBox="0 0 512 512" className={className} role="img" aria-label="Glinko">
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3B2D25" />
          <stop offset="1" stopColor="#1A1310" />
        </linearGradient>
        <clipPath id={clip}>
          <rect width="512" height="512" rx="116" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="512" height="512" fill={`url(#${bg})`} />
        <rect x="181" y="134" width="150" height="20" rx="10" fill="#FBF3EA" />
        <rect x="202" y="162" width="108" height="20" rx="10" fill="#F6C6A4" />
        <rect x="195" y="190" width="122" height="20" rx="10" fill="#FBF3EA" />
        <rect x="163" y="218" width="186" height="20" rx="10" fill="#F6C6A4" />
        <rect x="138" y="246" width="236" height="20" rx="10" fill="#FBF3EA" />
        <rect x="125" y="274" width="262" height="20" rx="10" fill="#F6C6A4" />
        <rect x="130" y="302" width="252" height="20" rx="10" fill="#FBF3EA" />
        <rect x="149" y="330" width="214" height="20" rx="10" fill="#F6C6A4" />
        <rect x="181" y="358" width="150" height="20" rx="10" fill="#FBF3EA" />
      </g>
    </svg>
  );
}
