# Email Setup Guide

## Problem
Emails are not being sent to shortlisted candidates because no email service is configured.

## Solution Options

### Option 1: Gmail (Recommended - No Domain Required)

**Gmail** is free and doesn't require domain verification. Perfect for getting started quickly.

#### Steps:

1. **Create Gmail App Password:**
   - Go to https://myaccount.google.com/security
   - Enable 2-Step Verification (if not already)
   - Click "App passwords"
   - Select "Mail" and "Other (Custom name)"
   - Enter "AI Interview Platform"
   - Copy the 16-character password

2. **Add to your `.env.local` file:**
   ```env
   EMAIL_USER=your-email@gmail.com
   EMAIL_PASSWORD=your-16-char-app-password
   EMAIL_SERVICE=gmail
   ```

3. **Restart your Next.js server:**
   ```bash
   npm run dev
   ```

4. **Test it:**
   - Complete an interview with rating > 2
   - Check console for "Email sent successfully"
   - Check candidate's email inbox

---

### Option 2: Resend (Requires Domain Verification)

**Resend** is a modern email API service. Requires domain verification for production use. For testing, you can use their test domain (limited to your verified email).

#### Steps:

1. **Get Resend API Key:**
   - Go to https://resend.com
   - Sign up for a free account
   - Navigate to API Keys section
   - Create a new API key
   - Copy the key (starts with `re_`)

2. **Add to your `.env.local` file:**
   ```env
   RESEND_API_KEY=re_your_api_key_here
   RESEND_FROM_EMAIL=onboarding@resend.dev
   ```
   
   **Note:** For production, verify your domain. For testing, use `onboarding@resend.dev` (limited to your verified email).

3. **Restart your Next.js server:**
   ```bash
   npm run dev
   ```

4. **Test it:**
   - Complete an interview with rating > 2
   - Check console for "Email sent successfully via Resend"
   - Check candidate's email inbox

---

## Current Status

The email service is fully functional. Configure Gmail or Resend in `.env.local` to start sending emails.

## How to Verify Email is Working

1. **Check Browser Console:**
   - After shortlisting a candidate, look for:
     - ✅ `Email sent successfully` (if using Gmail)
     - ✅ `Email sent successfully via Resend` (if using Resend)
     - ⚠️ `No email service configured` (if not configured)

2. **Check Server Console:**
   - Look for email sending logs
   - Check for any error messages

3. **Check Candidate's Email:**
   - Subject: "Congratulations! You've been Shortlisted - [Job Position]"
   - Should arrive within seconds

## Troubleshooting

### Email not sending?

1. **Check environment variables:**
   - Make sure `.env.local` file exists
   - Make sure variables are correctly named
   - Restart server after adding env variables

2. **Check console logs:**
   - Look for error messages
   - Check if API key is valid

3. **For Resend:**
   - Verify your API key is correct
   - Check if you've verified your domain (for production)
   - Check Resend dashboard for delivery status

4. **For Gmail:**
   - Make sure you're using App Password, not regular password
   - Check if 2-Step Verification is enabled
   - Try with a different Gmail account

## Free Tier Limits

- **Resend:** 3,000 emails/month (free tier)
- **Gmail:** 500 emails/day (free tier)

For production with high volume, consider upgrading to a paid plan.

