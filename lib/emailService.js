/**
 * Email Service
 * Handles sending emails via different providers (Resend, Gmail, Ethereal)
 */
export async function sendEmail(to, subject, body) {
  if (!to) {
    console.error('❌ No recipient email provided');
    return {
      success: false,
      error: 'Recipient email is required',
      details: 'Candidate email address is missing'
    };
  }
  
  const candidateEmail = to.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(candidateEmail)) {
    console.error('❌ Invalid email address format:', candidateEmail);
    return {
      success: false,
      error: 'Invalid email address format',
      details: `Email "${candidateEmail}" is not valid`
    };
  }
  
  const htmlBody = body.replace(/\n/g, '<br>');

  if (process.env.EMAIL_USER && process.env.EMAIL_PASSWORD) {
    return await sendViaGmail(candidateEmail, subject, htmlBody);
  }

  if (process.env.RESEND_API_KEY) {
    return await sendViaResend(candidateEmail, subject, htmlBody);
  }

  if (process.env.USE_ETHEREAL === 'true') {
    return await sendViaEthereal(candidateEmail, subject, htmlBody);
  }

  console.error('⚠️ No email service configured');
  return {
    success: false,
    error: 'No email service configured',
    message: "Email service not configured. Please set up Resend, Gmail, or Ethereal in .env.local",
    development: true
  };
}

/**
 * Send email via Ethereal (Testing service only - does not send real emails)
 */
async function sendViaEthereal(to, subject, htmlBody) {
  try {
    const nodemailer = await import('nodemailer');
    
    let testAccount;
    if (process.env.ETHEREAL_USER && process.env.ETHEREAL_PASS) {
      testAccount = {
        user: process.env.ETHEREAL_USER,
        pass: process.env.ETHEREAL_PASS,
      };
    } else {
      testAccount = await nodemailer.createTestAccount();
    }
    
    const transporter = nodemailer.createTransport({
      host: "smtp.ethereal.email",
      port: 587,
      secure: false,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });
    
    const textBody = htmlBody
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .trim();
    
    const info = await transporter.sendMail({
      from: `"AI Interview Platform" <${testAccount.user}>`,
      to: to,
      subject: subject,
      text: textBody,
      html: htmlBody,
    });
    
    const previewUrl = nodemailer.getTestMessageUrl(info);
    
    return {
      success: true,
      message: "Test email created (Ethereal - preview only, not actually sent)",
      messageId: info.messageId,
      previewUrl: previewUrl,
      testing: true
    };
  } catch (error) {
    console.error('❌ Ethereal error:', error);
    return {
      success: false,
      error: error.message || 'Failed to send email via Ethereal',
      errorName: error.name,
      details: error.toString()
    };
  }
}

/**
 * Send email via Resend
 */
async function sendViaResend(to, subject, htmlBody) {
  try {
    const candidateEmail = to.trim().toLowerCase();
    const { Resend } = await import('resend');
    const resend = new Resend(process.env.RESEND_API_KEY);
    const fromEmail = process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev';
    
    let result;
    try {
      result = await resend.emails.send({
        from: fromEmail,
        to: candidateEmail,
        subject: subject,
        html: htmlBody,
      });
    } catch (sendError) {
      console.error('❌ Resend API error:', sendError);
      return {
        success: false,
        error: sendError?.message || 'Resend API call failed',
        errorName: sendError?.name || 'ResendError',
        details: sendError?.toString() || 'Unknown error'
      };
    }
    
    const { data, error } = result || {};
    
    if (error) {
      console.error('❌ Resend API error:', error);
      return {
        success: false,
        error: error?.message || error?.toString() || 'Failed to send email via Resend',
        details: error
      };
    }
    
    return {
      success: true,
      message: "Email sent successfully",
      data: data
    };
  } catch (error) {
    console.error('❌ Resend error:', error);
    return {
      success: false,
      error: error.message || 'Failed to send email',
      details: error.toString(),
      errorName: error.name
    };
  }
}

/**
 * Send email via Gmail (using Nodemailer)
 */
async function sendViaGmail(to, subject, htmlBody) {
  try {
    const candidateEmail = to.trim().toLowerCase();
    const nodemailer = await import('nodemailer');
    
    const transporter = nodemailer.createTransport({
      service: process.env.EMAIL_SERVICE || 'gmail',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASSWORD,
      },
    });
    
    const info = await transporter.sendMail({
      from: `"AI Interview Platform" <${process.env.EMAIL_USER}>`,
      to: candidateEmail,
      subject: subject,
      html: htmlBody,
    });
    
    return {
      success: true,
      message: "Email sent successfully",
      messageId: info.messageId
    };
  } catch (error) {
    console.error('❌ Gmail error:', error);
    return {
      success: false,
      error: error.message || 'Failed to send email via Gmail',
      errorName: error.name,
      details: error.toString()
    };
  }
}

