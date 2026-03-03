# AI Lead Normalizer - Product Documentation

## Table of Contents

1. [What's the Issue?](#1-whats-the-issue)
2. [What's Your Solution?](#2-whats-your-solution)
3. [Process - How We Found It (With Examples)](#3-process---how-we-found-it-with-examples)
4. [API Endpoints](#4-api-endpoints)
5. [User Flow](#5-user-flow)

---

## 1. What's the Issue?

### The Problem

Automotive lead vendors (OLX, CarTrade, Cars24, Spinny, JustDial, etc.) export data in **completely different formats** with inconsistent column names, structures, and data quality issues. This makes it impossible to directly import into ContactPlus CRM.

### Specific Issues

#### **1. Inconsistent Data Formats**

**Example - OLX Export:**
```
Name | Mobile | Email | Make | Model
John | 9876543210 | john@email.com | Hyundai | Creta
```

**Example - CarTrade Export:**
```
Customer Name | Contact Number | Email ID | Brand | Vehicle Model
John Doe | 98765-43210 | john@gmail.come | Hyundai | Creta
```

**Example - JustDial Export:**
```
Lead Name | Phone | Email Address | Car Make | Car Model | Year
John | +91-9876543210 | john @ gmail . com | hyundai | creta | 2022
```

**Problem:** Same data, different column names, different formats.

#### **2. Data Quality Issues**

**Email Problems:**
- `john@gmail.come` → should be `john@gmail.com` (typo)
- `johngmail.com` → should be `john@gmail.com` (missing @)
- `john @ gmail . com` → should be `john@gmail.com` (whitespace)

**Phone Problems:**
- `+919876543210` → should be `9876543210` (country code)
- `98765-43210` → should be `9876543210` (dashes)
- `987654321` → invalid (9 digits, need 10)

**Date Problems:**
- `20-07-2025` vs `2025-07-20` vs `20/07/2025` → all need to be `20-07-2025`
- `44927` (Excel serial) → needs conversion to `20-07-2025`

**Vehicle Title Problems:**
- `2022 Hyundai Creta SX(O) IVT Petrol White` → needs splitting into:
  - Year: `2022`
  - Make: `Hyundai`
  - Model: `Creta`
  - Variant: `SX(O)`
  - Transmission: `CVT` (IVT → CVT conversion)
  - Fuel: `Petrol`
  - Color: `White`

**Make/Model Problems:**
- `hyundai` → should be `Hyundai` (canonical name)
- `tata` → should be `Tata Motors` (full name)
- `Maruthi suzuki` → should be `Maruti Suzuki` (spelling correction)

#### **3. Manual Processing Challenges**

**Current Manual Process:**
1. Download vendor export (CSV/XLSX) - 5 minutes
2. Open in Excel - 2 minutes
3. Manually identify header row (often buried in report metadata) - 15 minutes
4. Map each vendor column to ContactPlus format - 30 minutes
5. Clean each data field manually - 2 hours
6. Remove duplicates - 15 minutes
7. Validate mandatory fields - 30 minutes
8. Export to ContactPlus format - 10 minutes
9. Upload to ContactPlus system - 5 minutes

**Total Time: 3-4 hours per file**

**Problems:**
- ⏱️ **Time-consuming**: 3-4 hours per vendor file
- ❌ **Error-prone**: Manual mistakes in mapping and cleaning
- 🔄 **Repetitive**: Same process for every vendor
- 📊 **Inconsistent**: Different operators produce different results
- 💰 **Costly**: Requires skilled data operators

#### **4. ContactPlus Import Requirements**

ContactPlus requires data in a **strict, standardized format**:

**Required Columns:**
- `Location*` (mandatory)
- `Branch/Dealer Code*` (mandatory)
- `Employee Name*` (mandatory)
- `Contact Date (DD-MM-YYYY)*` (mandatory, specific format)
- `First Name* (40 Characters)` (mandatory, max length)
- `Last Name (40 Characters)` (optional, max length)
- `Mobile Number* (10 numerical)` (mandatory, exactly 10 digits)
- `Email ID` (optional, validated format)
- `Make*` (mandatory)
- `Model*` (mandatory)
- `Source*` (mandatory)
- `Sub Source*` (mandatory)

**Validation Rules:**
- Phone numbers must be exactly 10 digits
- Dates must be in DD-MM-YYYY format
- Email addresses must be valid format
- Make/Model must match master data

---

## 2. What's Your Solution?

### AI-Powered Lead Normalization Platform

An intelligent web application that **automatically** transforms messy vendor data into clean, ContactPlus-ready format.

### Core Capabilities

#### **1. Intelligent Vendor Detection**
- Recognizes file structure and layout using pattern matching
   - Handles messy exports with report headers and metadata
- Uses **value-pattern analysis** (analyzes actual cell content, not just column headers)
- **Vendor fingerprinting**: Caches successful mappings for instant recognition on repeat vendors (10x faster)

**How It Works:**
- **Pattern Matching**: Analyzes column names and data patterns to identify vendor type
- **Heuristic Scoring**: Scores each column based on content patterns (phone numbers, emails, makes, models)
- **Domain Knowledge**: Uses built-in knowledge of Indian auto industry (makes, models, fuel types, transmission types)
- **Header Detection**: Finds true header row even when buried in report metadata
- **Fingerprint Caching**: Stores successful mappings to instantly recognize similar files

#### **2. Smart Field Mapping**
   - Maps vendor columns to ContactPlus format automatically
- Uses **pattern recognition and heuristic scoring** (not AI/LLM)
   - Handles merged headers, multiple header rows, and junk rows
   - Provides confidence scores for each mapping

**How It Works:**
- **Semantic Column Analysis**: Analyzes actual cell values to understand what each column contains
- **Scoring Functions**: Each field type (phone, email, make, model, etc.) has a scoring function that:
  - Checks column header names for keywords
  - Analyzes cell content patterns (e.g., 10-digit numbers for phones, @ symbols for emails)
  - Matches against domain knowledge (known makes, models, fuel types)
  - Calculates confidence scores based on pattern matches
- **Content-First Approach**: Prioritizes cell content over header names (a column called "Details" might contain model names)
- **Auto-Repair**: Self-checks mappings and repairs if inconsistencies are detected
- **Required Field Priority**: Ensures critical fields (phone, date) are detected even if headers are misleading

#### **3. Comprehensive Data Cleaning**

**Note:** Data normalization uses **AI (GPT-4o-mini)** for intelligent field extraction and cleaning, while vendor detection and field mapping use deterministic pattern matching.

**Email Normalization:**
- Fixes typos: `john@gmail.come` → `john@gmail.com`
- Adds missing @: `johngmail.com` → `john@gmail.com`
- Removes whitespace: `john @ gmail . com` → `john@gmail.com`
- Fixes TLD errors: `john@gmail.co` → `john@gmail.com`

**Phone Normalization:**
- Removes country codes: `+919876543210` → `9876543210`
- Removes formatting: `98765-43210` → `9876543210`
- Validates length (must be exactly 10 digits)

**Date Normalization:**
- Converts all formats to DD-MM-YYYY
- Handles Excel serial numbers
- Removes timestamps

**Vehicle Title Splitting:**
- Extracts year, make, model, variant, fuel, transmission, color
- Handles complex variants: `SX(O)`, `ZXi+`, `Creative+`
- Converts transmission: `IVT` → `CVT`, `iMT` → `MT`

**Make/Model Normalization:**
- Resolves to canonical names: `hyundai` → `Hyundai`
- Handles aliases: `tata` → `Tata Motors`
- Matches against master database

#### **4. Data Validation**
   - Validates mandatory fields
   - Checks data formats (phone, email, pincode, dates)
   - Validates against master data (makes, models)
   - Categorizes issues for review (Critical, Warning, Info)

#### **5. Master Data Comparison**
   - Compares normalized makes/models with master database
- Resolves canonical names
   - Flags mismatches for review
   - Provides confidence scores

#### **6. Deduplication**
   - Uses composite key: `phone|email|make|model`
   - Removes exact duplicates
   - Preserves first occurrence

#### **7. Export Ready Format**
   - Generates ContactPlus-ready Excel files
   - Separates ready-to-import vs. needs-review rows
   - Includes all required columns in correct order

### Key Benefits

- ⚡ **Speed**: Process files in 2-5 minutes (vs. 3-4 hours manually) - **97-99% time reduction**
- ✅ **Accuracy**: AI-powered validation ensures data quality
- 🔄 **Consistency**: Standardized output format
- 💰 **Cost-Effective**: Reduces manual labor costs
- 🎯 **User-Friendly**: Simple automated process

---

## 3. Process - How We Found It (With Examples)

### Step-by-Step Process with Real Examples

#### **Example 1: OLX Lead Processing**

**Input File (OLX Export):**
```csv
Name,Mobile,Email,Make,Model,Year,Price,Location
John Doe,9876543210,john@gmail.come,Hyundai,Creta,2022,1500000,Mumbai
Jane Smith,8765432109,jane@email.com,Maruti Suzuki,Swift,2021,800000,Delhi
Mike Johnson,+91-7654321098,mike @ gmail . com,tata,Nexon,2023,1200000,Bangalore
```

**Step 1: Vendor Detection**
- System analyzes column names and data patterns
- Detects: `Name`, `Mobile`, `Make`, `Model` → **OLX format**
- Confidence: 95%

**Step 2: Field Mapping**
```json
{
  "first_name": "Name",
  "phone": "Mobile",
  "email": "Email",
  "make": "Make",
  "model": "Model",
  "year": "Year",
  "city": "Location"
}
```

**Step 3: Data Normalization**

**Row 1 Processing:**
- Email: `john@gmail.come` → `john@gmail.com` (typo fix)
- Phone: `9876543210` → `9876543210` (already correct)
- Make: `Hyundai` → `Hyundai` (canonical)
- Model: `Creta` → `Creta` (canonical)

**Row 2 Processing:**
- Email: `jane@email.com` → `jane@email.com` (already correct)
- Phone: `8765432109` → `8765432109` (already correct)
- Make: `Maruti Suzuki` → `Maruti Suzuki` (canonical)
- Model: `Swift` → `Swift` (canonical)

**Row 3 Processing:**
- Email: `mike @ gmail . com` → `mike@gmail.com` (whitespace removal)
- Phone: `+91-7654321098` → `7654321098` (country code removal, but wait - this is 10 digits starting with 7, which is valid)
- Make: `tata` → `Tata Motors` (alias resolution)
- Model: `Nexon` → `Nexon` (canonical)

**Step 4: Master Data Comparison**
- `Hyundai` → matches master data → `Hyundai` (confidence: 1.0)
- `Creta` → matches master data → `Creta` (confidence: 1.0)
- `tata` → fuzzy match → `Tata Motors` (confidence: 0.95)
- `Nexon` → matches master data → `Nexon` (confidence: 1.0)

**Step 5: Validation**
- Row 1: ✅ All fields valid
- Row 2: ✅ All fields valid
- Row 3: ✅ All fields valid

**Output (ContactPlus Format):**
```csv
First Name*,Last Name,Mobile Number* (10 numerical),Email ID,Make*,Model,Year,City
John,Doe,9876543210,john@gmail.com,Hyundai,Creta,2022,Mumbai
Jane,Smith,8765432109,jane@email.com,Maruti Suzuki,Swift,2021,Delhi
Mike,Johnson,7654321098,mike@gmail.com,Tata Motors,Nexon,2023,Bangalore
```

#### **Example 2: CarTrade Lead Processing**

**Input File (CarTrade Export):**
```csv
Customer Name,Contact Number,Email ID,Brand,Vehicle Model,Manufacturing Year,Expected Price,City
Alice Brown,6543210987,alice@email.com,Honda,City,2020,1100000,Chennai
Bob Wilson,5432109876,bob@email.com,Toyota,Innova,2019,1800000,Pune
Carol Davis,4321098765,carol@email.com,Kia,Seltos,2021,1400000,Hyderabad
```

**Step 1: Vendor Detection**
- Detects: `Customer Name`, `Contact Number`, `Brand`, `Vehicle Model` → **CarTrade format**
- Confidence: 92%

**Step 2: Field Mapping**
```json
{
  "first_name": "Customer Name",
  "phone": "Contact Number",
  "email": "Email ID",
  "make": "Brand",
  "model": "Vehicle Model",
  "year": "Manufacturing Year",
  "city": "City"
}
```

**Step 3: Data Normalization**
- All emails already correct
- All phones already correct (10 digits)
- All makes/models already canonical

**Step 4: Master Data Comparison**
- All makes/models match master data perfectly

**Output (ContactPlus Format):**
```csv
First Name*,Last Name,Mobile Number* (10 numerical),Email ID,Make*,Model,Year,City
Alice,Brown,6543210987,alice@email.com,Honda,City,2020,Chennai
Bob,Wilson,5432109876,bob@email.com,Toyota,Innova,2019,Pune
Carol,Davis,4321098765,carol@email.com,Kia,Seltos,2021,Hyderabad
```

#### **Example 3: Complex Vehicle Title Splitting**

**Input:**
```
Vehicle Details
2022 Hyundai Creta SX(O) IVT Petrol White
2021 Maruti Suzuki Swift VDI MT Diesel Blue
2023 Tata Nexon XZ+ AMT Petrol Red
```

**Processing:**

**Row 1: `2022 Hyundai Creta SX(O) IVT Petrol White`**
- Year: `2022` (extracted from start)
- Make: `Hyundai` (detected in title)
- Model: `Creta` (after make)
- Variant: `SX(O)` (trim level)
- Transmission: `IVT` → `CVT` (conversion)
- Fuel: `Petrol` (detected)
- Color: `White` (detected)

**Row 2: `2021 Maruti Suzuki Swift VDI MT Diesel Blue`**
- Year: `2021`
- Make: `Maruti Suzuki` (multi-word make detected)
- Model: `Swift` (after make)
- Variant: `VDI` (trim level)
- Transmission: `MT` (already correct)
- Fuel: `Diesel` (detected)
- Color: `Blue` (detected)

**Row 3: `2023 Tata Nexon XZ+ AMT Petrol Red`**
- Year: `2023`
- Make: `Tata` → `Tata Motors` (alias resolution)
- Model: `Nexon` (after make)
- Variant: `XZ+` (trim level)
- Transmission: `AMT` (already correct)
- Fuel: `Petrol` (detected)
- Color: `Red` (detected)

**Output:**
```csv
Year,Make*,Model,Variant,Transmission,Fuel,Color
2022,Hyundai,Creta,SX(O),CVT,Petrol,White
2021,Maruti Suzuki,Swift,VDI,MT,Diesel,Blue
2023,Tata Motors,Nexon,XZ+,AMT,Petrol,Red
```

#### **Example 4: Make/Model Fuzzy Matching**

**Input:**
```
Make,Model
hyundai,creta
Maruthi suzuki,swift
tata,nexon
aston martin,dbx
force motors,gurkha
```

**Processing:**

**Row 1: `hyundai` → `creta`**
- Normalized: `hyundai` → `creta`
- Master match: `Hyundai` → `Creta` (exact match, confidence: 1.0)

**Row 2: `Maruthi suzuki` → `swift`**
- Normalized: `maruthisuzuki` → `swift`
- Master match: `Maruti Suzuki` → `Swift` (fuzzy match, confidence: 0.92)

**Row 3: `tata` → `nexon`**
- Normalized: `tata` → `nexon`
- Alias resolution: `tata` → `Tata Motors`
- Master match: `Tata Motors` → `Nexon` (exact match, confidence: 1.0)

**Row 4: `aston martin` → `dbx`**
- Normalized: `astonmartin` → `dbx`
- Master match: `Aston Martin` → `DBX` (fuzzy match, confidence: 0.88)

**Row 5: `force motors` → `gurkha`**
- Normalized: `forcemotors` → `gurkha`
- Master match: `Force Motors` → `Gurkha` (fuzzy match, confidence: 0.85)

**Output:**
```csv
Make*,Model
Hyundai,Creta
Maruti Suzuki,Swift
Tata Motors,Nexon
Aston Martin,DBX
Force Motors,Gurkha
```

---

## 4. API Endpoints

### Architecture Overview

```
┌─────────────────┐
│   Frontend      │
│  (Next.js UI)   │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  API Routes      │
│  (/api/*)       │
└────────┬────────┘
         │
    ┌────┴────┐
    ▼         ▼
┌────────┐  ┌──────────────┐
│Supabase│  │  OpenAI API  │
│Database│  │  (GPT-4o)    │
└────────┘  └──────────────┘
```

### Database Connection

**Environment Variables:**
```bash
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

**Connection Setup:**
```typescript
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);
```

### API Endpoints

#### **1. Profile Vendor Data**

**Endpoint:** `POST /api/profile/stream`

**Purpose:** Analyzes vendor spreadsheet structure and generates field mapping.

**Request:**
```json
{
  "rows": [
    ["Name", "Mobile", "Email", "Make", "Model"],
    ["John Doe", "9876543210", "john@email.com", "Hyundai", "Creta"],
    ...
  ],
  "vendor_guess": "olx"
}
```

**Response (Server-Sent Events):**
```json
{
  "step": "profiling",
  "progress": 50,
  "message": "Analyzing columns...",
  "data": {
    "vendor_guess": "olx",
    "header_row_index": 0,
    "columns": ["Name", "Mobile", "Email", "Make", "Model"],
    "field_map": {
      "first_name": "Name",
      "phone": "Mobile",
      "email": "Email",
      "make": "Make",
      "model": "Model"
    },
    "confidence": 0.95
  }
}
```

**Integration Example:**
```typescript
const response = await fetch('/api/profile/stream', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ rows: spreadsheetData })
});

// Handle Server-Sent Events
const reader = response.body.getReader();
const decoder = new TextDecoder();

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  
  const chunk = decoder.decode(value);
  const lines = chunk.split('\n');
  
  for (const line of lines) {
    if (line.startsWith('data: ')) {
      const data = JSON.parse(line.slice(6));
      console.log('Progress:', data.progress, data.message);
    }
  }
}
```

#### **2. Normalize Data**

**Endpoint:** `POST /api/normalize/stream`

**Purpose:** Normalizes vendor data to ContactPlus format using AI.

**Request:**
```json
{
  "rows": [
    {"Name": "John Doe", "Mobile": "9876543210", "Email": "john@email.com", "Make": "Hyundai", "Model": "Creta"},
    ...
  ],
  "field_map": {
    "first_name": "Name",
    "phone": "Mobile",
    "email": "Email",
    "make": "Make",
    "model": "Model"
  },
  "target_headers": ["First Name*", "Mobile Number*", "Email ID", "Make*", "Model"]
}
```

**Response (Server-Sent Events):**
```json
{
  "step": "processing",
  "progress": 100,
  "data": {
    "normalized_data": [
      {
        "First Name*": "John",
        "Last Name": "Doe",
        "Mobile Number* (10 numerical)": "9876543210",
        "Email ID": "john@email.com",
        "Make*": "Hyundai",
        "Model": "Creta",
        "_confidence_overall": 0.9,
        "_reasons": []
      }
    ],
    "total_rows": 100,
    "ready_rows": 95,
    "review_rows": 5,
    "success_rate": 95.0
  }
}
```

#### **3. Resolve Make/Model (REMOVED - Now Uses Master Data Comparison)**

**⚠️ This endpoint has been removed and replaced with `/api/compare-master-data`**

**Previous Endpoint:** `POST /api/resolve-make-model` (now deleted)

**Replacement:** The functionality is now handled by `/api/compare-master-data` which uses the Excel master data file instead of Supabase.

**Why it was removed:**
- It was redundant - duplicated functionality of the Excel-based master data comparison
- The Excel file (`vehicle_master_data.xlsx`) is the single source of truth
- Removes dependency on Supabase `normalized_make_model` table
- Simplifies the codebase

**Current Implementation:**
- Export functions now call `/api/compare-master-data` directly
- Uses the same Excel master data file as the main comparison system
- Maintains the same interface and behavior

#### **4. Compare with Master Data**

**Endpoint:** `POST /api/compare-master-data`

**Purpose:** Compares normalized data with master vehicle database and resolves canonical names.

**Request:**
```json
{
  "normalized_data": [
    {
      "Make*": "Hyundai",
      "Model": "Creta"
    }
  ]
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "normalized_data": [
      {
        "Make*": "Hyundai",
        "Model": "Creta"
      }
    ],
    "comparison_stats": {
      "total_rows": 100,
      "make_matches": 95,
      "model_matches": 90,
      "no_matches": 5,
      "average_confidence": 0.95
    },
    "detailed_results": [
      {
        "row_index": 0,
        "original_make": "hyundai",
        "original_model": "creta",
        "normalized_make": "Hyundai",
        "normalized_model": "Creta",
        "make_confidence": 1.0,
        "model_confidence": 1.0,
        "row_color": "green"
      }
    ]
  }
}
```

### Supabase API Endpoints Used

The application uses the following Supabase REST API endpoints. Here are all the actual API calls:

#### **⚠️ IMPORTANT: Two Separate Master Data Systems**

The application has **TWO different systems** for make/model resolution:

1. **Master Data Comparison (PRIMARY)** - Uses local Excel file `vehicle_master_data.xlsx`
   - Used by: `/api/compare-master-data` endpoint
   - This is the **main** master data comparison system
   - Loads from Excel file on server startup
   - **NO Supabase calls** - completely local

2. **Resolve Make/Model (OPTIONAL/LEGACY)** - Uses Supabase `normalized_make_model` table
   - Used by: `/api/resolve-make-model` endpoint
   - This is a **separate optional lookup service**
   - May be used in some export flows
   - **Uses Supabase** - fetches from database

---

#### **1. Master Data Comparison (PRIMARY - Uses Excel File)**


**File:** `vehicle_master_data.xlsx` (local file in project root)

**Endpoint:** `POST /api/compare-master-data`

**How It Works:**
1. **Loads Excel file** on server startup (`src/lib/vehicle-master-processor.ts`)
2. **Parses all rows** into memory (make, model, variant)
3. **Builds indexes** for fast lookup
4. **Uses fuzzy matching** (Levenshtein distance) to find closest matches
5. **Compares** normalized vendor data against Excel master data

**No Supabase API calls** - all processing is done locally with the Excel file.

**Used in:** 
- `src/app/api/compare-master-data/route.ts`
- `src/lib/vehicle-master-processor.ts` (loads Excel file)

**Example:**
```typescript
// Input from vendor: "tata" + "nexon"
// System loads vehicle_master_data.xlsx
// Finds match: "Tata Motors" + "Nexon"
// Output: {Make*: "Tata Motors", Model: "Nexon"}
```

---


#### **2. Gmail OAuth Tokens**

**Table:** `gmail_tokens`

**Schema:**
```sql
CREATE TABLE gmail_tokens (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id),
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TIMESTAMP NOT NULL,
  scope TEXT,
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(user_id)
);
```

**Operation 1: Read Token (GET)**
```typescript
// Supabase Client API (used in gmailOAuthService.ts line 72-76)
const { data: tokenRecord, error } = await supabase
  .from('gmail_tokens')
  .select('*')
  .eq('user_id', user.id)
  .maybeSingle();
