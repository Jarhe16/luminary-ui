// "Bring risk to light." above the sign-in / register forms, echoing the homepage headline.
type Props = { size?: 'lg' | 'sm'; sub?: string };

export default function AuthTagline({ size = 'lg', sub }: Props) {
  return (
    <div className={`auth-tagline auth-tagline-${size}`}>
      <p className="auth-tagline-line">
        Bring risk <em>to light.</em>
      </p>
      {sub && <p className="auth-tagline-sub">{sub}</p>}
    </div>
  );
}
