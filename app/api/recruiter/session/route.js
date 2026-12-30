import { NextResponse } from 'next/server';
import { apiError, apiJSON, recruiterCookie, requireRecruiterSession } from '@/lib/api';

const cookieOptions = {
  httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/',
};

export async function POST(request) {
  try {
    const session = await requireRecruiterSession(request);
    if (!session) return apiJSON({ error: 'Offline mode uses its own local profile.' }, 403);
    const { db, user, token } = session;
    const metadata = user.user_metadata ?? {};
    const rawName = metadata.name ?? metadata.full_name;
    const rawPicture = metadata.picture ?? metadata.avatar_url;
    const profile = {
      user_id: user.id,
      name: typeof rawName === 'string' ? rawName.slice(0, 160) : null,
      picture: typeof rawPicture === 'string' ? rawPicture.slice(0, 2048) : null,
    };
    // Conflict handling must leave the immutable Auth UUID untouched.
    const { error } = await db.from('recruiter_profiles').upsert(profile, {
      onConflict: 'user_id', ignoreDuplicates: true,
    });
    const response = NextResponse.json({
      user: { id: user.id, email: user.email, name: profile.name, picture: profile.picture },
      profileSaved: !error,
    }, { headers: { 'Cache-Control': 'no-store' } });
    response.cookies.set(recruiterCookie, token, { ...cookieOptions, maxAge: 3600 });
    return response;
  } catch (error) {
    return apiError(error, 'Could not verify your sign-in.');
  }
}

export function DELETE() {
  const response = new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  response.cookies.set(recruiterCookie, '', { ...cookieOptions, maxAge: 0 });
  return response;
}
