// Decorative star and light ray for the sign-in / register pages, matching the Arayus homepage.
export default function AuthGlow() {
  return (
    <svg className="auth-glow" aria-hidden="true" viewBox="0 0 1280 720" preserveAspectRatio="xMaxYMin slice">
      <defs>
        <linearGradient id="authRay" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#E6C873" stopOpacity="0.32" />
          <stop offset="0.55" stopColor="#C9A84C" stopOpacity="0.08" />
          <stop offset="1" stopColor="#C9A84C" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points="1112,120 0,30 0,190" fill="url(#authRay)" />
      {[[930, 112, 1.8], [780, 98, 1.4], [610, 128, 1.6], [430, 92, 1.2], [260, 140, 1.5], [1030, 124, 1.3]].map(([x, y, r], i) => (
        <circle key={i} className="auth-twinkle" cx={x} cy={y} r={r} fill="#F3DD95" style={{ animationDelay: `${(i % 3) * 1.2}s` }} />
      ))}
      <path className="auth-star" d="M1112 78 L1121 112 L1155 120 L1121 128 L1112 162 L1103 128 L1069 120 L1103 112 Z" fill="#E6C873" />
    </svg>
  );
}