```

**REST API Equivalent:**
```
GET {SUPABASE_URL}/rest/v1/gmail_tokens?user_id=eq.{user_id}&select=*
```

**Headers:**
```
apikey: {SUPABASE_ANON_KEY}
Authorization: Bearer {SUPABASE_ANON_KEY}
```

**Response:**
```json
{
  "id": 1,
  "user_id": "uuid-here",
  "access_token": "ya29.a0...",
  "refresh_token": "1//0g...",
  "expires_at": "2024-01-01T12:00:00Z",
  "scope": "https://www.googleapis.com/auth/gmail.readonly",
  "updated_at": "2024-01-01T10:00:00Z"
}
```

---

**Operation 2: Save/Update Token (UPSERT)**
```typescript
// Supabase Client API (used in gmailOAuthService.ts line 226-229)
const { data, error } = await supabase
  .from('gmail_tokens')
  .upsert(tokenRecord, { onConflict: 'user_id' })
  .select();
```

**REST API Equivalent:**
```
POST {SUPABASE_URL}/rest/v1/gmail_tokens
Content-Type: application/json
Prefer: resolution=merge-duplicates
apikey: {SUPABASE_ANON_KEY}
Authorization: Bearer {SUPABASE_ANON_KEY}

{
  "user_id": "uuid-here",
  "access_token": "ya29.a0...",
  "refresh_token": "1//0g...",
  "expires_at": "2024-01-01T12:00:00Z",
  "scope": "https://www.googleapis.com/auth/gmail.readonly",
  "updated_at": "2024-01-01T10:00:00Z"
}
```

**Response:**
```json
[
  {
    "id": 1,
    "user_id": "uuid-here",
    "access_token": "ya29.a0...",
    "refresh_token": "1//0g...",
    "expires_at": "2024-01-01T12:00:00Z",
    "scope": "https://www.googleapis.com/auth/gmail.readonly",
    "updated_at": "2024-01-01T10:00:00Z"
  }
]
```

---

**Operation 3: Delete Token (DELETE)**
```typescript
// Supabase Client API (used in gmailOAuthService.ts line 301)
await supabase
  .from('gmail_tokens')
  .delete()
  .eq('user_id', user.id);
