export function BrandLogo({
  logoUrl,
  shopName = "Mobile Touch",
  size = 40,
}: {
  logoUrl?: string | null;
  shopName?: string;
  size?: number;
}) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={`${shopName} logo`}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          objectFit: "contain",
          borderRadius: "10px",
          background: "#ffffff",
          padding: "3px",
          flexShrink: 0,
        }}
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label={`${shopName} logo`}
      style={{ flexShrink: 0 }}
    >
      <rect width="48" height="48" rx="12" fill="var(--brand-primary, #243e70)" />
      <rect x="14" y="9" width="20" height="30" rx="4" stroke="#ffffff" strokeWidth="2.5" />
      <circle cx="24" cy="34" r="1.75" fill="#ffffff" />
      <path d="M20 14H28" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
