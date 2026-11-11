# Gmail Email Setup (No Domain Required!)

Since you don't have your own domain, you can use **Gmail** to send emails. This is free and doesn't require domain verification.

## Quick Setup Steps

### 1. Install Nodemailer
```bash
npm install nodemailer
```

### 2. Create Gmail App Password

**Important:** You cannot use your regular Gmail password. You need to create an "App Password".

#### Steps to Create App Password:

1. **Go to your Google Account:** https://myaccount.google.com/
2. **Enable 2-Step Verification** (if not already enabled):
   - Go to Security
   - Under "Signing in to Google", click "2-Step Verification"
   - Follow the steps to enable it
3. **Create App Password:**
   - Go back to Security
   - Under "Signing in to Google", click "App passwords"
   - Select "Mail" and "Other (Custom name)"
   - Enter "AI Interview Platform" as the name
   - Click "Generate"
   - **Copy the 16-character password** (it looks like: `abcd efgh ijkl mnop`)

### 3. Add to `.env.local`

Add these lines to your `.env.local` file:

```env
EMAIL_USER=your-email@gmail.com
EMAIL_PASSWORD=abcdefghijklmnop
EMAIL_SERVICE=gmail
```

**Important:**
- Use your full Gmail address (e.g., `john@gmail.com`)
- Use the 16-character App Password (remove spaces if any)
- Don't use your regular Gmail password!

### 4. Restart Server

```bash
# Stop server (Ctrl+C)
npm run dev
```

### 5. Test It!

Complete an interview with rating > 2 and check if email is sent.

## Example `.env.local` File

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-key
OPENROUTER_API_KEY=your-key
NEXT_PUBLIC_HOST_URL=http://localhost:3000
NEXT_PUBLIC_VAPI_PUBLIC_KEY=your-key

# Gmail Email Configuration (No domain needed!)
EMAIL_USER=your-email@gmail.com
EMAIL_PASSWORD=abcdefghijklmnop
EMAIL_SERVICE=gmail
```

## How It Works

1. The code prioritizes Gmail if `EMAIL_USER` and `EMAIL_PASSWORD` are configured
2. Uses Gmail SMTP (via Nodemailer) to send emails
3. Can send to any recipient email address

## Troubleshooting

### "Invalid login" error
- Make sure you're using **App Password**, not regular password
- Make sure 2-Step Verification is enabled
- Check that the password has no spaces

### "Less secure app" error
- This shouldn't happen with App Passwords
- Make sure you're using App Password, not regular password

### Email not received
- Check spam folder
- Check server console for errors
- Verify App Password is correct

## Gmail Limits

- **Free Gmail:** 500 emails per day
- This should be enough for testing and small-scale use

## Alternative: Use Another Email Service

If Gmail doesn't work, you can also use:
- **Outlook/Hotmail** - Similar setup with App Password
- **Yahoo Mail** - Similar setup
- **SendGrid** - Free tier available (requires domain for production)
- **Mailgun** - Free tier available (requires domain for production)

For Outlook, use:
```env
EMAIL_USER=your-email@outlook.com
EMAIL_PASSWORD=your-app-password
EMAIL_SERVICE=hotmail
```