```

**REST API Equivalent:**
```
DELETE {SUPABASE_URL}/rest/v1/gmail_tokens?user_id=eq.{user_id}
```

**Headers:**
```
apikey: {SUPABASE_ANON_KEY}
Authorization: Bearer {SUPABASE_ANON_KEY}
```

**Response:** `204 No Content` (success) or error

---

#### **3. Allowed Senders (Gmail Integration)**

**Table:** `allowed_senders`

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

**Operation 1: Get All Allowed Senders (GET)**
```typescript
// Supabase Client API (used in allowedSendersService.ts line 23-27)
const { data, error } = await supabase
  .from('allowed_senders')
  .select('*')
  .eq('user_id', user.id)
  .order('label', { ascending: true });
```

**REST API Equivalent:**
```
GET {SUPABASE_URL}/rest/v1/allowed_senders?user_id=eq.{user_id}&select=*&order=label.asc
```

**Headers:**
```
apikey: {SUPABASE_ANON_KEY}
Authorization: Bearer {SUPABASE_ANON_KEY}
```

**Response:**
```json
[
  {
    "id": "uuid-1",
    "user_id": "uuid-here",
    "label": "OLX",
    "email": "noreply@olx.in",
    "created_at": "2024-01-01T10:00:00Z",
    "updated_at": "2024-01-01T10:00:00Z"
  },
  ...
]
```

---

**Operation 2: Add Allowed Sender (INSERT)**
```typescript
// Supabase Client API (used in allowedSendersService.ts line 51-57)
const { error } = await supabase
  .from('allowed_senders')
  .insert({
    user_id: user.id,
    label: label.trim(),
    email: normalizedEmail
  });
