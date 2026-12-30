import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { recruiterCookie, verifiedRecruiter } from '@/lib/api';
import { demoVisitor } from '@/lib/demoSession';
import RecruiterLayout from './RecruiterLayout';

export default async function DashboardLayout({ children }) {
  if (await demoVisitor()) return <RecruiterLayout>{children}</RecruiterLayout>;

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return <p className='p-10'>Configure Supabase or use offline development mode.</p>;
  }

  try {
    await verifiedRecruiter((await cookies()).get(recruiterCookie)?.value);
  } catch {
    redirect('/auth');
  }

  return <RecruiterLayout>{children}</RecruiterLayout>;
}
