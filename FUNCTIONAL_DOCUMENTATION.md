# Functional Documentation - Lead Normalizer System

## Overview
This document describes the complete data processing pipeline, including all formulas, regex patterns, functions, and transformations applied at each phase. This enables developers to understand and implement the system.

---

## Phase 1: File Upload & Preflight

### Purpose
Validate and prepare uploaded files (CSV/XLSX) for processing.

### Input
- File: CSV or XLSX file
- Max size: 50MB
- Max rows: 200,000

### Processing Steps

#### 1.1 File Type Detection
```typescript
// Function: preflightFile()
// Location: src/lib/file-processor.ts

// File extension detection
const ext = filename.toLowerCase().endsWith('.csv') ? '.csv' : 
            filename.toLowerCase().endsWith('.xlsx') ? '.xlsx' : 
            filename.toLowerCase().endsWith('.xls') ? '.xls' : '';
```

**Output**: File extension (`.csv`, `.xlsx`, `.xls`)

#### 1.2 Size Validation
```typescript
// Check file size
if (content.byteLength > 50 * 1024 * 1024) {
  return { ok: false, error: "File too large" };
}
```

**Output**: Pass/Fail with error message

#### 1.3 Row Count Estimation
```typescript
// For CSV: Count newlines
const text = new TextDecoder('utf-8').decode(content.slice(0, 1024 * 1024));
estimatedRows = (text.match(/\n/g) || []).length;

// For Excel: Read range
const workbook = XLSX.read(content, { type: 'array' });
const worksheet = workbook.Sheets[workbook.SheetNames[0]];
const range = XLSX.utils.decode_range(worksheet['!ref']);
estimatedRows = range.e.r + 1;
```

**Output**: Estimated row count

#### 1.4 Sheet Detection (Excel only)
```typescript
// Function: detectBestSheet()
// Location: src/lib/file-processor.ts

const anchors = ["phone", "mobile", "contact", "email", "make", "model", "variant", "title"];
let bestScore = 0;
let bestSheet = workbook.SheetNames[0];

for (const sheetName of workbook.SheetNames) {
  const worksheet = workbook.Sheets[sheetName];
  const data = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
  
  let score = 0;
  for (let r = 0; r < Math.min(data.length, 5); r++) {
    const vals = data[r].map(x => String(x).toLowerCase());
    for (const v of vals) {
      score += anchors.filter(a => v.includes(a)).length;
    }
  }
  
  if (score > bestScore) {
    bestScore = score;
    bestSheet = sheetName;
  }
}
```

**Output**: Best sheet name and score

#### 1.5 File Reading
```typescript
// CSV Reading
const text = new TextDecoder('utf-8').decode(content);
const result = Papa.parse(text, {
  header: false,
  skipEmptyLines: true,
  preview: 50, // First 50 rows for preview
});

// Excel Reading
const workbook = XLSX.read(content, { type: 'array' });
const worksheet = workbook.Sheets[sheetName];
const data = XLSX.utils.sheet_to_json(worksheet, { 
  header: 1, 
  defval: '',
  preview: 50 
});
```

**Output**: 2D array of preview data (first 50 rows)

---

## Phase 2: Profile Detection (Column Mapping)

### Purpose
Detect header row and map vendor columns to canonical fields.

### Input
- Preview data: `any[][]` (first 50 rows)

### Processing Steps

#### 2.1 Header Row Detection
```typescript
// Function: detectBestSheetAndHeader()
// Location: src/lib/smart-profiler.ts

const anchors = ["phone", "mobile", "contact", "email", "make", "model", "variant", "title"];
let bestHeaderRow = 0;
let bestScore = 0;

for (let i = 0; i < Math.min(previewData.length, 15); i++) {
  const row = previewData[i];
  const rowVals = row.map(x => String(x).toLowerCase());
  const nonEmpty = rowVals.filter(v => v.trim());
  
  let score = 0;
  for (const val of nonEmpty) {
    score += anchors.filter(a => val.includes(a)).length;
  }
  
  // Check if next row looks like data
  if (i + 1 < previewData.length) {
    const nextRow = previewData[i + 1];
    const dataIndicators = nextRow.filter(x => 
      /\d{10}/.test(String(x)) || // Phone numbers
      /@/.test(String(x)) || // Emails
      /^\d{6}$/.test(String(x).trim()) // Pincodes
    ).length;
    score += dataIndicators * 0.5;
  }
  
  if (nonEmpty.length >= 3 && score > bestScore) {
    bestScore = score;
    bestHeaderRow = i;
  }
}
```

**Output**: Header row index (0-based)

#### 2.2 Column Name Sanitization
```typescript
// Function: buildUniqueColumns()
// Location: src/lib/profile-utils.ts

export function buildUniqueColumns(headerRow: Array<unknown>): ColumnBuildResult {
  const aliasMap = new Map<string, string>();
  const seen = new Map<string, number>();
  const columns = headerRow.map((cell, idx) => {
    const original = sanitizeText(cell);
    const fallbackName = `Column_${idx + 1}`;
    const base = original || fallbackName;
    const key = base.toLowerCase();
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    const uniqueName = count === 0 ? base : `${base}_${count + 1}`;
    
    // Build alias map
    if (original) {
      aliasMap.set(original, uniqueName);
      aliasMap.set(original.toLowerCase(), uniqueName);
    }
    aliasMap.set(base, uniqueName);
    aliasMap.set(key, uniqueName);
    return uniqueName;
  });
  
  return { columns, aliasMap };
}

// Text sanitization
function sanitizeText(input: unknown): string {
  if (input === null || input === undefined) return "";
  if (typeof input === 'number' && Number.isNaN(input)) return "";
  
  let t = String(input);
  t = t.replace(/\u00a0/g, " "); // nbsp
  t = t.replace(/[\u200B-\u200D\uFEFF]/g, ""); // zero-width
  t = t.replace(/[\n\r]/g, " ");
  t = t.trim();
  
  return t;
}
```