```

**REST API Equivalent:**
```
POST {SUPABASE_URL}/rest/v1/allowed_senders
Content-Type: application/json
apikey: {SUPABASE_ANON_KEY}
Authorization: Bearer {SUPABASE_ANON_KEY}

{
  "user_id": "uuid-here",
  "label": "OLX",
  "email": "noreply@olx.in"
}
```

**Response:** `201 Created` with inserted record

---

**Operation 3: Update Allowed Sender (UPDATE)**
```typescript
// Supabase Client API (used in allowedSendersService.ts line 107-114)
const { error } = await supabase
  .from('allowed_senders')
  .update({
    label: label.trim(),
    email: normalizedEmail
  })
  .eq('id', id)
  .eq('user_id', user.id);
```

**REST API Equivalent:**
```
PATCH {SUPABASE_URL}/rest/v1/allowed_senders?id=eq.{id}&user_id=eq.{user_id}
Content-Type: application/json
apikey: {SUPABASE_ANON_KEY}
Authorization: Bearer {SUPABASE_ANON_KEY}

{
  "label": "OLX Updated",
  "email": "noreply@olx.in"
}
```

**Response:** `204 No Content` (success) or error

---

**Operation 4: Delete Allowed Sender (DELETE)**
```typescript
// Supabase Client API (used in allowedSendersService.ts line 79-83)
const { error } = await supabase
  .from('allowed_senders')
  .delete()
  .eq('id', id)
  .eq('user_id', user.id);
