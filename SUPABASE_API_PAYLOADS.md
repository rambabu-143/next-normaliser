# Supabase API Request Payloads

This document provides request payloads for all Supabase tables used in the application.

---

## Table 1: `gmail_tokens`

**Purpose:** Stores Gmail OAuth tokens for authenticated users.

**Schema:**
```sql
CREATE TABLE gmail_tokens (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) UNIQUE,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TIMESTAMP NOT NULL,
  scope TEXT,
  updated_at TIMESTAMP DEFAULT NOW()
);
```

---

### 1.1 INSERT Token (New User)

**Supabase Client API:**
```typescript
const { data, error } = await supabase
  .from('gmail_tokens')
  .insert({
    user_id: '123e4567-e89b-12d3-a456-426614174000',
    access_token: 'ya29.a0AfH6SMBx...',
    refresh_token: '1//0gX...',
    expires_at: '2024-12-31T23:59:59.000Z',
    scope: 'https://www.googleapis.com/auth/gmail.readonly',
    updated_at: '2024-01-15T10:30:00.000Z'
  })
  .select();
```

**REST API Request:**
```http
POST https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/gmail_tokens
Content-Type: application/json
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Prefer: return=representation

{
  "user_id": "123e4567-e89b-12d3-a456-426614174000",
  "access_token": "ya29.a0AfH6SMBx...",
  "refresh_token": "1//0gX...",
  "expires_at": "2024-12-31T23:59:59.000Z",
  "scope": "https://www.googleapis.com/auth/gmail.readonly",
  "updated_at": "2024-01-15T10:30:00.000Z"
}
```

**Sample Response:**
```json
[
  {
    "id": 1,
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "access_token": "ya29.a0AfH6SMBx...",
    "refresh_token": "1//0gX...",
    "expires_at": "2024-12-31T23:59:59.000Z",
    "scope": "https://www.googleapis.com/auth/gmail.readonly",
    "updated_at": "2024-01-15T10:30:00.000Z"
  }
]
```

---

### 1.2 UPSERT Token (Update or Insert)

**Supabase Client API:**
```typescript
const { data, error } = await supabase
  .from('gmail_tokens')
  .upsert({
    user_id: '123e4567-e89b-12d3-a456-426614174000',
    access_token: 'ya29.a0AfH6SMBx...',
    refresh_token: '1//0gX...',
    expires_at: '2024-12-31T23:59:59.000Z',
    scope: 'https://www.googleapis.com/auth/gmail.readonly',
    updated_at: '2024-01-15T10:30:00.000Z'
  }, { onConflict: 'user_id' })
  .select();
```

**REST API Request:**
```http
POST https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/gmail_tokens
Content-Type: application/json
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Prefer: resolution=merge-duplicates,return=representation

{
  "user_id": "123e4567-e89b-12d3-a456-426614174000",
  "access_token": "ya29.a0AfH6SMBx...",
  "refresh_token": "1//0gX...",
  "expires_at": "2024-12-31T23:59:59.000Z",
  "scope": "https://www.googleapis.com/auth/gmail.readonly",
  "updated_at": "2024-01-15T10:30:00.000Z"
}
```

**Sample Response:**
```json
[
  {
    "id": 1,
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "access_token": "ya29.a0AfH6SMBx...",
    "refresh_token": "1//0gX...",
    "expires_at": "2024-12-31T23:59:59.000Z",
    "scope": "https://www.googleapis.com/auth/gmail.readonly",
    "updated_at": "2024-01-15T10:30:00.000Z"
  }
]
```

---

### 1.3 UPDATE Token (Refresh Access Token)

**Supabase Client API:**
```typescript
const { data, error } = await supabase
  .from('gmail_tokens')
  .update({
    access_token: 'ya29.a0AfH6SMBx...',
    expires_at: '2024-12-31T23:59:59.000Z',
    updated_at: '2024-01-15T10:30:00.000Z'
  })
  .eq('user_id', '123e4567-e89b-12d3-a456-426614174000')
  .select();
```

**REST API Request:**
```http
PATCH https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/gmail_tokens?user_id=eq.123e4567-e89b-12d3-a456-426614174000
Content-Type: application/json
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Prefer: return=representation

{
  "access_token": "ya29.a0AfH6SMBx...",
  "expires_at": "2024-12-31T23:59:59.000Z",
  "updated_at": "2024-01-15T10:30:00.000Z"
}
```

**Sample Response:**
```json
[
  {
    "id": 1,
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "access_token": "ya29.a0AfH6SMBx...",
    "refresh_token": "1//0gX...",
    "expires_at": "2024-12-31T23:59:59.000Z",
    "scope": "https://www.googleapis.com/auth/gmail.readonly",
    "updated_at": "2024-01-15T10:30:00.000Z"
  }
]
```