**Output**: Unique column names array and alias map

#### 2.3 Semantic Column Scoring

##### Phone Number Detection
```typescript
// Function: phoneScore()
// Location: src/lib/smart-profiler.ts

const phoneScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = /(mobile|mob|phone|cell|contact)/.test(h) ? 0.2 : 0;
  let hit = 0, valid = 0, fake = 0;
  
  for (const v of vals.slice(0, 3)) {
    const digits = v.replace(/\D/g, ''); // Remove non-digits
    if (digits.length >= 10) hit++;
    if (/^\d{10}$/.test(digits) && /^[6-9]/.test(digits)) valid++;
    if (/^(?:0{10}|1{10}|2{10}|1234567890)$/.test(digits)) fake++;
  }
  
  return s + hit * 0.2 + valid * 0.5 - fake * 0.5;
};
```

**Regex Patterns**:
- Phone detection: `/\d{10}/` - 10 consecutive digits
- Valid Indian mobile: `/^[6-9]\d{9}$/` - Starts with 6-9, 10 digits total
- Fake pattern: `/^(?:0{10}|1{10}|2{10}|1234567890)$/` - Reject obvious fake numbers

**Output**: Score (0-1) indicating likelihood this column contains phone numbers

##### Email Detection
```typescript
// Function: emailScore()
const emailScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = /(email|mail)/.test(h) ? 0.2 : 0;
  let ok = 0;
  
  for (const v of vals.slice(0, 3)) {
    if (/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(v)) ok++;
  }
  
  return s + ok * 0.5;
};
```

**Regex Pattern**: `/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/` - Basic email format

**Output**: Score (0-1) indicating likelihood this column contains emails

##### Name Detection
```typescript
// Function: nameScore()
const nameScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = 0;
  
  // Enhanced buyer/lead name patterns
  const buyerPatterns = [
    'name', 'customer', 'person', 'contact', 'buyer', 'lead', 'client', 
    'full name', 'customer name', 'lead name', 'buyer name', 'client name',
    'contact person', 'contact name', 'prospect', 'enquirer'
  ];
  
  for (const pattern of buyerPatterns) {
    if (h.includes(pattern)) {
      s += 0.3;
      break;
    }
  }
  
  let valid = 0;
  for (const v of vals.slice(0, 3)) {
    const lower = v.toLowerCase();
    const isBuyerName = 
      /[a-zA-Z]/.test(v) && // Must contain letters
      !/^\d+$/.test(v.trim()) && // Not just numbers
      !/\b[A-Z0-9]{2,}\b/.test(v) && // Not codes or IDs
      !/\.com|www|http|company|dealer|source|lead|campaign|portal|website/.test(lower) && // Not company/website
      !/car|vehicle|auto|motor|bike|scooter|truck|bus/.test(lower) && // Not vehicle related
      (v.includes(' ') || (v.length >= 3 && v.length <= 50)); // Should look like a name
    
    if (isBuyerName) {
      valid++;
    }
  }
  
  return s + valid * 0.4;
};
```

**Regex Patterns**:
- Company indicators: `/\.com|www|http|company|dealer|source|lead|campaign|portal|website/`
- Vehicle terms: `/car|vehicle|auto|motor|bike|scooter|truck|bus/`
- Code pattern: `/\b[A-Z0-9]{2,}\b/` - Reject codes like "AB12"

**Output**: Score (0-1) indicating likelihood this column contains buyer names

##### Vehicle Title Detection
```typescript
// Function: titleScore()
const titleScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = 0;
  
  const titlePatterns = [
    'title', 'inventory', 'vehicle', 'car', 'description', 'details',
    'vehicle title', 'car title', 'inventory title', 'vehicle details'
  ];
  
  for (const pattern of titlePatterns) {
    if (h.includes(pattern)) {
      s += 0.3;
      break;
    }
  }
  
  let composite = 0;
  for (const v of vals.slice(0, 3)) {
    const lower = v.toLowerCase();
    
    const isCompositeTitle = 
      /\d{4}/.test(v) && // Contains year (4 digits)
      Array.from(CAR_MAKES).some(make => lower.includes(make)) && // Contains known make
      v.length > 15 && // Reasonable length
      (lower.includes('model') || lower.includes('variant') || 
       /(sx|vx|zx|ex|lx|base|premium|top|sport|elegance|comfortline|highline|trendline)/i.test(v) ||
       /(petrol|diesel|cng|electric|hybrid|manual|automatic|cvt|amt|dct|dsg|imt|ivt)/i.test(v));
    
    if (isCompositeTitle) {
      composite++;
    }
  }
  
  return s + composite * 0.5;
};
```

**Regex Patterns**:
- Year detection: `/\d{4}/` - 4-digit year
- Variant patterns: `/(sx|vx|zx|ex|lx|base|premium|top|sport|elegance|comfortline|highline|trendline)/i`
- Fuel/transmission: `/(petrol|diesel|cng|electric|hybrid|manual|automatic|cvt|amt|dct|dsg|imt|ivt)/i`

**Output**: Score (0-1) indicating likelihood this column contains composite vehicle titles

