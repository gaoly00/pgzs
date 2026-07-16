import { NextRequest, NextResponse } from 'next/server';
import { writeOnlyOfficeReport } from '@/lib/onlyoffice-document-store';
import { verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';

interface OnlyOfficeCallbackBody {
  status?: number;
  url?: string;
  error?: number;
}

async function downloadDocument(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`ONLYOFFICE document download failed: ${res.status}`);
  }
  const bytes = await res.arrayBuffer();
  return Buffer.from(bytes);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: projectId } = await params;
  const access = request.nextUrl.searchParams.get('access');

  if (!verifyOnlyOfficeToken(projectId, access)) {
    return NextResponse.json({ error: 1 }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as OnlyOfficeCallbackBody;

  if (body.error) {
    console.error('[ONLYOFFICE] callback error', body.error);
    return NextResponse.json({ error: 0 });
  }

  if ((body.status === 2 || body.status === 6) && body.url) {
    try {
      const file = await downloadDocument(body.url);
      writeOnlyOfficeReport(projectId, file);
    } catch (err) {
      console.error('[ONLYOFFICE] save failed', err);
      return NextResponse.json({ error: 1 });
    }
  }

  return NextResponse.json({ error: 0 });
}
