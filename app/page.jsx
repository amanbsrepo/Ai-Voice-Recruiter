import { redirect } from 'next/navigation';

// The site link always opens the choice between the demo and Google sign-in.
export default function HomePage() {
  redirect('/auth');
}