#### 2.4 Field Mapping
```typescript
// Function: buildSemanticFieldMap()
// Location: src/lib/smart-profiler.ts

function buildSemanticFieldMap(columns: string[], sampleData: string[][]): Record<string, string> {
  const fieldMap: Record<string, string> = {};
  
  // Transpose sample data for easier column access
  const columnSamples = columns.map((_, colIndex) => 
    sampleData.map(row => row[colIndex] || '').filter(val => val.trim())
  );
  
  // Score each canonical field
  for (const [canonicalField, scorer] of Object.entries(SCORERS)) {
    const scores: ColumnScore[] = columns.map((column, index) => {
      const score = scorer(columnSamples[index], column);
      return { column, score, margin: 0, confidence: 'low' };
    });
    
    // Sort by score and calculate margins
    scores.sort((a, b) => b.score - a.score);
    if (scores.length > 1) {
      scores[0].margin = scores[0].score - scores[1].score;
    }
    
    // Set confidence levels
    scores.forEach(score => {
      if (score.score > 0.7) score.confidence = 'high';
      else if (score.score > 0.4) score.confidence = 'medium';
      else score.confidence = 'low';
    });
    
    // Map if score is high enough and margin is clear
    if (scores[0] && scores[0].score > 0.3 && scores[0].margin > 0.1) {
      fieldMap[canonicalField] = scores[0].column;
    }
  }
  
  return fieldMap;
}
```

**Output**: Field map object: `{ phone: "Mobile Number", email: "Email ID", make: "Make", ... }`

---

## Phase 3: Normalization

### Purpose
Transform vendor data rows into ContactPlus schema format.

### Input
- Rows: `Record<string, any>[]` (vendor data)
- Field map: `Record<string, string>` (column mappings)

### Processing Steps

#### 3.1 Deduplication
```typescript
// Function: Deduplication logic in normalize/route.ts

const toKey = (r: Record<string, any>) => {
  const f = (v: any) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const phoneCol = fieldMap.phone || 'phone';
  const emailCol = fieldMap.email || 'email';
  const makeCol = fieldMap.make || 'make';
  const modelCol = fieldMap.model || 'model';
  return [f(r[phoneCol]), f(r[emailCol]), f(r[makeCol]), f(r[modelCol])].join('|');
};

const seen = new Map<string, number>();
const uniqueRows: Record<string, any>[] = [];
const mapIndex: number[] = [];

for (const row of rows) {
  const key = toKey(row);
  if (!seen.has(key)) {
    seen.set(key, uniqueRows.length);
    mapIndex.push(uniqueRows.length);
    uniqueRows.push(row);
  } else {
    mapIndex.push(seen.get(key)!);
  }
}
```

**Output**: Unique rows array and mapping index

#### 3.2 Phone Number Normalization
```typescript
// Function: validatePhone()
// Location: src/lib/validation.ts

export function validatePhone(phone: string): string {
  if (!phone) return "";
  
  // Remove all non-digit characters
  const digits = phone.replace(/\D/g, '');
  
  // Handle +91 prefix
  if (digits.startsWith('91') && digits.length > 10) {
    return digits.slice(2);
  }
  
  // Keep only 10 digits
  if (digits.length === 10) {
    return digits;
  } else if (digits.length > 10) {
    return digits.slice(-10); // Take last 10 digits
  } else {
    return ""; // Invalid phone number
  }
}
```

**Regex Pattern**: `/\D/g` - Remove all non-digits

**Output**: Normalized 10-digit phone number or empty string

#### 3.3 Email Normalization
```typescript
// Function: normalizeEmailAddress()
// Location: src/lib/validation.ts

function normalizeEmailAddress(email: string): string {
  if (!email || typeof email !== 'string') {
    return "";
  }
  
  // Step 1: Basic cleaning
  let normalized = email.trim().toLowerCase();
  
  // Step 2: Remove all whitespace
  normalized = normalized.replace(/\s+/g, '');
  
  // Step 3: Fix missing @ symbol
  if (!normalized.includes('@')) {
    const commonDomains = ['gmail', 'yahoo', 'hotmail', 'outlook', 'rediffmail'];
    for (const domain of commonDomains) {
      const regex = new RegExp(`(\\w+)${domain}\\.`, 'i');
      if (regex.test(normalized)) {
        normalized = normalized.replace(regex, `$1@${domain}.`);
        break;
      }
    }
  }
  
  // Step 4: Fix double dots and extra dots
  normalized = normalized.replace(/\.{2,}/g, '.'); // Multiple dots → single dot
  normalized = normalized.replace(/\.@/g, '@'); // .@ → @
  normalized = normalized.replace(/@\./g, '@'); // @. → @
  
  // Step 5: Fix common domain typos
  const domainFixes: Array<[RegExp, string]> = [
    [/@gmail\.come(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.coma(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.comm(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.co(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.con(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.c0m(\s|$|[^a-z0-9])/gi, '@gmail.com$1'], // Zero instead of O
    [/@gmail\.c0(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmai1\.com(\s|$|[^a-z0-9])/gi, '@gmail.com$1'], // 1 instead of l
    // ... more patterns
  ];
  
  for (const [pattern, replacement] of domainFixes) {
    normalized = normalized.replace(pattern, replacement);
  }
  
  // Step 6: Fix generic TLD typos
  const tldFixes: Array<[RegExp, string]> = [
    [/\.come(\s|$|[^a-z0-9])/gi, '.com$1'],
    [/\.coma(\s|$|[^a-z0-9])/gi, '.com$1'],
    [/\.comm(\s|$|[^a-z0-9])/gi, '.com$1'],
    [/\.con(\s|$|[^a-z0-9])/gi, '.com$1'],
    [/\.c0m(\s|$|[^a-z0-9])/gi, '.com$1'],
    [/\.c0(\s|$|[^a-z0-9])/gi, '.com$1'],
    [/\.co(\s|$|[^a-z0-9.])/gi, '.com$1'], // But not .co.in
  ];
  
  for (const [pattern, replacement] of tldFixes) {
    normalized = normalized.replace(pattern, replacement);
  }
  
  // Step 7: Validate with email regex
  const emailPattern = /^[a-zA-Z0-9]([a-zA-Z0-9._-]*[a-zA-Z0-9])?@[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/;
  
  if (emailPattern.test(normalized)) {
    return normalized.trim();
  }
  
  return "";
}
```

