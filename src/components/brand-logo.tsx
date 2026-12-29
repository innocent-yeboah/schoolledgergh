const LOGO_SRC = "/brand/logo-192.png";

export function BrandLogo({
  size = 36,
  className = "",
  alt = "",
}: {
  size?: number;
  className?: string;
  alt?: string;
}) {
  return (
    // Static public brand mark reused by the app, PWA shell, and tests.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={LOGO_SRC}
      alt={alt}
      width={size}
      height={size}
      data-brand-logo=""
      className={`shrink-0 ${className}`.trim()}
      style={{ width: size, height: size }}
      decoding="async"
    />
  );
}

export function BrandLockup({
  size = 36,
  name = "SchoolLedger GH",
  nameClassName = "font-display text-lg font-semibold",
  subtitle,
  subtitleClassName = "text-sm text-ink-400",
  className = "",
}: {
  size?: number;
  name?: string;
  nameClassName?: string;
  subtitle?: string;
  subtitleClassName?: string;
  className?: string;
}) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-2.5 ${className}`.trim()}>
      <BrandLogo size={size} />
      <span className="min-w-0">
        <span className={`block truncate ${nameClassName}`}>{name}</span>
        {subtitle ? <span className={`mt-0.5 block truncate ${subtitleClassName}`}>{subtitle}</span> : null}
      </span>
    </span>
  );
}