---

### 1.4 GET Token (Read)

**Supabase Client API:**
```typescript
const { data, error } = await supabase
  .from('gmail_tokens')
  .select('*')
  .eq('user_id', '123e4567-e89b-12d3-a456-426614174000')
  .maybeSingle();
```

**REST API Request:**
```http
GET https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/gmail_tokens?user_id=eq.123e4567-e89b-12d3-a456-426614174000&select=*
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

**Sample Response:**
```json
{
  "id": 1,
  "user_id": "123e4567-e89b-12d3-a456-426614174000",
  "access_token": "ya29.a0AfH6SMBx...",
  "refresh_token": "1//0gX...",
  "expires_at": "2024-12-31T23:59:59.000Z",
  "scope": "https://www.googleapis.com/auth/gmail.readonly",
  "updated_at": "2024-01-15T10:30:00.000Z"
}
```

---

### 1.5 DELETE Token

**Supabase Client API:**
```typescript
const { error } = await supabase
  .from('gmail_tokens')
  .delete()
  .eq('user_id', '123e4567-e89b-12d3-a456-426614174000');
```

**REST API Request:**
```http
DELETE https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/gmail_tokens?user_id=eq.123e4567-e89b-12d3-a456-426614174000
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

**Sample Response:**
```
204 No Content
```

---

## Table 2: `allowed_senders`

**Purpose:** Stores allowed sender email addresses for Gmail integration filtering.

**Schema:**
```sql
CREATE TABLE allowed_senders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id),
  label TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
```

---

### 2.1 INSERT Allowed Sender

**Supabase Client API:**
```typescript
const { data, error } = await supabase
  .from('allowed_senders')
  .insert({
    user_id: '123e4567-e89b-12d3-a456-426614174000',
    label: 'OLX',
    email: 'noreply@olx.in'
  })
  .select();
```

**REST API Request:**
```http
POST https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/allowed_senders
Content-Type: application/json
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Prefer: return=representation

{
  "user_id": "123e4567-e89b-12d3-a456-426614174000",
  "label": "OLX",
  "email": "noreply@olx.in"
}
```

**Sample Response:**
```json
[
  {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "OLX",
    "email": "noreply@olx.in",
    "created_at": "2024-01-15T10:30:00.000Z",
    "updated_at": "2024-01-15T10:30:00.000Z"
  }
]
```

---

### 2.2 INSERT Multiple Allowed Senders

**Supabase Client API:**
```typescript
const { data, error } = await supabase
  .from('allowed_senders')
  .insert([
    {
      user_id: '123e4567-e89b-12d3-a456-426614174000',
      label: 'OLX',
      email: 'noreply@olx.in'
    },
    {
      user_id: '123e4567-e89b-12d3-a456-426614174000',
      label: 'CarDekho',
      email: 'noreply@cardekho.com'
    },
    {
      user_id: '123e4567-e89b-12d3-a456-426614174000',
      label: 'AutoTrader',
      email: 'notifications@autotrader.com'
    }
  ])
  .select();
```

**REST API Request:**
```http
POST https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/allowed_senders
Content-Type: application/json
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Prefer: return=representation

[
  {
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "OLX",
    "email": "noreply@olx.in"
  },
  {
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "CarDekho",
    "email": "noreply@cardekho.com"
  },
  {
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "AutoTrader",
    "email": "notifications@autotrader.com"
  }
]
```

**Sample Response:**
```json
[
  {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "OLX",
    "email": "noreply@olx.in",
    "created_at": "2024-01-15T10:30:00.000Z",
    "updated_at": "2024-01-15T10:30:00.000Z"
  },
  {
    "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "CarDekho",
    "email": "noreply@cardekho.com",
    "created_at": "2024-01-15T10:30:00.000Z",
    "updated_at": "2024-01-15T10:30:00.000Z"
  },
  {
    "id": "c3d4e5f6-a7b8-9012-cdef-123456789012",
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "AutoTrader",
    "email": "notifications@autotrader.com",
    "created_at": "2024-01-15T10:30:00.000Z",
    "updated_at": "2024-01-15T10:30:00.000Z"
  }
]
```

---

### 2.3 GET All Allowed Senders

**Supabase Client API:**
```typescript
const { data, error } = await supabase
  .from('allowed_senders')
  .select('*')
  .eq('user_id', '123e4567-e89b-12d3-a456-426614174000')
  .order('label', { ascending: true });
```