**Regex Patterns**:
- Whitespace removal: `/\s+/g` - All whitespace
- Multiple dots: `/\.{2,}/g` - Two or more consecutive dots
- Domain typos: `/@gmail\.come/gi` - Common typos
- TLD typos: `/\.come(\s|$|[^a-z0-9])/gi` - TLD typos
- Email validation: `/^[a-zA-Z0-9]([a-zA-Z0-9._-]*[a-zA-Z0-9])?@[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/`

**Output**: Normalized email address or empty string

#### 3.4 Pincode Normalization
```typescript
// Function: validatePincode()
// Location: src/lib/validation.ts

export function validatePincode(pincode: string): string {
  if (!pincode) return "";
  
  // Remove non-digits
  const digits = pincode.replace(/\D/g, '');
  
  // Must be exactly 6 digits
  if (digits.length === 6) {
    return digits;
  }
  return "";
}
```

**Regex Pattern**: `/\D/g` - Remove all non-digits

**Output**: 6-digit pincode or empty string

#### 3.5 Make Name Canonicalization
```typescript
// Function: canonicalizeMakeName()
// Location: src/lib/make-aliases.ts

export function canonicalizeMakeName(value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const trimmed = String(value).trim();
  if (!trimmed) {
    return '';
  }
  
  const lower = trimmed.toLowerCase();
  return aliasMap.get(lower) ?? trimmed;
}
```

**Alias Map Examples**:
- `'tata'` → `'Tata Motors'`
- `'maruti'` → `'Maruti Suzuki'`
- `'vw'` → `'Volkswagen'`
- `'merc'` → `'Mercedes-Benz'`
- `'rr'` → `'Range Rover'`
- `'land rover'` → `'Land Rover'`

**Output**: Canonical make name

#### 3.6 Make Detection in Text
```typescript
// Function: matchMakeInText()
// Location: src/lib/make-aliases.ts

export function matchMakeInText(text: string | null | undefined): { canonical: string; start: number; end: number; pattern: string } | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  
  // First pass: Try strict boundary matching
  for (const entry of aliasEntries) {
    let searchIndex = 0;
    while (searchIndex < lower.length) {
      const idx = lower.indexOf(entry.pattern, searchIndex);
      if (idx === -1) {
        break;
      }
      if (matchesWithBoundaries(lower, idx, entry.pattern.length)) {
        return {
          canonical: entry.canonical,
          start: idx,
          end: idx + entry.pattern.length,
          pattern: entry.pattern,
        };
      }
      searchIndex = idx + 1;
    }
  }
  
  // Second pass: Try matching at start of string
  for (const entry of aliasEntries) {
    if (lower.startsWith(entry.pattern)) {
      const afterMatch = text.substring(entry.pattern.length);
      if (afterMatch.length === 0 || 
          /^[A-Z]/.test(afterMatch) || 
          /^\s/.test(afterMatch) ||
          /^[^a-z0-9]/.test(afterMatch)) {
        return {
          canonical: entry.canonical,
          start: 0,
          end: entry.pattern.length,
          pattern: entry.pattern,
        };
      }
    }
  }
  
  return null;
}

function matchesWithBoundaries(text: string, index: number, length: number): boolean {
  const before = index === 0 ? ' ' : text[index - 1];
  const afterIndex = index + length;
  const after = afterIndex >= text.length ? ' ' : text[afterIndex];
  return isBoundaryChar(before) && isBoundaryChar(after);
}

function isBoundaryChar(ch: string | undefined): boolean {
  if (!ch) return true;
  return !/[a-z0-9]/i.test(ch);
}
```

**Regex Patterns**:
- Boundary check: `/[a-z0-9]/i` - Alphanumeric character
- After match check: `/^[A-Z]/` - Starts with uppercase
- After match check: `/^\s/` - Starts with whitespace
- After match check: `/^[^a-z0-9]/` - Starts with non-alphanumeric

**Output**: Make match object with canonical name, start/end positions, and matched pattern

