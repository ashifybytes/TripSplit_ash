import { useState } from 'react';

export function WashiTapeStrip({
  tone = 'coral',
  className = '',
}: {
  tone?: 'coral' | 'sage' | 'ochre' | 'navy';
  className?: string;
}) {
  const palette: Record<typeof tone, string> = {
    coral: 'bg-[#E98A78]/75 border-[#D67260]/35',
    sage: 'bg-[#88B8AC]/75 border-[#63988B]/35',
    ochre: 'bg-[#EBC374]/78 border-[#CFA046]/35',
    navy: 'bg-[#6F86A6]/70 border-[#51688A]/35',
  };

  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none select-none inline-block h-4 w-16 rounded-[2px] border-y shadow-[0_1px_2px_rgba(45,32,20,0.16)] backdrop-blur-[1px] ${palette[tone]} ${className}`}
      style={{
        clipPath:
          'polygon(4% 0%, 96% 0%, 100% 25%, 97% 50%, 100% 75%, 96% 100%, 4% 100%, 0% 75%, 3% 50%, 0% 25%)',
      }}
    />
  );
}

export function PaperclipPin({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 36 72"
      className={`pointer-events-none select-none w-5 h-10 drop-shadow-[0_2px_2px_rgba(45,32,20,0.22)] ${className}`}
      fill="none"
    >
      <path
        d="M12 20V50C12 56.6274 17.3726 62 24 62C30.6274 62 34 56.6274 34 50V16C34 7.71573 27.2843 1 19 1C10.7157 1 4 7.71573 4 16V48C4 52.4183 7.58172 56 12 56C16.4183 56 20 52.4183 20 48V18"
        stroke="#6B7280"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M12 20V50C12 56.6274 17.3726 62 24 62C30.6274 62 34 56.6274 34 50V16C34 7.71573 27.2843 1 19 1C10.7157 1 4 7.71573 4 16V48C4 52.4183 7.58172 56 12 56C16.4183 56 20 52.4183 20 48V18"
        stroke="#E5E7EB"
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeDasharray="18 28"
      />
    </svg>
  );
}

export function CompassSticker({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 80 80"
      className={`pointer-events-none select-none drop-shadow-[0_3px_5px_rgba(52,36,20,0.24)] ${className}`}
    >
      <circle cx="40" cy="40" r="36" fill="#FFFDF8" />
      <circle cx="40" cy="40" r="30" fill="#F3E4C6" stroke="#A67C37" strokeWidth="2.5" />
      <circle cx="40" cy="40" r="24" fill="#FAF4E6" stroke="#C59D53" strokeWidth="1" strokeDasharray="3 3" />
      <polygon points="40,16 46,40 40,36 34,40" fill="#C84B31" />
      <polygon points="40,64 46,40 40,44 34,40" fill="#1F2A44" />
      <circle cx="40" cy="40" r="3.5" fill="#A67C37" />
      <text x="40" y="13" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#5C4426">
        N
      </text>
    </svg>
  );
}

export function PostageStampBadge({
  code,
  subtitle = 'AIR MAIL',
  tone = 'coral',
  className = '',
}: {
  code: string;
  subtitle?: string;
  tone?: 'coral' | 'teal' | 'navy';
  className?: string;
}) {
  const ink =
    tone === 'teal'
      ? 'text-[#0F766E] border-[#0F766E]/45'
      : tone === 'navy'
        ? 'text-[#1F2A44] border-[#1F2A44]/45'
        : 'text-[#B83B48] border-[#B83B48]/45';

  return (
    <div
      className={`inline-flex flex-col items-center justify-center px-3 py-1.5 bg-[#FFFDF7] border-2 border-dashed shadow-[0_2px_6px_rgba(45,32,20,0.12)] ${ink} ${className}`}
    >
      <span className="text-[9px] font-bold tracking-[0.18em] leading-none opacity-80">
        {subtitle}
      </span>
      <span className="font-mono-num text-xs font-bold tracking-wider mt-0.5 leading-none">
        {code}
      </span>
    </div>
  );
}

export function PassportCancellationMark({
  label = 'VERIFIED ROUTE',
  className = '',
}: {
  label?: string;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 120"
      className={`pointer-events-none select-none ${className}`}
    >
      <circle
        cx="60"
        cy="60"
        r="50"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeDasharray="6 3"
      />
      <circle cx="60" cy="60" r="38" fill="none" stroke="currentColor" strokeWidth="1.25" />
      <path d="M18 54 Q40 46 60 54 T102 54" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M18 66 Q40 58 60 66 T102 66" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <text
        x="60"
        y="43"
        textAnchor="middle"
        fontSize="8.5"
        fontWeight="700"
        letterSpacing="1.6"
        fill="currentColor"
      >
        TRIPSPLIT
      </text>
      <text
        x="60"
        y="83"
        textAnchor="middle"
        fontSize="7.2"
        fontWeight="700"
        letterSpacing="1.2"
        fill="currentColor"
      >
        {label}
      </text>
    </svg>
  );
}

export function PolaroidMemoryCard({
  src,
  alt,
  caption,
  tilt = '-rotate-2',
  tapeTone = 'coral',
  fallbackGradient = 'from-amber-100 via-rose-100 to-teal-100',
  sizeClass = 'w-20 h-24',
}: {
  src: string;
  alt: string;
  caption?: string;
  tilt?: string;
  tapeTone?: 'coral' | 'sage' | 'ochre' | 'navy';
  fallbackGradient?: string;
  sizeClass?: string;
}) {
  const [broken, setBroken] = useState(false);

  return (
    <div
      className={`relative bg-[#FFFDF8] p-1.5 ${caption ? 'pb-5' : 'pb-3'} border border-[#DFD2BE] shadow-[0_8px_18px_-8px_rgba(45,32,20,0.34)] transition-transform duration-200 hover:rotate-0 hover:-translate-y-0.5 shrink-0 ${tilt}`}
    >
      <WashiTapeStrip
        tone={tapeTone}
        className="w-10 h-3 -top-1.5 left-1/2 -translate-x-1/2 absolute rotate-1"
      />
      <div className={`${sizeClass} overflow-hidden bg-gradient-to-br ${fallbackGradient} border border-[#ECE2D0]`}>
        {!broken && (
          <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
            className="w-full h-full object-cover"
          />
        )}
      </div>
      {caption && (
        <div className="mt-1 text-center font-display italic text-[10px] text-[#4A3B30] truncate max-w-full px-0.5">
          {caption}
        </div>
      )}
    </div>
  );
}
