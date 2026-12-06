import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getSupabaseServerClient } from '@/lib/supabase';

/**
 * Server-to-server lookup used by Engineering Companion to claim a result
 * after the user signs up. Not a public endpoint: it requires the shared
 * HANDOFF_SECRET as a bearer token. It only ever reads `assessment_results`
 * (anonymised) — never `leads`, so no email address can leave this app
 * through here.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isAuthorised(request: Request): boolean {
  const secret = process.env.HANDOFF_SECRET;
  if (!secret) return false;

  const header = request.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';

  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  if (!isAuthorised(request)) {
    return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  }

  const { sessionId } = await params;
  if (!UUID_PATTERN.test(sessionId)) {
    return NextResponse.json({ error: 'Invalid session id' }, { status: 400 });
  }

  try {
    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase
      .from('assessment_results')
      .select('session_id, rule_version, answers, result, computed_at')
      .eq('session_id', sessionId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    return NextResponse.json({
      sessionId: data.session_id,
      ruleVersion: data.rule_version,
      answers: data.answers,
      result: data.result,
      computedAt: data.computed_at,
    });
  } catch (error) {
    console.error('Failed to read assessment result', error);
    return NextResponse.json({ error: 'Failed to read result' }, { status: 500 });
  }
}