#### 3.7 Composite Title Splitting
```typescript
// Function: extractFromTitle()
// Location: src/lib/normalization.ts

export function extractFromTitle(title: string): Record<string, any> {
  if (!title) {
    return {};
  }
  
  const text = String(title);
  const low = text.toLowerCase();
  
  // Year extraction
  let year: number | null = null;
  const yearMatch = low.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
  if (yearMatch) {
    const y = parseInt(yearMatch[1]);
    if (y >= 1990 && y <= 2100) {
      year = y;
    }
  }
  
  // Fuel extraction
  let fuel: string | null = null;
  for (const f of ["petrol", "diesel", "cng", "electric", "hybrid"]) {
    if (low.includes(f)) {
      fuel = f.charAt(0).toUpperCase() + f.slice(1);
      break;
    }
  }
  
  // Transmission extraction
  const transMap: Record<string, string> = {
    "amt": "AMT", "at": "AT", "cvt": "CVT", "dct": "DCT", 
    "dsg": "DSG", "mt": "MT", "ivt": "CVT"
  };
  let transmission: string | null = null;
  for (const [k, v] of Object.entries(transMap)) {
    if (new RegExp(`\\b${k}\\b`).test(low)) {
      transmission = v;
      break;
    }
  }
  
  // Color extraction
  const colors = [
    "white", "black", "red", "blue", "silver", "grey", "gray", 
    "green", "yellow", "orange", "brown", "gold", "beige", "maroon"
  ];
  let color: string | null = null;
  for (const c of colors) {
    if (new RegExp(`\\b${c}\\b`).test(low)) {
      color = c.charAt(0).toUpperCase() + c.slice(1);
      break;
    }
  }
  
  // Make detection
  let make: string | null = null;
  const detected = matchMakeInText(text);
  if (detected) {
    make = detected.canonical;
  }
  
  // Model extraction (after removing make, year, fuel, transmission, color)
  let model: string | null = null;
  let cleaned = text;
  
  if (year) {
    cleaned = cleaned.replace(new RegExp(`\\b${year}\\b`), " ");
  }
  if (fuel) {
    cleaned = cleaned.replace(new RegExp(fuel, "gi"), " ");
  }
  for (const k of Object.keys(transMap)) {
    cleaned = cleaned.replace(new RegExp(`\\b${k}\\b`, "gi"), " ");
  }
  if (color) {
    cleaned = cleaned.replace(new RegExp(color, "gi"), " ");
  }
  
  // Tokenize and extract model
  const tokens = cleaned.split(/[^A-Za-z0-9+()\/.-]+/).filter(t => t);
  
  if (make && detected) {
    const afterMake = text.substring(detected.end).trim();
    if (afterMake) {
      let modelText = afterMake;
      // Remove fuel/transmission/color/year from remaining text
      if (fuel) {
        modelText = modelText.replace(new RegExp(fuel, "gi"), " ").trim();
      }
      for (const k of Object.keys(transMap)) {
        modelText = modelText.replace(new RegExp(`\\b${k}\\b`, "gi"), " ").trim();
      }
      if (color) {
        modelText = modelText.replace(new RegExp(color, "gi"), " ").trim();
      }
      if (year) {
        modelText = modelText.replace(new RegExp(`\\b${year}\\b`), " ").trim();
      }
      
      const afterTokens = modelText.split(/[^A-Za-z0-9+()\/.-]+/).filter(t => t);
      if (afterTokens.length > 0) {
        model = afterTokens[0];
        if (afterTokens.length > 1 && afterTokens[1].length <= 6) {
          model = `${model} ${afterTokens[1]}`.trim();
        }
      }
    }
  }
  
  return { make, model, fuel, transmission, color, year };
}
```

**Regex Patterns**:
- Year: `/\b(19\d{2}|20\d{2}|21\d{2})\b/` - 4-digit year (1900-2199)
- Transmission: `/\b(amt|at|cvt|dct|dsg|mt|ivt)\b/i` - Transmission types
- Color: `/\b(white|black|red|blue|silver|grey|gray|green|yellow|orange|brown|gold|beige|maroon)\b/i`
- Tokenization: `/[^A-Za-z0-9+()\/.-]+/` - Split on non-alphanumeric (except +, /, ., -, parentheses)

**Output**: Extracted vehicle attributes: `{ make, model, fuel, transmission, color, year }`

#### 3.8 Name Splitting
```typescript
// Function: Name splitting logic in normalization.ts

// If First Name* has 2+ words, move the last word to Last Name
const firstName = row["First Name*"];
const lastName = row["Last Name"];

if ((!lastName || String(lastName).trim() === "") && firstName && String(firstName).trim() !== "") {
  const firstNameWords = String(firstName).trim().split(/\s+/);
  
  if (firstNameWords.length >= 2) {
    const lastWord = firstNameWords[firstNameWords.length - 1];
    const remainingWords = firstNameWords.slice(0, -1);
    
    row["First Name*"] = remainingWords.join(" ");
    row["Last Name"] = lastWord;
  }
}
```

**Regex Pattern**: `/\s+/` - Split on whitespace

**Output**: Split first name and last name

#### 3.9 Fuel/Transmission Clamping
```typescript
// Function: clampEnum()
// Location: src/lib/validation.ts

export function clampEnum(value: string, allowed: readonly string[]): string {
  const val = (value || "").trim();
  return allowed.includes(val) ? val : "";
}

// Usage
const FUEL_TYPES = ["Petrol", "Diesel", "CNG", "Electric", "Hybrid"] as const;
const TRANSMISSION_TYPES = ["MT", "AMT", "AT", "CVT", "DCT", "DSG"] as const;

o["Fuel"] = clampEnum(getVal(row, fieldMap, "fuel"), FUEL_TYPES);
o["Transmission"] = clampEnum(getVal(row, fieldMap, "transmission"), TRANSMISSION_TYPES);
```

**Output**: Validated fuel/transmission value or empty string

---

## Phase 4: Master Data Comparison

### Purpose
Compare normalized make/model against master data and correct mismatches.

### Input
- Normalized rows: `NormalizedRow[]`
- Master data: Excel file `vehicle_master_data.xlsx`

### Processing Steps

#### 4.1 Master Data Loading
```typescript
// Function: loadMasterData()
// Location: src/lib/vehicle-master-processor.ts

private async loadMasterData(): Promise<void> {
  const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  const jsonData = XLSX.utils.sheet_to_json(worksheet);
  
  this.masterData = jsonData.map((row: any) => ({
    make: row['Make*'] || row['make'] || '',
    model: row['Model Name*'] || row['model'] || '',
    variant: row['Variant*'] || row['variant'] || ''
  })).filter(item => item.make && item.model);
  
  this.buildIndexes();
}
```

**Output**: Master data array: `[{ make: "Hyundai", model: "Creta" }, ...]`

