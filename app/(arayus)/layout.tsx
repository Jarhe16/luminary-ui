import type { Metadata } from 'next';
import ScrollReveal from '@/components/ScrollReveal';

export const metadata: Metadata = {
  title: 'Arayus | AI compliance review for RIAs, banks & trust companies',
  description:
    'Bring risk to light. A clause-level first pass on ADV brochures, fund prospectuses and offering documents in under 60 seconds.',
};

export default function ArayusLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <ScrollReveal />
    </>
  );
}
