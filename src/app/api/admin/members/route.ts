import { NextResponse } from 'next/server';
import { supabaseAdmin, authenticateAdmin } from '@/lib/supabaseAdmin';

export async function GET(req: Request) {
  try {
    // 1. Authenticate Admin
    const auth = await authenticateAdmin(req);
    if ('errorResponse' in auth) {
      return auth.errorResponse;
    }

    // 2. Fetch applications from database
    const { data: members, error: dbError } = await supabaseAdmin
      .from('membership_applications')
      .select('*')
      .order('created_at', { ascending: false });

    if (dbError) {
      throw dbError;
    }

    // 3. Generate signed URLs for private documents
    const getSignedUrl = async (path?: string | null) => {
      if (!path) return '';
      const { data } = await supabaseAdmin.storage
        .from('brs-india')
        .createSignedUrl(path, 3600); // 1 hour validity
      return data?.signedUrl || '';
    };

    const processedMembers = await Promise.all(
      (members || []).map(async (member) => {
        const [
          photographSignedUrl,
          signatureSignedUrl,
          receiptSignedUrl,
          councilRef1SignedUrl,
          councilRef2SignedUrl,
        ] = await Promise.all([
          getSignedUrl(member.photograph_url),
          getSignedUrl(member.signature_url),
          getSignedUrl(member.receipt_url),
          getSignedUrl(member.council_reference1_url),
          getSignedUrl(member.council_reference2_url),
        ]);

        return {
          ...member,
          photograph_signed_url: photographSignedUrl,
          signature_signed_url: signatureSignedUrl,
          receipt_signed_url: receiptSignedUrl,
          council_reference1_signed_url: councilRef1SignedUrl,
          council_reference2_signed_url: councilRef2SignedUrl,
        };
      })
    );

    return NextResponse.json(processedMembers);
  } catch (error: any) {
    console.error("Fetch members admin API error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