#### 4.2 Make Matching
```typescript
// Function: findClosestMakeSync()
// Location: src/lib/vehicle-master-processor.ts

private findClosestMakeSync(inputMake: string): FuzzyMatchResult {
  const canonicalInputMake = canonicalizeMakeName(inputMake);
  const normalizedInput = this.normalizeModelForComparison(canonicalInputMake);
  
  // Check exact match
  const existingMake = this.masterData.find(item => 
    this.normalizeModelForComparison(item.make) === normalizedInput
  );
  
  if (existingMake) {
    return { 
      original: inputMake, 
      matched: existingMake.make, 
      confidence: 1.0, 
      method: 'exact_normalized' 
    };
  }
  
  // Fuzzy match using Levenshtein distance
  let bestMatch: string | null = null;
  let bestScore = 0;
  
  for (const item of this.masterData) {
    const normalizedMaster = this.normalizeModelForComparison(item.make);
    if (!normalizedMaster) continue;
    const score = this.calculateSimilarity(normalizedInput, normalizedMaster);
    if (score > bestScore) {
      bestScore = score;
      bestMatch = item.make;
    }
  }
  
  if (bestMatch && bestScore >= 0.8) {
    return {
      original: inputMake,
      matched: bestMatch,
      confidence: bestScore,
      method: 'fuzzy_match'
    };
  }
  
  return { 
    original: inputMake, 
    matched: canonicalInputMake,
    confidence: 1.0, 
    method: 'canonicalized_alias' 
  };
}

private normalizeModelForComparison(model: string): string {
  return model
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '') // Remove spaces, special characters
    .trim();
}

private calculateSimilarity(str1: string, str2: string): number {
  const longer = str1.length > str2.length ? str1 : str2;
  const shorter = str1.length > str2.length ? str2 : str1;
  
  if (longer.length === 0) return 1.0;
  
  const distance = this.levenshteinDistance(longer, shorter);
  return (longer.length - distance) / longer.length;
}

private levenshteinDistance(str1: string, str2: string): number {
  const matrix = Array(str2.length + 1).fill(null).map(() => Array(str1.length + 1).fill(null));
  
  for (let i = 0; i <= str1.length; i++) matrix[0][i] = i;
  for (let j = 0; j <= str2.length; j++) matrix[j][0] = j;
  
  for (let j = 1; j <= str2.length; j++) {
    for (let i = 1; i <= str1.length; i++) {
      const indicator = str1[i - 1] === str2[j - 1] ? 0 : 1;
      matrix[j][i] = Math.min(
        matrix[j][i - 1] + 1,     // deletion
        matrix[j - 1][i] + 1,     // insertion
        matrix[j - 1][i - 1] + indicator // substitution
      );
    }
  }
  
  return matrix[str2.length][str1.length];
}
```

**Normalization Regex**: `/[^a-z0-9]/g` - Remove all non-alphanumeric characters

**Output**: Match result: `{ original, matched, confidence, method }`

#### 4.3 Model Matching
```typescript
// Function: findBestModelMatchSync()
// Location: src/lib/vehicle-master-processor.ts

private findBestModelMatchSync(inputModel: string, make: string): FuzzyMatchResult {
  const canonicalMake = canonicalizeMakeName(make);
  const normalizedInputModel = this.normalizeModelForComparison(inputModel);
  const normalizedMake = this.normalizeModelForComparison(canonicalMake);
  
  // Filter master data by make first
  const makeModels = this.masterData.filter(item => 
    this.normalizeModelForComparison(item.make) === normalizedMake
  );
  
  if (makeModels.length === 0) {
    return { 
      original: inputModel, 
      matched: inputModel, 
      confidence: 0, 
      method: 'no_make_models' 
    };
  }
  
  const uniqueModels = [...new Set(makeModels.map(item => item.model))];
  
  // Priority 1: Exact match
  for (const model of uniqueModels) {
    const normalizedModel = this.normalizeModelForComparison(model);
    if (normalizedModel === normalizedInputModel) {
      return { 
        original: inputModel, 
        matched: model, 
        confidence: 1.0, 
        method: 'exact_normalized' 
      };
    }
  }
  
  // Priority 2: Starts with match
  const sortedModels = uniqueModels.sort((a, b) => b.length - a.length);
  for (const model of sortedModels) {
    const normalizedModel = this.normalizeModelForComparison(model);
    if (normalizedInputModel.startsWith(normalizedModel)) {
      return { 
        original: inputModel, 
        matched: model, 
        confidence: 1.0, 
        method: 'starts_with' 
      };
    }
  }
  
  // Priority 3: Contains match
  let bestContainsMatch = '';
  let bestContainsLength = 0;
  for (const model of uniqueModels) {
    const normalizedModel = this.normalizeModelForComparison(model);
    if (normalizedInputModel.includes(normalizedModel) && normalizedModel.length > bestContainsLength) {
      bestContainsMatch = model;
      bestContainsLength = normalizedModel.length;
    }
  }
  
  if (bestContainsMatch) {
    return { 
      original: inputModel, 
      matched: bestContainsMatch, 
      confidence: 0.8, 
      method: 'contains' 
    };
  }
  
  // Priority 4: Consecutive character matching
  let bestMatch = '';
  let maxConsecutiveMatches = 0;
  let bestConfidence = 0;
  
  for (const model of uniqueModels) {
    const consecutiveMatches = this.getConsecutiveMatchLength(inputModel, model);
    const confidence = consecutiveMatches / Math.max(normalizedInputModel.length, this.normalizeModelForComparison(model).length);
    
    if (consecutiveMatches > maxConsecutiveMatches) {
      maxConsecutiveMatches = consecutiveMatches;
      bestMatch = model;
      bestConfidence = confidence;
    }
  }
  
  if (bestMatch && maxConsecutiveMatches > 0) {
    return { 
      original: inputModel, 
      matched: bestMatch, 
      confidence: bestConfidence, 
      method: 'consecutive_match' 
    };
  }
  
  return { 
    original: inputModel, 
    matched: inputModel, 
    confidence: 0, 
    method: 'no_match' 
  };
}

private getConsecutiveMatchLength(str1: string, str2: string): number {
  const clean1 = this.normalizeModelForComparison(str1);
  const clean2 = this.normalizeModelForComparison(str2);
  
  let consecutiveMatches = 0;
  const minLength = Math.min(clean1.length, clean2.length);
  
  for (let i = 0; i < minLength; i++) {
    if (clean1[i] === clean2[i]) {
      consecutiveMatches++;
    } else {
      break;
    }
  }
  
  return consecutiveMatches;
}
```