```

**REST API Equivalent:**
```
DELETE {SUPABASE_URL}/rest/v1/allowed_senders?id=eq.{id}&user_id=eq.{user_id}
```

**Headers:**
```
apikey: {SUPABASE_ANON_KEY}
Authorization: Bearer {SUPABASE_ANON_KEY}
```

**Response:** `204 No Content` (success) or error

---

#### **4. Master Data Comparison**

**Important:** Master data comparison uses a **local Excel file** (`vehicle_master_data.xlsx`), **NOT Supabase**.

**File Location:** `vehicle_master_data.xlsx` (project root)

**File Structure:**
- Column: `Make*` or `make`
- Column: `Model Name*` or `model`
- Column: `Variant*` or `variant` (optional)

**Used in:** `src/lib/vehicle-master-processor.ts` (line 48-139)

**How It Works:**
1. Loads Excel file from disk on startup
2. Parses all rows into memory
3. Builds indexes for fast lookup
4. Uses fuzzy matching (Levenshtein distance) to find closest make/model matches

**No Supabase API calls** - all processing is done locally with the Excel file.

---

### Connecting to Your Own Database

To replace Supabase with your own database, you need to implement these endpoints:

**Option 1: Replace with PostgreSQL/MySQL Direct Connection**

```typescript
// lib/your-database-client.ts
import { Pool } from 'pg';

