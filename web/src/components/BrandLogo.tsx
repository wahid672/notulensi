export function BrandLogo({
  size = 34,
  showText = true,
  subtitle,
}: {
  size?: number;
  showText?: boolean;
  subtitle?: string;
}) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 shadow-xs rounded-[25%]"
        aria-hidden="true"
      >
        <rect width="64" height="64" rx="16" fill="#0F766E" />
        <rect
          x="6"
          y="6"
          width="52"
          height="52"
          rx="12"
          stroke="#14B8A6"
          strokeOpacity="0.35"
          strokeWidth="1.5"
        />
        <rect x="16" y="26" width="4.5" height="12" rx="2.25" fill="#FAF9F6" />
        <rect x="24" y="18" width="4.5" height="28" rx="2.25" fill="#FAF9F6" />
        <rect x="32" y="22" width="4.5" height="20" rx="2.25" fill="#FBBF24" />
        <rect x="40" y="15" width="4.5" height="34" rx="2.25" fill="#FAF9F6" />
        <circle cx="48" cy="46" r="3.5" fill="#FBBF24" />
      </svg>
      {showText && (
        <div className="min-w-0">
          <div className="font-bold text-[15px] tracking-tight text-zinc-900 leading-none">
            Notulensi
          </div>
          {subtitle && (
            <div className="text-[11px] text-zinc-500 mt-1 leading-none truncate">
              {subtitle}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
