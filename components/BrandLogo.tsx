// Arayus logo: gold "A" mark with a four-point star, plus the "Arayus" wordmark with "ray" in gold.
// `mark` shows only the A mark (for tight spaces).

type Props = { size?: 'sm' | 'md' | 'lg'; mark?: boolean };

export default function BrandLogo({ size = 'sm', mark = false }: Props) {
  // lg matches the homepage logo (40px mark, 36px wordmark)
  const s = size === 'lg' ? { icon: 40, word: 36 } : size === 'md' ? { icon: 44, word: 38 } : { icon: 36, word: 30 };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
      <svg width={s.icon} height={s.icon} viewBox="0 0 260 260" role="img" aria-label="Arayus">
        <path d="M48 222 L118 46 L188 222" fill="none" stroke="#c9a84c" strokeWidth="22" strokeLinecap="square" />
        <path d="M84 160 L152 160" fill="none" stroke="#c9a84c" strokeWidth="12" />
        <path d="M196 38 L204 70 L236 78 L204 86 L196 118 L188 86 L156 78 L188 70 Z" fill="#E6C873" />
      </svg>
      {!mark && (
        <span
          aria-hidden="true"
          style={{
            fontFamily: 'var(--font-cormorant), "Cormorant Garamond", Georgia, serif',
            fontWeight: 600,
            fontSize: `${s.word}px`,
            letterSpacing: '0.02em',
            color: 'var(--foreground)',
            lineHeight: 1,
          }}
        >
          A<span style={{ color: '#E6C873' }}>ray</span>us
        </span>
      )}
    </span>
  );
}
