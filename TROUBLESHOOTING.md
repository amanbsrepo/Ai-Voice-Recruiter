# Troubleshooting Guide - Shortlisting Issues

## Issues Fixed

### 1. `recommended` field not being set to `true` in `interview-feedback` table

**Problem:** The `recommended` field was being set based on `parsedFeedback?.recommendation === 'Yes'` instead of the rating calculation.

**Solution:** 
- Rating is now calculated **BEFORE** saving feedback
- `recommended` field is set to `true` when `averageRating > 2`
- The field is saved correctly in the database

### 2. Shortlisted candidates not being stored in "Recommended People" table

**Problem:** Multiple possible issues:
- Table might not exist
- RLS (Row Level Security) policies might be blocking inserts
- Foreign key constraint violations
- Column name mismatches

**Solution:**
- Added comprehensive error logging
- Added specific error messages for common issues
- Rating calculation happens before database operations

## How to Verify the Fix

### Step 1: Check Console Logs

After completing an interview, check the browser console for:

1. **Rating Calculation:**
   ```
   Rating object: { technicalSkills: 5, communication: 6, ... }
   Rating values extracted: [5, 6, 4, 7]
   Average rating calculated: 5.5
   Will shortlist? true
   Recommended status: true
   ```

2. **Database Save:**
   ```
   Saving feedback to database: { recommended: true, ... }
   Feedback saved successfully: [...]
   Recommended field saved as: true
   ```

3. **Shortlisting:**
   ```
   Attempting to insert recommended data: {...}
   Candidate added to recommended-people table (shortlisted): [...]
   ```

### Step 2: Verify Database

#### Check `interview-feedback` table:
```sql
SELECT 
    candidate_email,
    recommended,
    overall_rating,
    created_at
FROM "interview-feedback"
WHERE recommended = true
ORDER BY created_at DESC;
```

#### Check "Recommended People" table:
```sql
SELECT 
    userName,
    userEmail,
    "first interview_id",
    created_at
FROM "Recommended People"
ORDER BY created_at DESC;
```

### Step 3: Create Tables if Missing

If you see errors about tables not existing, run this SQL in Supabase:

```sql
-- Create interview-feedback table if missing
CREATE TABLE IF NOT EXISTS "interview-feedback" (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    interview_id UUID NOT NULL,
    userName VARCHAR(255) NOT NULL,
    userEmail VARCHAR(255) NOT NULL,
    feedback JSONB NOT NULL,
    rating JSONB,
    overall_rating DECIMAL(3,1),
    recommended BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    
    CONSTRAINT fk_interview_feedback_interview 
        FOREIGN KEY (interview_id) 
        REFERENCES interviews(interview_id) 
        ON DELETE CASCADE,
    
    CONSTRAINT unique_interview_feedback 
        UNIQUE (interview_id, userEmail)
);

-- Create Recommended People table if missing
CREATE TABLE IF NOT EXISTS "Recommended People" (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    userName VARCHAR(255) NOT NULL,
    userEmail VARCHAR(255) NOT NULL,
    "first interview_id" UUID NOT NULL,
    feedback JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    
    CONSTRAINT fk_recommended_first_interview 
        FOREIGN KEY ("first interview_id") 
        REFERENCES interviews(interview_id) 
        ON DELETE CASCADE
);

-- Create indexes
CREATE INDEX IF NOT EXISTS idx_interview_feedback_interview_id ON "interview-feedback"(interview_id);
CREATE INDEX IF NOT EXISTS idx_interview_feedback_user_email ON "interview-feedback"(userEmail);
CREATE INDEX IF NOT EXISTS idx_recommended_first_interview ON "Recommended People"("first interview_id");
CREATE INDEX IF NOT EXISTS idx_recommended_user_email ON "Recommended People"(userEmail);
```

### Step 4: Fix RLS Policies

If inserts are being blocked by RLS:

```sql
-- Temporarily disable RLS for testing (NOT recommended for production)
ALTER TABLE "interview-feedback" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Recommended People" DISABLE ROW LEVEL SECURITY;

-- OR create proper policies (adjust based on your auth setup)
CREATE POLICY "Allow inserts to interview-feedback" ON "interview-feedback"
    FOR INSERT WITH CHECK (true);

CREATE POLICY "Allow inserts to Recommended People" ON "Recommended People"
    FOR INSERT WITH CHECK (true);
```

## Common Error Codes

- **42P01**: Table does not exist - Create the table using SQL above
- **23503**: Foreign key violation - Ensure `interview_id` exists in `interviews` table
- **23505**: Unique constraint violation - Candidate already exists
- **42501**: Permission denied - RLS policy is blocking the insert

## Testing

1. Complete an interview with ratings that average > 2
2. Check console logs for rating calculation
3. Verify `recommended = true` in `interview-feedback` table
4. Verify candidate appears in "Recommended People" table
5. Check that email notification was sent

## Still Having Issues?

1. **Check browser console** for detailed error messages
2. **Check Supabase logs** in the dashboard
3. **Verify table structure** matches the code expectations
4. **Test with a simple insert** directly in Supabase SQL editor

