# Email Implementation Documentation

## Overview

The email system automatically sends notification emails to candidates when they are shortlisted after an interview. The system supports multiple email providers with automatic fallback.

## Architecture

### File Structure

```
lib/emailService.js          # Core email service with provider logic
app/api/send-email/route.js  # API endpoint for sending emails
app/interview/[id]/start/page.jsx  # Triggers email on shortlisting
```

## How It Works

### 1. Email Trigger

When a candidate is shortlisted (average rating > 2):
- `app/interview/[id]/start/page.jsx` calls `/api/send-email`
- Sends candidate email, subject, and body content

### 2. Email Service Priority

`lib/emailService.js` checks providers in this order:

1. **Gmail** (if `EMAIL_USER` and `EMAIL_PASSWORD` are set)
   - Uses Nodemailer with Gmail SMTP
   - Can send to any recipient

2. **Resend** (if `RESEND_API_KEY` is set)
   - Uses Resend API
   - Requires domain verification for production

3. **Ethereal** (if `USE_ETHEREAL=true` is set)
   - Testing service only
   - Creates preview URLs (doesn't send real emails)

4. **Fallback**
   - Returns error if no provider is configured

### 3. Email Flow

```
Shortlist Candidate
    ↓
POST /api/send-email
    ↓
sendEmail() in emailService.js
    ↓
Check Environment Variables
    ↓
Select Provider (Gmail → Resend → Ethereal)
    ↓
Send Email via Selected Provider
    ↓
Return Success/Error Response
    ↓
Display Toast Notification
```

## Key Functions

### `sendEmail(to, subject, body)`
- Main entry point in `lib/emailService.js`
- Validates email address
- Converts plain text to HTML
- Routes to appropriate provider

### `sendViaGmail(to, subject, htmlBody)`
- Sends via Gmail SMTP using Nodemailer
- Requires: `EMAIL_USER`, `EMAIL_PASSWORD`, `EMAIL_SERVICE`

### `sendViaResend(to, subject, htmlBody)`
- Sends via Resend API
- Requires: `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (optional)

### `sendViaEthereal(to, subject, htmlBody)`
- Testing service using Ethereal
- Requires: `USE_ETHEREAL=true`
- Returns preview URL instead of sending

## Configuration

### Environment Variables

```env
# Gmail (Priority 1)
EMAIL_USER=your-email@gmail.com
EMAIL_PASSWORD=your-app-password
EMAIL_SERVICE=gmail

# Resend (Priority 2)
RESEND_API_KEY=re_your_key
RESEND_FROM_EMAIL=onboarding@resend.dev

# Ethereal (Priority 3 - Testing only)
USE_ETHEREAL=true
ETHEREAL_USER=user@ethereal.email  # Optional
ETHEREAL_PASS=password              # Optional
```

## Email Content

### Subject
```
Congratulations! You've been Shortlisted - [Job Position]
```

### Body Template
```
Dear [Candidate Name],

Congratulations! We are pleased to inform you that you have been 
shortlisted for the position of [Job Position] based on your 
interview performance.

We will be in touch with you soon regarding the next steps in 
the hiring process.

Thank you for your interest in joining our team.

Best regards,
Interview Team
```

## Error Handling

- **No recipient email**: Returns error immediately
- **Invalid email format**: Validates before sending
- **Provider error**: Returns error with details
- **No provider configured**: Returns development error

Errors are caught and displayed as toast notifications without blocking the shortlisting process.

## Integration Points

### Shortlisting Flow
1. Interview completed with rating > 2
2. Candidate added to `recommended-people` table
3. Email notification sent (non-blocking)
4. Success/error toast displayed

### API Endpoint
- **Route**: `POST /api/send-email`
- **Body**: `{ to, subject, body }`
- **Response**: `{ success, message, data/error }`

## Dependencies

- `nodemailer` - For Gmail and Ethereal
- `resend` - For Resend API

Both are already installed in `package.json`.

## Notes

- Email sending is **non-blocking** - shortlisting succeeds even if email fails
- Gmail is prioritized because it can send to any recipient without domain verification
- Resend test domain (`onboarding@resend.dev`) only sends to verified email addresses
- Ethereal is for testing only and doesn't send real emails

