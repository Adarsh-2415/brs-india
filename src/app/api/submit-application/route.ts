import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { randomUUID } from 'crypto';
import { generateMembershipPDF, slugifyName, formatTimestampForPDF } from '@/lib/pdfGenerator';
import { escapeHtml } from '@/lib/utils';
import { transporter, ADMIN_EMAILS } from '@/lib/nodemailer';

function logDebug(message: string, error?: any) {
  console.log(`[PDF-DEBUG] ${message}`, error || '');
}

async function uploadToStorage(file: File, folder: string): Promise<string> {
  const fileExt = file.name.split('.').pop();
  const fileName = `${randomUUID()}.${fileExt}`;
  const filePath = `${folder}/${fileName}`;

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const { error } = await supabaseAdmin.storage
    .from('brs-india')
    .upload(filePath, buffer, {
      contentType: file.type,
      duplex: 'half'
    });

  if (error) {
    throw new Error(`Upload failed for ${file.name}: ${error.message}`);
  }

  return filePath;
}

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    
    // Extract fields
    const prefix = formData.get('prefix') as string || '';
    const firstName = formData.get('firstName') as string || '';
    const lastName = formData.get('lastName') as string || '';
    const email = formData.get('email') as string || '';
    const contactNumber = formData.get('contactNumber') as string || '';
    const streetAddress = formData.get('streetAddress') as string || '';
    const addressLine2 = formData.get('addressLine2') as string || '';
    const city = formData.get('city') as string || '';
    const stateRegion = formData.get('stateRegion') as string || '';
    const zipCode = formData.get('zipCode') as string || '';
    const country = formData.get('country') as string || '';
    const membershipTypeDropdown = formData.get('membershipTypeDropdown') as string || '';
    const amount = formData.get('amount') as string || '0';
    
    const academicDegree = formData.get('academicDegree') as string || '';
    const presentAffiliation = formData.get('presentAffiliation') as string || '';
    const pastAffiliations = formData.get('pastAffiliations') as string || '';
    const publications = formData.get('publications') as string || '';
    const statement = formData.get('statement') as string || '';
    const phdYear = (formData.get('phdYear') as string || '').trim();
    const industrialExperience = (formData.get('industrialExperience') as string || '').trim();

    // Extract files
    const photographFile = formData.get('photograph') as File | null;
    const signatureFile = formData.get('signature') as File | null;
    const receiptFile = formData.get('receipt') as File | null;
    const councilRef1File = formData.get('councilRef1') as File | null;
    const councilRef2File = formData.get('councilRef2') as File | null;

    // Validate text inputs
    if (!firstName || firstName.trim() === '') {
      return NextResponse.json({ error: "First name is required." }, { status: 400 });
    }
    if (!/^[a-zA-Z\s'.\-\u00C0-\u017F]+$/.test(firstName)) {
      return NextResponse.json({ error: "First name should contain only letters, spaces, hyphens, apostrophes, or periods." }, { status: 400 });
    }

    if (!lastName || lastName.trim() === '') {
      return NextResponse.json({ error: "Last name is required." }, { status: 400 });
    }
    if (!/^[a-zA-Z\s'.\-\u00C0-\u017F]+$/.test(lastName)) {
      return NextResponse.json({ error: "Last name should contain only letters, spaces, hyphens, apostrophes, or periods." }, { status: 400 });
    }

    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!email || email.trim() === '') {
      return NextResponse.json({ error: "Email address is required." }, { status: 400 });
    }
    if (!emailRegex.test(email)) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }

    const contactClean = (contactNumber || "").replace(/\s/g, "").replace(/\-/g, "").replace(/\+/g, "");
    if (!contactNumber || contactNumber.trim() === '') {
      return NextResponse.json({ error: "Contact number is required." }, { status: 400 });
    }
    if (!/^\+?[0-9\s\-()]{7,20}$/.test(contactNumber) || contactClean.length < 7 || contactClean.length > 15) {
      return NextResponse.json({ error: "Please enter a valid contact number (7 to 15 digits)." }, { status: 400 });
    }

    if (!streetAddress || streetAddress.trim() === '') {
      return NextResponse.json({ error: "Street address is required." }, { status: 400 });
    }

    if (!city || city.trim() === '') {
      return NextResponse.json({ error: "City is required." }, { status: 400 });
    }
    if (!/^[a-zA-Z\s.\-]+$/.test(city)) {
      return NextResponse.json({ error: "City should contain only letters, spaces, hyphens, or periods." }, { status: 400 });
    }

    if (!stateRegion || stateRegion.trim() === '') {
      return NextResponse.json({ error: "State / Region is required." }, { status: 400 });
    }
    if (!/^[a-zA-Z\s.\-]+$/.test(stateRegion)) {
      return NextResponse.json({ error: "State / Region should contain only letters, spaces, hyphens, or periods." }, { status: 400 });
    }

    if (!zipCode || zipCode.trim() === '') {
      return NextResponse.json({ error: "ZIP / Postal Code is required." }, { status: 400 });
    }
    if (!/^[a-zA-Z0-9\s\-]{3,10}$/.test(zipCode)) {
      return NextResponse.json({ error: "Please enter a valid ZIP / Postal Code (3 to 10 alphanumeric characters)." }, { status: 400 });
    }

    if (!membershipTypeDropdown || membershipTypeDropdown.trim() === '') {
      return NextResponse.json({ error: "Membership type is required." }, { status: 400 });
    }

    if (!academicDegree || academicDegree.trim() === '') {
      return NextResponse.json({ error: "Academic degree is required." }, { status: 400 });
    }

    if (!presentAffiliation || presentAffiliation.trim() === '') {
      return NextResponse.json({ error: "Present affiliation is required." }, { status: 400 });
    }

    const getWordCount = (str: string): number => {
      return str ? str.trim().split(/\s+/).filter(Boolean).length : 0;
    };

    if (!pastAffiliations || pastAffiliations.trim() === '') {
      return NextResponse.json({ error: "Past affiliation details are required." }, { status: 400 });
    }
    if (getWordCount(pastAffiliations) > 200) {
      return NextResponse.json({ error: "Past affiliations: Maximum 200 words allowed." }, { status: 400 });
    }

    if (!publications || publications.trim() === '') {
      return NextResponse.json({ error: "Selected publications are required." }, { status: 400 });
    }

    if (!statement || statement.trim() === '') {
      return NextResponse.json({ error: "Statement is required." }, { status: 400 });
    }
    if (getWordCount(statement) > 200) {
      return NextResponse.json({ error: "Statement: Maximum 200 words allowed." }, { status: 400 });
    }

    // Helper to validate file size, MIME type, extension, and security restrictions
    const validateFile = (
      file: File | null, 
      allowedExts: string[], 
      allowedMimes: string[], 
      maxBytes: number, 
      fieldName: string
    ) => {
      if (!file || file.size === 0) {
        return `Please upload a supported document for ${fieldName}.`;
      }
      
      if (file.size > maxBytes) {
        return `File size exceeds the maximum limit of ${maxBytes / (1024 * 1024)} MB.`;
      }
      
      const fileExt = file.name.split('.').pop()?.toLowerCase();
      if (!fileExt) {
        return "Invalid file format.";
      }
      
      const dangerousExts = ['exe', 'bat', 'js', 'php', 'zip', 'rar'];
      if (dangerousExts.includes(fileExt)) {
        return "Security block: Invalid file format.";
      }
      
      if (!allowedExts.includes(fileExt)) {
        const allowedText = fieldName === 'Payment Receipt'
          ? 'JPG, JPEG, PNG, WEBP, and PDF'
          : fieldName.includes('Council Reference')
            ? 'PDF'
            : 'JPG, JPEG, PNG, and WEBP';
        return `Only ${allowedText} files are allowed.`;
      }
      
      const fileMime = file.type.toLowerCase();
      if (!allowedMimes.includes(fileMime)) {
        return "Invalid file format.";
      }
      
      return null;
    };

    // Photograph file validation
    const photoErr = validateFile(
      photographFile, 
      ['jpg', 'jpeg', 'png', 'webp'], 
      ['image/jpeg', 'image/png', 'image/webp'], 
      2 * 1024 * 1024, 
      'Photograph'
    );
    if (photoErr) return NextResponse.json({ error: photoErr }, { status: 400 });

    // Signature file validation
    const sigErr = validateFile(
      signatureFile, 
      ['jpg', 'jpeg', 'png', 'webp'], 
      ['image/jpeg', 'image/png', 'image/webp'], 
      1 * 1024 * 1024, 
      'Signature'
    );
    if (sigErr) return NextResponse.json({ error: sigErr }, { status: 400 });

    // Receipt file validation
    const receiptErr = validateFile(
      receiptFile, 
      ['jpg', 'jpeg', 'png', 'webp', 'pdf'], 
      ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], 
      3 * 1024 * 1024, 
      'Payment Receipt'
    );
    if (receiptErr) return NextResponse.json({ error: receiptErr }, { status: 400 });

    const isLifeIndividual = membershipTypeDropdown.includes('Life Member (Individual)');
    const isLifeOrg = membershipTypeDropdown.includes('Life Member (Organization)');

    // Council Reference 1 validation (Optional, Max 2MB, PDF only if uploaded)
    if (councilRef1File && councilRef1File.size > 0) {
      const ref1Err = validateFile(councilRef1File, ['pdf'], ['application/pdf'], 2 * 1024 * 1024, 'Council Reference Document 1');
      if (ref1Err) return NextResponse.json({ error: ref1Err }, { status: 400 });
    }

    // Council Reference 2 validation (Optional, Max 2MB, PDF only if uploaded)
    if (councilRef2File && councilRef2File.size > 0) {
      const ref2Err = validateFile(councilRef2File, ['pdf'], ['application/pdf'], 2 * 1024 * 1024, 'Council Reference Document 2');
      if (ref2Err) return NextResponse.json({ error: ref2Err }, { status: 400 });
    }

    // Academic Degree & PhD Year validation (Life Member Individual ONLY)
    const isPhdDegree = academicDegree.toLowerCase().includes('ph');
    if (isLifeIndividual && !isPhdDegree) {
      return NextResponse.json({ error: "Only Ph.D holders are eligible for Life Member (Individual)." }, { status: 400 });
    }
    if (isPhdDegree && isLifeIndividual) {
      if (!phdYear) {
        return NextResponse.json({ error: "Year PhD Awarded is required for Life Member (Individual) PhD holders." }, { status: 400 });
      }
      const phdYearNum = parseInt(phdYear, 10);
      const currentYear = new Date().getFullYear();
      if (isNaN(phdYearNum) || phdYearNum < 1950 || phdYearNum > currentYear) {
        return NextResponse.json({ error: `Please enter a valid PhD Awarded Year (1950 to ${currentYear}).` }, { status: 400 });
      }
      if ((currentYear - phdYearNum) < 5) {
        return NextResponse.json({ error: `Minimum 5+ years of post-PhD experience (PhD awarded on or before ${currentYear - 5}) is required for Life Member (Individual).` }, { status: 400 });
      }
    }

    // Industrial Experience validation (Optional for Life Member Organization)
    if (isLifeOrg && industrialExperience !== '') {
      const expNum = Number(industrialExperience);
      if (isNaN(expNum) || expNum < 0 || expNum > 80) {
        return NextResponse.json({ error: "Please enter valid years of industrial experience (0 to 80)." }, { status: 400 });
      }
    }

    let photographUrl = '';
    let signatureUrl = '';
    let receiptUrl = '';
    let councilReference1Url = '';
    let councilReference2Url = '';

    // Upload files in parallel
    const uploadPromises: Promise<void>[] = [];
    if (photographFile && photographFile.size > 0) {
      uploadPromises.push(
        uploadToStorage(photographFile, 'photographs').then((url) => {
          photographUrl = url;
        })
      );
    }
    if (signatureFile && signatureFile.size > 0) {
      uploadPromises.push(
        uploadToStorage(signatureFile, 'signatures').then((url) => {
          signatureUrl = url;
        })
      );
    }
    if (receiptFile && receiptFile.size > 0) {
      uploadPromises.push(
        uploadToStorage(receiptFile, 'receipts').then((url) => {
          receiptUrl = url;
        })
      );
    }
    if (councilRef1File && councilRef1File.size > 0) {
      uploadPromises.push(
        uploadToStorage(councilRef1File, 'council-references').then((url) => {
          councilReference1Url = url;
        })
      );
    }
    if (councilRef2File && councilRef2File.size > 0) {
      uploadPromises.push(
        uploadToStorage(councilRef2File, 'council-references').then((url) => {
          councilReference2Url = url;
        })
      );
    }

    if (uploadPromises.length > 0) {
      await Promise.all(uploadPromises);
    }

    const fullName = `${prefix} ${firstName} ${lastName}`;

    console.log("Processing Application for:", fullName, email);

    // Save to Database
    const { data: dbData, error: dbError } = await supabaseAdmin
      .from('membership_applications')
      .insert([
        {
          prefix,
          first_name: firstName,
          last_name: lastName,
          email,
          contact_number: contactNumber,
          street_address: streetAddress,
          address_line2: addressLine2,
          city,
          state_region: stateRegion,
          zip_code: zipCode,
          country,
          membership_type: membershipTypeDropdown,
          amount,
          academic_degree: academicDegree,
          present_affiliation: presentAffiliation,
          past_affiliations: pastAffiliations,
          publications,
          statement: statement,
          photograph_url: photographUrl,
          signature_url: signatureUrl,
          receipt_url: receiptUrl,
          council_reference1_url: councilReference1Url,
          council_reference2_url: councilReference2Url,
          phd_year: isLifeIndividual ? phdYear : '',
          industrial_experience: isLifeOrg ? industrialExperience : ''
        }
      ])
      .select('*')
      .single();

    if (dbError || !dbData) {
      console.error("Database Save Error:", dbError);
      return NextResponse.json(
        { error: `Database Save Failed: ${dbError ? dbError.message : 'No data returned'}` },
        { status: 500 }
      );
    }

    logDebug(`POST handler entered. Photograph: ${photographFile?.name} (Size: ${photographFile?.size}), Signature: ${signatureFile?.name} (Size: ${signatureFile?.size}), Receipt: ${receiptFile?.name} (Size: ${receiptFile?.size})`);

    let pdfBuffer: Buffer | null = null;
    let applicantSlug = '';
    let timestampStr = '';
    let pdfPath = '';

    // ==========================================
    // PDF GENERATION
    // ==========================================
    try {
      const getBuffer = async (file: any) => {
        if (!file || typeof file.arrayBuffer !== 'function' || file.size === 0) {
          return undefined;
        }
        return Buffer.from(await file.arrayBuffer());
      };
      
      logDebug("Reading buffers...");
      const photographBuffer = await getBuffer(photographFile);
      const signatureBuffer = await getBuffer(signatureFile);
      const receiptBuffer = await getBuffer(receiptFile);
      logDebug(`Buffers loaded. Photograph buffer: ${photographBuffer?.length} bytes, Signature buffer: ${signatureBuffer?.length} bytes, Receipt buffer: ${receiptBuffer?.length} bytes`);

      // Generate the PDF using helper
      logDebug("Starting generateMembershipPDF...");
      pdfBuffer = await generateMembershipPDF({
        application: dbData,
        photographBuffer,
        signatureBuffer,
        receiptBuffer
      });
      logDebug(`generateMembershipPDF finished successfully. PDF buffer size: ${pdfBuffer?.length} bytes`);

      // Construct path based on database-returned created_at
      applicantSlug = slugifyName(prefix, firstName, lastName);
      timestampStr = formatTimestampForPDF(dbData.created_at);
      pdfPath = `applications/${applicantSlug}/${timestampStr}.pdf`;
      logDebug(`Storage destination path: ${pdfPath}`);
    } catch (pdfErr: any) {
      logDebug("PDF generation failed", pdfErr);
      console.error("Graceful error handling: PDF generation failed:", pdfErr);
    }

    // ==========================================
    // PREPARE EMAIL PAYLOADS
    // ==========================================
    const safeFullName = escapeHtml(fullName);
    const safeEmail = escapeHtml(email);
    const safeContact = escapeHtml(contactNumber);
    const safeAffiliation = escapeHtml(presentAffiliation);
    const safeDegree = escapeHtml(academicDegree);
    const safeType = escapeHtml(membershipTypeDropdown);
    const safeAmount = escapeHtml(amount);
    const safeStatement = escapeHtml(statement);

    const safePhdYear = escapeHtml(isLifeIndividual ? phdYear : '');
    const safeIndustrialExp = escapeHtml(isLifeOrg ? industrialExperience : '');

    const adminEmailPayload: any = {
      from: 'BRS Admissions <forms.futuresoft@gmail.com>',
      to: ADMIN_EMAILS,
      subject: `New Membership Application: ${fullName}`,
      replyTo: email, // If admin replies to notification, it goes to the applicant
      html: `
        <h2>New Membership Application Received</h2>
        <p><strong>Name:</strong> ${safeFullName}</p>
        <p><strong>Email:</strong> ${safeEmail}</p>
        <p><strong>Contact Number:</strong> ${safeContact}</p>
        <p><strong>Present Affiliation:</strong> ${safeAffiliation}</p>
        <p><strong>Academic Degree:</strong> ${safeDegree}${safePhdYear ? ` (PhD Awarded Year: ${safePhdYear})` : ''}</p>
        ${safeIndustrialExp ? `<p><strong>Industrial Experience:</strong> ${safeIndustrialExp} Years</p>` : ''}
        <p><strong>Selected Tier:</strong> ${safeType}</p>
        <p><strong>Amount Paid:</strong> ₹${safeAmount} (Includes 18% GST)</p>
        <hr />
        <h3>Statement of Intent:</h3>
        <p>${safeStatement}</p>
        ${(councilRef1File || councilRef2File) ? '<p><em>📌 Council Reference Document(s) attached to this email.</em></p>' : ''}
      `,
      attachments: []
    };

    // 1. Attachment 1: Application Form PDF Certificate
    if (pdfBuffer && applicantSlug && timestampStr) {
      logDebug("Attaching Application PDF to Admin email payload...");
      adminEmailPayload.attachments.push({
        filename: `BRS_Membership_Application_${applicantSlug}_${timestampStr}.pdf`,
        content: pdfBuffer,
      });
    }

    // 2. Attachment 2: Payment Receipt File (User's uploaded receipt)
    if (receiptFile && receiptFile.size > 0) {
      try {
        const receiptExt = receiptFile.name.split('.').pop() || 'png';
        const receiptBuf = Buffer.from(await receiptFile.arrayBuffer());
        adminEmailPayload.attachments.push({
          filename: `Payment_Receipt_${applicantSlug}.${receiptExt}`,
          content: receiptBuf,
        });
        logDebug("Attaching Payment Receipt File to Admin email payload...");
      } catch (rErr) {
        console.error("Failed to attach receipt file to admin email:", rErr);
      }
    }

    // 3. Attachment 3: Council Reference Document 1 PDF
    if (councilRef1File && councilRef1File.size > 0) {
      try {
        const ref1Buf = Buffer.from(await councilRef1File.arrayBuffer());
        adminEmailPayload.attachments.push({
          filename: `Council_Reference_1_${applicantSlug}.pdf`,
          content: ref1Buf,
        });
        logDebug("Attaching Council Reference 1 PDF to Admin email payload...");
      } catch (c1Err) {
        console.error("Failed to attach council ref 1 PDF to admin email:", c1Err);
      }
    }

    // 4. Attachment 4: Council Reference Document 2 PDF
    if (councilRef2File && councilRef2File.size > 0) {
      try {
        const ref2Buf = Buffer.from(await councilRef2File.arrayBuffer());
        adminEmailPayload.attachments.push({
          filename: `Council_Reference_2_${applicantSlug}.pdf`,
          content: ref2Buf,
        });
        logDebug("Attaching Council Reference 2 PDF to Admin email payload...");
      } catch (c2Err) {
        console.error("Failed to attach council ref 2 PDF to admin email:", c2Err);
      }
    }

    let userSubject = 'Application Received - Battery Research Society of India';
    let userHtmlBody = `
      <h2>Thank you for applying, ${safeFullName}!</h2>
      <p>We have received your application for the <strong>${safeType}</strong> tier and your payment of <strong>₹${safeAmount}</strong> was successful.</p>
      <p>Our executive council is currently reviewing your application. You will receive an official confirmation and your Membership ID shortly.</p>
      <br />
      <p>For any queries, please feel free to reach out to us directly at <a href="mailto:brsoffice.india@gmail.com">brsoffice.india@gmail.com</a>.</p>
      <br />
      <p>Best Regards,</p>
      <p><strong>Battery Research Society of India</strong></p>
    `;

    try {
      const { data: customTemplate, error: templateError } = await supabaseAdmin
        .from('email_templates')
        .select('subject, body')
        .eq('id', 'membership_confirmation')
        .maybeSingle();

      if (!templateError && customTemplate) {
        const replacePlaceholders = (templateStr: string) => {
          return templateStr
            .replace(/\{\{fullName\}\}/g, safeFullName)
            .replace(/\{\{membershipType\}\}/g, safeType)
            .replace(/\{\{amount\}\}/g, safeAmount);
        };
        userSubject = replacePlaceholders(customTemplate.subject);
        userHtmlBody = replacePlaceholders(customTemplate.body);
      } else if (templateError) {
        console.warn("Could not load custom email template (likely migration not applied yet):", templateError.message);
      }
    } catch (dbFetchError) {
      console.error("Error loading email template from DB, using fallback defaults:", dbFetchError);
    }

    const userEmailPayload: any = {
      from: 'BRS India <forms.futuresoft@gmail.com>',
      to: email, // The Applicant's Email
      subject: userSubject,
      replyTo: 'brsoffice.india@gmail.com', // If applicant replies to confirmation, it goes to the working inbox
      html: userHtmlBody
    };

    // ==========================================
    // RUN ASYNC I/O OPERATIONS IN PARALLEL
    // ==========================================
    const backgroundTasks: Promise<any>[] = [];

    // 1. Upload PDF to Storage
    if (pdfBuffer && pdfPath) {
      logDebug("Queuing PDF upload to Supabase Storage...");
      backgroundTasks.push(
        supabaseAdmin.storage
          .from('brs-india')
          .upload(pdfPath, pdfBuffer, {
            contentType: 'application/pdf',
            duplex: 'half'
          })
          .then(() => {
            logDebug("Upload to Supabase Storage succeeded.");
          })
          .catch(err => {
            console.error("Graceful error handling: PDF storage upload failed:", err);
          })
      );
    }

    // 2. Send Admin Notification Email via Nodemailer
    logDebug("Queuing Admin email sending via Nodemailer...");
    backgroundTasks.push(
      transporter
        .sendMail(adminEmailPayload)
        .then(info => {
          logDebug(`Admin email sent successfully. Message ID: ${info.messageId}`);
        })
        .catch(err => {
          console.error("Graceful error handling: Admin email exception:", err);
        })
    );

    // 3. Send User Confirmation Email via Nodemailer
    logDebug("Queuing User email sending via Nodemailer...");
    backgroundTasks.push(
      transporter
        .sendMail(userEmailPayload)
        .then(info => {
          logDebug(`User email sent successfully. Message ID: ${info.messageId}`);
        })
        .catch(err => {
          console.error("Graceful error handling: User confirmation email exception:", err);
        })
    );

    if (backgroundTasks.length > 0) {
      logDebug(`Awaiting ${backgroundTasks.length} background tasks concurrently...`);
      await Promise.all(backgroundTasks);
      logDebug("All concurrent background tasks completed.");
    }

    return NextResponse.json(
      { message: "Application submitted successfully and saved to database." },
      { status: 200 }
    );

  } catch (error: any) {
    console.error("Error submitting application:", error);
    return NextResponse.json(
      { error: error.message || "Failed to process application. Please try again." },
      { status: 500 }
    );
  }
}