const pool = new Pool({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

export const db = {
  query: (text: string, params?: any[]) => pool.query(text, params),
};
```

**Replace Supabase calls in `resolve-make-model/route.ts`:**
```typescript
// OLD (Supabase REST API):
const makeUrl = new URL(`${SUPABASE_URL}/rest/v1/normalized_make_model`);
makeUrl.searchParams.set('select', 'normalized_make,make');
const makeResp = await fetch(makeUrl.toString(), { headers: {...} });
const makeRows = await makeResp.json();

// NEW (Direct Database):
const makeRows = await db.query(
  'SELECT normalized_make, make FROM normalized_make_model LIMIT 100000'
);
```

**Replace Supabase calls in `gmailOAuthService.ts`:**
```typescript
// OLD (Supabase Client):
const { data: tokenRecord } = await supabase
  .from('gmail_tokens')
  .select('*')
  .eq('user_id', user.id)
  .maybeSingle();

// NEW (Direct Database):
const result = await db.query(
  'SELECT * FROM gmail_tokens WHERE user_id = $1 LIMIT 1',
  [user.id]
);
const tokenRecord = result.rows[0] || null;
```

---

**Option 2: Use REST API Wrapper**

If you have an existing REST API, create wrapper functions:

```typescript
// lib/api-client.ts
class YourAPIClient {
  private baseUrl: string;
  private apiKey: string;

  constructor() {
    this.baseUrl = process.env.YOUR_API_BASE_URL!;
    this.apiKey = process.env.YOUR_API_KEY!;
  }

  // Replace: GET /rest/v1/normalized_make_model?select=normalized_make,make
  async getVehicleMakes(): Promise<Array<{normalized_make: string, make: string}>> {
    const response = await fetch(`${this.baseUrl}/api/vehicles/makes`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      }
    });
    return response.json();
  }

  // Replace: GET /rest/v1/normalized_make_model?select=model_id,model,normalized_model
  async getVehicleModels(): Promise<Array<{model_id: number, model: string, normalized_model: string}>> {
    const response = await fetch(`${this.baseUrl}/api/vehicles/models`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      }
    });
    return response.json();
  }

  // Replace: GET /rest/v1/gmail_tokens?user_id=eq.{user_id}
  async getGmailToken(userId: string): Promise<any> {
    const response = await fetch(`${this.baseUrl}/api/gmail/tokens/${userId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      }
    });
    return response.json();
  }

  // Replace: POST /rest/v1/gmail_tokens (upsert)
  async saveGmailToken(tokenData: any): Promise<any> {
    const response = await fetch(`${this.baseUrl}/api/gmail/tokens`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(tokenData)
    });
    return response.json();
  }

  // Replace: DELETE /rest/v1/gmail_tokens?user_id=eq.{user_id}
  async deleteGmailToken(userId: string): Promise<void> {
    await fetch(`${this.baseUrl}/api/gmail/tokens/${userId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });
  }

  // Replace: GET /rest/v1/allowed_senders?user_id=eq.{user_id}
  async getAllowedSenders(userId: string): Promise<any[]> {
    const response = await fetch(`${this.baseUrl}/api/gmail/allowed-senders/${userId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      }
    });
    return response.json();
  }

  // Replace: POST /rest/v1/allowed_senders
  async addAllowedSender(senderData: any): Promise<any> {
    const response = await fetch(`${this.baseUrl}/api/gmail/allowed-senders`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(senderData)
    });
    return response.json();
  }

  // Replace: PATCH /rest/v1/allowed_senders?id=eq.{id}
  async updateAllowedSender(id: string, senderData: any): Promise<any> {
    const response = await fetch(`${this.baseUrl}/api/gmail/allowed-senders/${id}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(senderData)
    });
    return response.json();
  }

  // Replace: DELETE /rest/v1/allowed_senders?id=eq.{id}
  async deleteAllowedSender(id: string): Promise<void> {
    await fetch(`${this.baseUrl}/api/gmail/allowed-senders/${id}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });
  }
}

export const apiClient = new YourAPIClient();
```

**Update code to use wrapper:**
```typescript
// In resolve-make-model/route.ts
const makeRows = await apiClient.getVehicleMakes();
const modelRows = await apiClient.getVehicleModels();

// In gmailOAuthService.ts
const tokenRecord = await apiClient.getGmailToken(user.id);
await apiClient.saveGmailToken(tokenRecord);
await apiClient.deleteGmailToken(user.id);

// In allowedSendersService.ts
const senders = await apiClient.getAllowedSenders(user.id);
await apiClient.addAllowedSender({ user_id: user.id, label, email });
await apiClient.updateAllowedSender(id, { label, email });
await apiClient.deleteAllowedSender(id);
```

### Sending Data to Your Database

```typescript
// app/api/save-normalized-data/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/your-database-client';

export async function POST(req: NextRequest) {
  try {
    const { normalized_data } = await req.json();

    await db.query(
      `INSERT INTO normalized_leads 
       (first_name, mobile, email, make, model) 
       VALUES ($1, $2, $3, $4, $5)`,
      [
        row['First Name*'],
        row['Mobile Number* (10 numerical)'],
        row['Email ID'],
        row['Make*'],
        row['Model']
      ]
    );

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
```

---

## 5. User Flow

### Basic Mode (Recommended)

**Step 1: Upload File**
- User navigates to application
- Drags and drops CSV/XLSX file or clicks to browse
- Selects data source (Auto-detect, OLX, CarTrade, etc.)
- File is uploaded and validated

**Step 2: Automatic Processing**
- System automatically:
  1. **Profiles the file**: Detects vendor type, finds header row, maps fields
  2. **Normalizes data**: Cleans and standardizes all fields
  3. **Validates data**: Checks for errors and issues
  4. **Compares with master data**: Resolves make/model names
  5. **Downloads result**: Auto-downloads ready-to-import Excel file

**Step 3: Upload to ContactPlus**
- User downloads the processed file
- Uploads directly to ContactPlus system
- Done! ✅

**Total Time: 2-5 minutes** (vs. 3-4 hours manually)

### Advanced Mode (For Power Users)

**Step 1: Upload File**
- Same as Basic Mode
- User can review file preview before proceeding

**Step 2: Analysis Dashboard**
- **File Analysis Display:**
  - Detected vendor type with confidence score
  - Field mapping visualization (vendor column → ContactPlus field)
  - Sample data preview
  - Header row detection
  - Confidence indicators for each mapping
   
- **User Actions:**
  - Review field mappings
  - Adjust mappings if needed (optional)
  - Continue to processing

**Step 3: Processing Configuration**
- **Processing Options:**
  - Batch size selection
  - Processing mode (fast vs. thorough)
  - Deduplication settings
     
- **User Actions:**
  - Configure processing settings
  - Start normalization process
  - Monitor progress in real-time

**Step 4: Results Review**
- **Results Dashboard:**
  - Total rows processed
  - Ready-to-import rows (green)
  - Needs-review rows (yellow/red)
  - Issue categorization
   
- **User Actions:**
  - Review issues
  - Download ready-to-import data
  - Download review data for manual fixes
  - Export detailed validation report

**Step 5: Export**
- **Export Options:**
  - Download ready-to-import Excel (XLSX)
  - Download all normalized data (XLSX)
  - Download JSONL format (for API integration)
  - Download validation report (CSV)
   
- **User Actions:**
  - Select export format
  - Download files
  - Start over with new file

**Total Time: 5-10 minutes** (with full review)

### Visual Flow Diagram

```
┌─────────────┐
│ Upload File │
└──────┬──────┘
       │
       ▼
┌─────────────────┐
│ Vendor Detection│
│ & Field Mapping │
└──────┬──────────┘
       │
       ▼
┌─────────────────┐
│ Data Normalization│
│ (AI Processing)  │
└──────┬──────────┘
       │
       ▼
┌─────────────────┐
│ Master Data     │
│ Comparison      │
└──────┬──────────┘
       │
       ▼
┌─────────────────┐
│ Validation &    │
│ Issue Detection │
└──────┬──────────┘
       │
       ▼
┌─────────────────┐
│ Export Ready    │
│ Excel File      │
└─────────────────┘
```

### Supported File Types

- **CSV**: Comma-separated values
- **XLSX**: Excel files (2007+)
- **XLS**: Excel files (legacy)

### File Requirements

- Maximum file size: 50MB
- Recommended: < 10,000 rows for best performance
- Headers should be visible (no hidden rows/filters)
- Remove passwords or macros before upload

---

## Conclusion

**AI Lead Normalizer** transforms the tedious, error-prone process of cleaning vendor lead data into a fast, automated, and accurate workflow. By leveraging AI and intelligent pattern recognition, it reduces processing time by **97-99%** while improving data quality and consistency.

**Key Benefits:**
- ⚡ **Speed**: Process files in minutes, not hours
- ✅ **Accuracy**: AI-powered validation ensures data quality
- 🔄 **Consistency**: Standardized output format
- 💰 **Cost-Effective**: Reduces manual labor costs
- 🎯 **User-Friendly**: Simple automated process

**Perfect For:**
- Sales teams processing vendor leads
- Data operations teams cleaning exports
- CRM administrators preparing imports
- Anyone dealing with inconsistent vendor data formats