**Output**: Model match result: `{ original, matched, confidence, method }`

---

## Phase 5: Validation & Output

### Purpose
Validate normalized rows and categorize into ready/review buckets.

### Input
- Normalized rows: `NormalizedRow[]`

### Processing Steps

#### 5.1 Row Validation
```typescript
// Function: validateRow()
// Location: src/lib/validation.ts

export function validateRow(row: NormalizedRow): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  
  // Check mandatory fields
  if (!row["First Name*"]?.trim()) {
    issues.push({
      row_index: 0,
      code: "MISSING_FIRST_NAME",
      detail: "Missing first name"
    });
  }
  
  const mobile = row["Mobile Number* (10 numerical)"]?.replace(/\D/g, '') || '';
  if (mobile.length !== 10) {
    issues.push({
      row_index: 0,
      code: "INVALID_PHONE",
      detail: `Invalid phone number: ${row["Mobile Number* (10 numerical)"]}`
    });
  }
  
  if (!row["Make*"]?.trim()) {
    issues.push({
      row_index: 0,
      code: "MISSING_MAKE",
      detail: "Missing vehicle make"
    });
  }
  
  // Check fuel type
  const fuel = row["Fuel"];
  if (fuel && !FUEL_TYPES.includes(fuel as any)) {
    issues.push({
      row_index: 0,
      code: "FUEL_NOT_IN_ENUM",
      detail: `Fuel type not in enum: ${fuel}`
    });
  }
  
  // Check transmission type
  const transmission = row["Transmission"];
  if (transmission && !TRANSMISSION_TYPES.includes(transmission as any)) {
    issues.push({
      row_index: 0,
      code: "TRANSMISSION_NOT_IN_ENUM",
      detail: `Transmission type not in enum: ${transmission}`
    });
  }
  
  // Check email format
  const email = row["Email ID"];
  if (email) {
    const normalizedEmail = validateEmail(email);
    if (!normalizedEmail) {
      issues.push({
        row_index: 0,
        code: "INVALID_EMAIL",
        detail: `Invalid email format: ${email}`
      });
    }
  }
  
  // Check pincode
  const pincode = row["Pincode"]?.replace(/\D/g, '') || '';
  if (pincode && pincode.length !== 6) {
    issues.push({
      row_index: 0,
      code: "INVALID_PINCODE",
      detail: `Invalid pincode: ${row["Pincode"]}`
    });
  }
  
  return issues;
}
```

**Output**: Array of validation issues

#### 5.2 Row Categorization
```typescript
// Function: Categorization logic in normalize/route.ts

const readyRows: NormalizedRow[] = [];
const reviewRows: NormalizedRow[] = [];

for (let i = 0; i < normalizedData.length; i++) {
  const row = normalizedData[i];
  const rowIssues: ValidationIssue[] = [];
  
  // Collect all issues
  const validationIssues = validateRow(row);
  validationIssues.forEach(issue => {
    rowIssues.push({ ...issue, row_index: i });
  });
  
  // Check confidence
  const confidence = row._confidence_overall || 0;
  if (confidence < 0.82) {
    rowIssues.push({
      row_index: i,
      code: "LOW_CONFIDENCE",
      detail: "from_model"
    });
  }
  
  // Categorize
  const hasIssues = rowIssues.length > 0;
  if (hasIssues) {
    reviewRows.push(row);
  } else {
    readyRows.push(row);
  }
}
```

**Output**: Two arrays: `readyRows` and `reviewRows`

#### 5.3 Final Output Structure
```typescript
// Output format
const response: ProcessingResult = {
  total_rows: normalizedData.length,
  ready_rows: readyRows.length,
  review_rows: reviewRows.length,
  success_rate: (readyRows.length / normalizedData.length) * 100,
  issues: allIssues,
  normalized_data: normalizedData,
  ready_data: readyRows,
  review_data: reviewRows,
  dedup_savings: dedupSavings,
  used_fallback: usedFallback,
};
```

**Output**: Complete processing result with statistics

---

## Summary of Key Formulas & Functions

### Phone Number Normalization
1. Remove all non-digits: `phone.replace(/\D/g, '')`
2. Remove +91 prefix if present: `digits.startsWith('91') ? digits.slice(2) : digits`
3. Take last 10 digits if > 10: `digits.length > 10 ? digits.slice(-10) : digits`
4. Validate: Must be exactly 10 digits and start with 6-9

### Email Normalization
1. Trim and lowercase: `email.trim().toLowerCase()`
2. Remove whitespace: `email.replace(/\s+/g, '')`
3. Fix domain typos: Multiple regex replacements (gmail.come → gmail.com, etc.)
4. Fix TLD typos: Multiple regex replacements (.come → .com, etc.)
5. Validate: `/^[a-zA-Z0-9]([a-zA-Z0-9._-]*[a-zA-Z0-9])?@[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/`