**REST API Request:**
```http
GET https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/allowed_senders?user_id=eq.123e4567-e89b-12d3-a456-426614174000&select=*&order=label.asc
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

**Sample Response:**
```json
[
  {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "AutoTrader",
    "email": "notifications@autotrader.com",
    "created_at": "2024-01-15T10:30:00.000Z",
    "updated_at": "2024-01-15T10:30:00.000Z"
  },
  {
    "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "CarDekho",
    "email": "noreply@cardekho.com",
    "created_at": "2024-01-15T10:30:00.000Z",
    "updated_at": "2024-01-15T10:30:00.000Z"
  },
  {
    "id": "c3d4e5f6-a7b8-9012-cdef-123456789012",
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "OLX",
    "email": "noreply@olx.in",
    "created_at": "2024-01-15T10:30:00.000Z",
    "updated_at": "2024-01-15T10:30:00.000Z"
  }
]
```

---

### 2.4 UPDATE Allowed Sender

**Supabase Client API:**
```typescript
const { data, error } = await supabase
  .from('allowed_senders')
  .update({
    label: 'OLX India',
    email: 'noreply@olx.in',
    updated_at: '2024-01-15T11:00:00.000Z'
  })
  .eq('id', 'a1b2c3d4-e5f6-7890-abcd-ef1234567890')
  .eq('user_id', '123e4567-e89b-12d3-a456-426614174000')
  .select();
```

**REST API Request:**
```http
PATCH https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/allowed_senders?id=eq.a1b2c3d4-e5f6-7890-abcd-ef1234567890&user_id=eq.123e4567-e89b-12d3-a456-426614174000
Content-Type: application/json
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Prefer: return=representation

{
  "label": "OLX India",
  "email": "noreply@olx.in",
  "updated_at": "2024-01-15T11:00:00.000Z"
}
```

**Sample Response:**
```json
[
  {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "OLX India",
    "email": "noreply@olx.in",
    "created_at": "2024-01-15T10:30:00.000Z",
    "updated_at": "2024-01-15T11:00:00.000Z"
  }
]
```

---

### 2.5 DELETE Allowed Sender

**Supabase Client API:**
```typescript
const { error } = await supabase
  .from('allowed_senders')
  .delete()
  .eq('id', 'a1b2c3d4-e5f6-7890-abcd-ef1234567890')
  .eq('user_id', '123e4567-e89b-12d3-a456-426614174000');
```

**REST API Request:**
```http
DELETE https://qzwgshsfovanufuhiqnq.supabase.co/rest/v1/allowed_senders?id=eq.a1b2c3d4-e5f6-7890-abcd-ef1234567890&user_id=eq.123e4567-e89b-12d3-a456-426614174000
apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

**Sample Response:**
```
204 No Content
```

---

## Complete Example: Full Workflow

### Step 1: Save Gmail Token After OAuth
```json
POST /rest/v1/gmail_tokens
{
  "user_id": "123e4567-e89b-12d3-a456-426614174000",
  "access_token": "ya29.a0AfH6SMBx...",
  "refresh_token": "1//0gX...",
  "expires_at": "2024-12-31T23:59:59.000Z",
  "scope": "https://www.googleapis.com/auth/gmail.readonly"
}
```

### Step 2: Add Allowed Senders
```json
POST /rest/v1/allowed_senders
[
  {
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "OLX",
    "email": "noreply@olx.in"
  },
  {
    "user_id": "123e4567-e89b-12d3-a456-426614174000",
    "label": "CarDekho",
    "email": "noreply@cardekho.com"
  }
]
```

### Step 3: Fetch Allowed Senders (for Gmail filtering)
```http
GET /rest/v1/allowed_senders?user_id=eq.123e4567-e89b-12d3-a456-426614174000&order=label.asc
```

### Step 4: Refresh Token (when expired)
```json
PATCH /rest/v1/gmail_tokens?user_id=eq.123e4567-e89b-12d3-a456-426614174000
{
  "access_token": "ya29.a0AfH6SMBx...",
  "expires_at": "2024-12-31T23:59:59.000Z",
  "updated_at": "2024-01-15T11:00:00.000Z"
}
```

---

## Notes

1. **Authentication:** All requests require `apikey` and `Authorization` headers with your Supabase anon key.

2. **User ID:** The `user_id` field references `auth.users(id)` from Supabase Auth. You must be authenticated to get a valid user ID.

3. **Email Normalization:** The application automatically normalizes emails to lowercase and trims whitespace before storing.

4. **Timestamps:** Use ISO 8601 format (`YYYY-MM-DDTHH:mm:ss.sssZ`) for all timestamp fields.

5. **UUIDs:** Use standard UUID v4 format for `id` and `user_id` fields.

6. **Error Handling:** Always check for `error` in responses. Common errors:
   - `23505` - Unique constraint violation (duplicate `user_id` in `gmail_tokens`)
   - `23503` - Foreign key violation (invalid `user_id` reference)
   - `23502` - Not null violation (missing required field)

