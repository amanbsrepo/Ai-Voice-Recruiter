# Ethereal Email Setup (Perfect for Testing!)

Ethereal Email is a **free fake SMTP service** perfect for testing. It doesn't require:
- ❌ Domain verification
- ❌ App passwords
- ❌ Real email accounts
- ❌ Any configuration!

## How It Works

Ethereal creates **fake email accounts** automatically. You can send emails to any address, and then view them in a web browser using a preview URL.

## Quick Setup

### 1. Install Nodemailer (if not already installed)
```bash
npm install nodemailer
```

### 2. Add to `.env.local` (Optional)

You can use Ethereal in two ways:

#### Option A: Automatic (Recommended for first time)
Just add this line to `.env.local`:
```env
USE_ETHEREAL=true
```

The code will automatically create a new Ethereal account each time (or you can save the credentials).

#### Option B: Reuse Account (Recommended after first use)
After the first email is sent, the server console will show:
```
📧 Ethereal User: your-email@ethereal.email
🔑 Ethereal Pass: your-password
```

Copy these and add to `.env.local`:
```env
USE_ETHEREAL=true
ETHEREAL_USER=your-email@ethereal.email
ETHEREAL_PASS=your-password
```

This way, you'll reuse the same account and can view all emails in one place.

### 3. Restart Server
```bash
npm run dev
```

### 4. Test It!

Complete an interview with rating > 2. The email will be sent via Ethereal.

## Viewing Emails

After sending an email, check your **server console** or the API response for the preview URL.

**Just click the Preview URL** to see the email in your browser!

## Example `.env.local`

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-key
OPENROUTER_API_KEY=your-key
NEXT_PUBLIC_HOST_URL=http://localhost:3000
NEXT_PUBLIC_VAPI_PUBLIC_KEY=your-key

# Ethereal Email (Testing - No setup needed!)
USE_ETHEREAL=true
ETHEREAL_USER=your-email@ethereal.email  # Optional - will create new if not set
ETHEREAL_PASS=your-password              # Optional - will create new if not set
```

## How It Works

1. **First time:** Code creates a new Ethereal account automatically
2. **Sends email:** Email goes to Ethereal's fake SMTP server
3. **Preview URL:** You get a URL to view the email in browser
4. **No real delivery:** Email doesn't actually go to the recipient (it's fake!)
5. **Perfect for testing:** You can test the entire email flow without real emails

## Advantages

✅ **Zero configuration** - Works immediately  
✅ **No domain needed** - Perfect for development  
✅ **No app passwords** - No Google/email setup  
✅ **View emails in browser** - Preview URL shows the email  
✅ **Free** - No limits for testing  
✅ **Safe** - Doesn't send real emails  

## Disadvantages

❌ **Fake emails only** - Recipients won't actually receive emails  
❌ **Testing only** - Not for production  
❌ **Preview URL required** - Need to check the URL to see emails  

## For Production

When you're ready for production, switch to:
- **Gmail** (if you don't have a domain) - See `GMAIL_SETUP.md`
- **Resend** (if you have a domain) - Requires domain verification

## Troubleshooting

### "Ethereal account creation failed"
- Check internet connection
- Ethereal service might be temporarily down
- Try again in a few minutes

### "Can't find preview URL"
- Check server console for the URL
- The URL is also in the API response
- URLs expire after some time

### Want to see all emails?
- Use the same `ETHEREAL_USER` and `ETHEREAL_PASS` in `.env.local`
- All emails will be sent from the same account
- You can view them all at https://ethereal.email

## Quick Test

After setup, complete an interview with rating > 2. The email will be sent via Ethereal and you'll receive a preview URL in the response.