### Make Canonicalization
1. Lowercase input: `value.toLowerCase()`
2. Lookup in alias map: `aliasMap.get(lower)`
3. Return canonical name or original if not found

### Model Matching
1. Normalize for comparison: Remove all non-alphanumeric, lowercase
2. Exact match check
3. Starts-with match check
4. Contains match check
5. Consecutive character matching (Levenshtein distance)

### Composite Title Splitting
1. Extract year: `/\b(19\d{2}|20\d{2}|21\d{2})\b/`
2. Extract make: Use `matchMakeInText()`
3. Extract fuel: Check against fuel types list
4. Extract transmission: Check against transmission types list
5. Extract color: Check against colors list
6. Extract model: Tokenize remaining text after removing make/year/fuel/transmission/color

---

## Output Schema

### ContactPlus Schema Columns (in order)
```typescript
const SCHEMA_COLUMNS = [
  "Location*",                    // User metadata (must be empty)
  "Branch/Dealer Code*",          // User metadata (must be empty)
  "Employee Name*",               // User metadata (must be empty)
  "Contact Date (DD-MM-YYYY)*",   // Date in DD-MM-YYYY format
  "First Name*",                  // Required
  "Last Name",                    // Optional
  "Mobile Number* (10 numerical)", // Required, 10 digits
  "Email ID",                     // Optional, validated
  "Make*",                        // Required, canonicalized
  "Model",                        // Optional
  "Variant",                      // Optional
  "Fuel",                         // Optional, enum: Petrol|Diesel|CNG|Electric|Hybrid
  "Transmission",                 // Optional, enum: MT|AMT|AT|CVT|DCT|DSG
  "Color",                        // Optional
  "Year",                         // Optional, 1950-2035
  "City",                         // Optional
  "State",                        // Optional
  "Pincode",                      // Optional, 6 digits
  "Notes"                         // Optional
];
```

---

## Error Codes

### Validation Error Codes
- `MISSING_FIRST_NAME` - First Name* field is empty
- `INVALID_PHONE` - Phone number is not exactly 10 digits
- `MISSING_MAKE` - Make* field is empty
- `FUEL_NOT_IN_ENUM` - Fuel value not in allowed enum
- `TRANSMISSION_NOT_IN_ENUM` - Transmission value not in allowed enum
- `INVALID_EMAIL` - Email format is invalid
- `INVALID_PINCODE` - Pincode is not exactly 6 digits
- `LOW_CONFIDENCE` - Overall confidence < 0.82
- `FIRST4_NOT_BLANK` - User metadata fields should be empty

### Master Data Comparison Codes
- `MASTER_DATA_MAKE_EXACT_NORMALIZED` - Make matched exactly
- `MASTER_DATA_MAKE_FUZZY_MATCH` - Make matched with fuzzy matching
- `MASTER_DATA_MAKE_CANONICALIZED_ALIAS` - Make canonicalized from alias
- `MASTER_DATA_MODEL_EXACT_NORMALIZED` - Model matched exactly
- `MASTER_DATA_MODEL_STARTS_WITH` - Model matched using starts-with
- `MASTER_DATA_MODEL_CONTAINS` - Model matched using contains
- `MASTER_DATA_MODEL_CONSECUTIVE_MATCH` - Model matched using consecutive characters
- `MASTER_DATA_MODEL_FALLBACK` - Model fallback used

---

## Performance Optimizations

### Batch Processing
- Small files (≤50 rows): Batch size 25, 3 workers
- Medium files (51-200 rows): Batch size 50, 6 workers
- Large files (201-500 rows): Batch size 60, 8 workers
- Very large files (501-2000 rows): Batch size 75, 12 workers
- Huge files (>2000 rows): Batch size 100, 15 workers

### Caching
- Vendor fingerprints cached for instant recognition
- Master data loaded once and cached in memory
- Make alias map pre-built for O(1) lookups

---

## Testing Examples

### Phone Normalization Examples
- Input: `"+91 98765 43210"` → Output: `"9876543210"`
- Input: `"09876543210"` → Output: `"9876543210"`
- Input: `"98765-43210"` → Output: `"9876543210"`
- Input: `"1234567890"` → Output: `"1234567890"` (invalid, doesn't start with 6-9)

### Email Normalization Examples
- Input: `"user@gmail.come"` → Output: `"user@gmail.com"`
- Input: `"user @ gmail . com"` → Output: `"user@gmail.com"`
- Input: `"user@gmail.co"` → Output: `"user@gmail.com"`
- Input: `"user@gmail.c0m"` → Output: `"user@gmail.com"`

### Make Canonicalization Examples
- Input: `"Tata"` → Output: `"Tata Motors"`
- Input: `"Maruti"` → Output: `"Maruti Suzuki"`
- Input: `"VW"` → Output: `"Volkswagen"`
- Input: `"Merc"` → Output: `"Mercedes-Benz"`

### Composite Title Splitting Examples
- Input: `"2022 Hyundai Creta SX(O) IVT Petrol White"`
  - Output: `{ year: "2022", make: "Hyundai", model: "Creta", variant: "SX(O)", fuel: "Petrol", transmission: "CVT", color: "White" }`
- Input: `"Maruti Suzuki Swift VDI Diesel"`
  - Output: `{ make: "Maruti Suzuki", model: "Swift", variant: "VDI", fuel: "Diesel" }`

---

This document provides a complete reference for understanding and implementing the lead normalization system. All formulas, regex patterns, and functions are documented with their exact implementations and expected outputs.

