import { redirect } from 'next/navigation';

// Old copy of the homepage; the Arayus homepage now lives at "/".
export default function OldHome() {
  redirect('/');
}
