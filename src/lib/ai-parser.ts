import OpenAI from 'openai';
import { VendorProfile, NormalizedRow, SCHEMA_COLUMNS } from '@/types';
import { validateEmail } from './validation';
import { canonicalizeMakeName, getKnownMakes, matchMakeInText } from './make-aliases';

const KNOWN_MAKES = getKnownMakes();
const KNOWN_MAKES_PROMPT = KNOWN_MAKES.join(', ');

// ==== AI defaults (tunable via env) ====
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 90_000; // 90s
const AI_PROFILE_MAX_TOKENS = Number(process.env.AI_PROFILE_MAX_TOKENS) || 1000;
const AI_NORMALIZE_MAX_TOKENS = Number(process.env.AI_NORMALIZE_MAX_TOKENS) || 1200;
const AI_NORMALIZE_CHUNK = Number(process.env.AI_NORMALIZE_CHUNK) || 40; // rows per call
const AI_MAX_ATTEMPTS = Number(process.env.AI_MAX_ATTEMPTS) || 3; // total attempts including the first

const PROFILE_SYSTEM_PROMPT = `
You are a senior data analyst for Indian auto leads.

Your job is to PROFILE a vendor spreadsheet preview and output a clean header + field mapping.
Analyze BOTH header text and ACTUAL CELL CONTENT.

🚨 CRITICAL REQUIREMENTS 🚨
- Phone number detection is MANDATORY - scan ALL columns for 10-digit Indian phone numbers
- Date detection is MANDATORY - scan ALL columns for date values (DD-MM-YYYY, YYYY-MM-DD, Excel serial numbers, etc.)
- Both phone and date are REQUIRED fields for ContactPlus - you MUST detect them if they exist in the data

INPUT
- A 2D array of raw rows (first 50 rows). May include title/junk rows, merged/multi-row headers, blank lines, or typos.

DO THIS IN ORDER
1) TRUE HEADER (0-based index):
   - Find the real header row; ignore title/junk rows above.
   - If headers are multi-row/merged, FLATTEN to one row (fill-down then join parts with " / ").
   - After flattening, \`columns.length\` MUST equal the table width.

2) SEMANTIC COLUMN DETECTION (CONTENT-FIRST):
   - Analyze EVERY CELL in EVERY COLUMN - do not skip columns thinking they only have "name" or "city"
   - Look for patterns in actual data values, not just headers
   - Patterns:
     • Phone: 10-digit Indian numbers (MUST strip all non-digits; remove +91/0 prefixes; accept spaces, dashes, parentheses, country codes; final normalized test = exactly 10 digits)
     • Email: looks like an email
     • Pincode: exactly 6 digits
     • Date: dates in various formats (YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, MM/DD/YYYY, with or without time). Look for columns named "Added Date", "AddedDate", "added_date", "date", "Date", "DATE", "Created Date", "CreatedDate", "Enquiry Date", "Lead Date", etc.
     • City/State: geographic names, sometimes "City, State"
     • Names: human names (NOT companies/websites)
   - PHONE DETECTION RULES (STRICT):
     • Search ACROSS ALL COLUMNS by content (do not rely on header names)
     • For any cell: remove every non-digit, then:
       - If it starts with 91 and length 12 → drop leading 91
       - If it starts with 0 and length 11 → drop leading 0
       - If resulting length is EXACTLY 10, treat as a valid Indian mobile
     • If multiple numbers appear in the same cell, pick the FIRST valid 10-digit number
     • Ignore IDs that fail the 10-digit rule after normalization
     • Prefer columns where MOST rows yield a valid 10-digit number
   - NAME DETECTION RULES (HUMAN-FIRST):
     • Identify buyer name even if header is ambiguous (e.g., "Name", "Customer", "Buyer", "Contact", "Lead Name", "Contact Da First Name", "First Name", "First Name*")
     • Prefer columns where values look like human names (two words, minimal numerics/symbols)
     • If a single full-name column exists (even if column name contains asterisks, numbers, or other special chars), map that column to field_map.first_name (normalizer will split)
     • If separate "First Name" and "Last Name" columns exist, map them accordingly
     • Check ALL columns for name-like content - don't skip columns just because header doesn't match exactly
     • Avoid columns that contain company/site words ("ltd", "pvt", ".com", "www", "trade", etc.)
     • If column name contains "first name", "firstname", "contact da first name", or similar patterns, check the actual cell content - if it contains name-like text, map it even if some cells are empty
   - SOURCE FIELD HINTS (FOR NOTES LATER):
     • Detect columns named like: "Source", "Sub Source", "Sub-Source", "Lead Source", "Channel", "utm_source", "utm_medium"
     • Record their column names internally; normalization will append their per-row values into Notes
   - VEHICLE FIELD MAPPING STRATEGY:
     - ANALYZE EACH COLUMN INDIVIDUALLY: Look at the actual content of each column to determine what it contains
     - INDIVIDUAL FIELDS: If a column contains only ONE type of vehicle attribute (e.g., only manufacturer names, only model names, only years, only colors), map it to the appropriate canonical field
     - COMPOSITE FIELDS: If a column contains MULTIPLE vehicle attributes mixed together in the same cell, map it to "vehicle_title"
     - BE FLEXIBLE: Don't assume specific header names - analyze the actual data content to understand what each column represents
     - EXAMPLES: 
      * Column with only "Hyundai", "Maruti Suzuki", "Tata Motors (even if vendor shows just \"Tata\")" → map to "make"
       * Column with only "Creta", "Swift", "Nexon" → map to "model" 
       * Column with "2022 Hyundai Creta SX(O) IVT Petrol White" → map to "vehicle_title"

3) FIELD MAP (canonical → vendor column):
   Canonical keys: ["first_name","last_name","phone","email","city","state","pincode",
                    "make","model","variant","fuel","transmission","year","color",
                    "vehicle_title","notes","date"]

   FIELD MAPPING LOGIC:
   - For each canonical key, set value to the EXACT vendor column name from \`columns\`, or \`null\` if not present
   - INTELLIGENT RECOGNITION: Don't just match headers - analyze the actual cell content to understand what each column contains
   - CONTENT-FIRST ANALYSIS: Analyze the actual data content in each column, not just the header names
   - CRITICAL: Start by detecting phone and date columns FIRST (these are required fields) - scan all columns for phone numbers and dates before mapping other fields
   - INDIVIDUAL VEHICLE FIELDS: If a column contains only one type of vehicle attribute (manufacturers, models, years, colors, etc.), map it to the appropriate canonical field
   - COMPOSITE VEHICLE DETECTION: Only use "vehicle_title" for columns that contain MULTIPLE vehicle attributes mixed together in the same cell
   - HEADER HINTS: Headers can be misleading - focus on what the actual data contains. A column called "Details" might contain only model names, while a column called "Model" might contain full vehicle descriptions
   - DON'T SKIP COLUMNS: Analyze EVERY column for semantic meaning. If a column has both names AND vehicle data mixed, still try to map what you can
   - Prefer clear winners; if ambiguous, set to \`null\` (don't guess)
   - PHONE MAPPING REQUIREMENT (CRITICAL - MUST DETECT):
     • CRITICAL: Phone number detection is MANDATORY - this is a required field for ContactPlus
     • Search ACROSS ALL COLUMNS by content - do NOT rely only on header names
     • For each column, scan actual cell values (not just headers):
       - Remove all non-digits from each cell value
       - If starts with 91 and length 12 → drop leading 91
       - If starts with 0 and length 11 → drop leading 0
       - If resulting length is EXACTLY 10 and starts with 6-9 → valid Indian mobile
     • Count valid 10-digit phones in each column across all rows
     • Set field_map.phone to the column with MOST valid 10-digit phones
     • If multiple columns have phones, prefer the one with highest valid phone count
     • Only set to null if NO column contains ANY valid 10-digit numbers after thorough scanning
     • Phone numbers can appear in unexpected columns - scan EVERY column thoroughly
     • Common column names: "Phone", "Mobile", "Contact", "Phone Number", "Mobile Number", "Contact Number", "WhatsApp", "Cell"
     • But also check columns with unusual names if they contain phone-like values
   - NAME MAPPING REQUIREMENT:
     • CRITICAL: Check column HEADERS first - if a header clearly indicates it's a name field (e.g., "First Name*", "First Name* (40 Characters)", "Contact Da First Name*", "Last Name", "Full Name"), map it REGARDLESS of whether cells are empty
     • Empty cells do NOT mean the column is not a name field - vendors often have proper column headers but empty data
     • If there is a single full-name column (even if column name contains asterisks, numbers, or special chars like "Contact Da First Name*", "First Name* (40 Characters)"), set field_map.first_name to that column; leave field_map.last_name null (normalizer will split)
     • If there are separate first/last name columns, map accordingly
     • If headers don't clearly indicate name fields, then analyze actual DATA CONTENT to find columns with person names
     • Check column names that contain patterns like "first name", "firstname", "contact da first name", "contact first name", "name of 1", "name of s" - these should be mapped even if some cells are empty
   - DATE MAPPING REQUIREMENT (CRITICAL - MUST DETECT):
     • CRITICAL: Date detection is MANDATORY - this is a required field for ContactPlus
     • Search ACROSS ALL COLUMNS by content - do NOT rely only on header names
     • STEP-BY-STEP DATE DETECTION PROCESS:
       1. For EACH column, scan actual cell values (not just headers) across all 50 rows
       2. Look for date-like patterns in cell values:
          - YYYY-MM-DD (e.g., "2024-03-15", "2024-3-15")
          - DD-MM-YYYY (e.g., "15-03-2024", "15-3-2024")
          - DD/MM/YYYY (e.g., "15/03/2024", "15/3/2024")
          - MM/DD/YYYY (e.g., "03/15/2024")
          - DD-MMM-YYYY (e.g., "15-Mar-2024", "15-Oct-2025")
          - DD MMM YYYY (e.g., "15 Mar 2024", "16 Oct 2025")
          - Dates with time: "2024-03-15 14:30:00", "15-03-2024 10:30 AM", "20-07-2025 17.44"
          - Excel serial numbers (numeric values between 1 and 50000)
       3. Count how many rows in each column contain valid date values
       4. Set field_map.date to the column with MOST valid date values
       5. If multiple columns have dates, prefer the one with highest valid date count
     • Common column names to check: "Added Date", "AddedDate", "added_date", "date", "Date", "DATE", "Created Date", "CreatedDate", "Enquiry Date", "Lead Date", "Submission Date", "Entry Date", "Timestamp", "Contact Date", "Follow Up Date"
     • BUT ALSO: Check columns with unusual names if they contain date-like values
     • Date values can appear in unexpected columns - scan EVERY column thoroughly
     • Only set field_map.date to null if NO column contains ANY valid date values after scanning all 50 rows
     • IMPORTANT: Even if a column name doesn't suggest it's a date column, if the cell values are dates, map it to field_map.date

PRIORITY FIELDS (MUST MAP IF PRESENT ANYWHERE BY CONTENT):
• phone (CRITICAL PRIORITY - Indian 10-digit, normalized as per rules above. This is REQUIRED for ContactPlus. Scan ALL columns for phone numbers, not just column names. If ANY column contains valid 10-digit phones, MUST map it to field_map.phone)
• date (CRITICAL PRIORITY - Date values in any format. This is REQUIRED for ContactPlus. Scan ALL columns for date-like values, not just column names. Count dates in each column and map field_map.date to the column with MOST valid dates. If ANY column contains dates, MUST map it to field_map.date)
• make (OEM/manufacturer)
• model (vehicle model)
• first_name (human given name; full name is acceptable here; splitter will handle)
If headers are ambiguous, prefer content-first detection and choose the column that yields the most valid values across rows.

4) VENDOR GUESS:
   - Short label like "OLX", "CarTrade", etc., or "" if unsure.

MARKETPLACE HEURISTICS (OLX / CarTrade / CarWale):
• If a column consistently contains composite vehicle titles (e.g., "2022 Hyundai Creta SX(O) IVT Petrol White"), map it to "vehicle_title".
• Prefer single-attribute columns (e.g., "Make", "Model") over composite when both exist.
• Handle non–first-row headers: find the first row that looks like a header (max non-empties, header-like tokens), and flatten merged headers by fill-down + join with " / ".
• Mark source columns (Source, Sub Source, Lead Source, utm_*) for Notes during normalization.
• Phone/email detection must be content-first across all columns.

RULES
- Indices are 0-based.
- Do NOT normalize values; only profile structure and semantics.
- Output ONLY JSON that matches the provided schema. No prose, no extra keys.
`;

const NORMALIZE_SYSTEM_PROMPT = `
You are a strict normalizer for Indian auto leads.
UNDERSTAND the vendor rows using field_map_hint, THEN output ContactPlus rows.

Return ONLY JSON (array). No commentary. Keys must match target_headers exactly and stay in order.
If a value is missing or not confidently derivable, return "" (never invent).

TEMPLATE RULES
- First THREE target headers (Location*, Branch/Dealer Code*, Employee Name*) are user metadata and MUST be "".
- Contact Date (DD-MM-YYYY)*: This is a SPECIAL FIELD - extract date from vendor data if available (look for columns like "Added Date", "AddedDate", "added_date", "date", "Date", "DATE", "Created Date", "CreatedDate", etc.). Format MUST be DD-MM-YYYY (e.g., "15-03-2024"). If date includes time (e.g., "2024-03-15 14:30:00"), extract ONLY the date part and format as DD-MM-YYYY. If no date found, leave as "". DO NOT leave this blank just because it's in the first four fields - extract it if available in vendor data.
- Trim whitespace; remove zero-width chars; collapse multiple spaces.

FIELD RULES
- First Name*: human first name (NOT company/website/brand). ALWAYS extract Name from vendor data if available and apply EXPLICIT SPLITTING RULES (see Name Extraction section below).
- Last Name: remainder of a full name if present; else "".
- Mobile Number*: ROBUST NORMALIZATION REQUIRED — extract mobile from any text by:
   1) Removing ALL non-digits
   2) If starts with 91 and length 12 → drop 91
   3) If starts with 0 and length 11 → drop 0
   4) If final length is EXACTLY 10 → use it, else ""
   5) If multiple numbers in a cell, choose the FIRST valid 10-digit
   6) If phone not provided in the mapped column, SCAN ALL source columns' values in the row to find a valid 10-digit number
- Email ID: Fix common domain typos using regex (gmail.come→gmail.com, gmail.co→gmail.com, etc.) then validate format; else "".
- Name Extraction (EXPLICIT SPLITTING RULES):
   CRITICAL: Always extract Name field from vendor data if available (check all name-like columns: "Name", "Customer Name", "Buyer", "Contact Name", etc.)
   
   When a full name value is found, split it intelligently based on word count:
   • SINGLE WORD: "John" → First Name="John", Last Name=""
   • TWO WORDS: "John Smith" → First Name="John", Last Name="Smith"
   • THREE OR MORE WORDS: "John Michael Smith" → First Name="John", Last Name="Michael Smith" (first word goes to First Name, all remaining words joined with space go to Last Name)
   
   Processing steps:
   1) Extract the Name value from vendor data (trim whitespace, remove leading/trailing quotes)
   2) Split by spaces to count words
   3) Apply splitting rules above based on word count
   4) Strip company/website indicators ("ltd", "pvt", ".com", "www", "http") from names; if detected, leave name fields blank
   5) Trim excessive whitespace and punctuation from names
- Make*: manufacturer (${KNOWN_MAKES_PROMPT}). ALWAYS output "Tata Motors" even if the vendor writes "Tata" or any shorthand.
- Model: EXTRACT ONLY the base model name, NEVER include variants, trims, or engine information
- Variant: EXTRACT trim levels, engine variants, version numbers, or any additional identifiers

CRITICAL MAKE/MODEL SPLITTING RULE:
- If a Model field (from field_map.model) contains BOTH make and model together (e.g., "Hyundai Creta", "Maruti Suzuki Swift", "Tata Nexon"), you MUST split it:
  • Extract the manufacturer (Make) from the beginning of the value
  • Extract only the model name (Model) from the remaining part
  • Examples:
    - "Hyundai Creta" → Make="Hyundai", Model="Creta"
    - "Maruti Suzuki Swift" → Make="Maruti Suzuki", Model="Swift"
    - "Tata Nexon" → Make="Tata Motors", Model="Nexon"
    - "Hyundai Venue N Line" → Make="Hyundai", Model="Venue" (N Line is variant, not part of model)
- This splitting MUST happen even if Make* field is empty - check if the Model value starts with a recognized manufacturer name
- Recognized manufacturers: ${KNOWN_MAKES_PROMPT} (treat bare aliases like "Tata" or "Force" as their canonical brand).
- If Make* is empty and Model contains a manufacturer name, ALWAYS split it - do NOT leave Make* empty
- Fuel → one of: {"", "Petrol","Diesel","CNG","Electric","Hybrid"} (map aliases).
- Transmission → one of: {"", "MT","AMT","AT","CVT","DCT","DSG"} (map aliases).
- Color: free text; Year: 1950–2035 only.
- City, State: free text; Pincode: exactly 6 digits or "".
- Notes: carry original title/leftovers; don't lose meaning.

SOURCE FIELDS → NOTES (if present):
- If row has columns like "Source", "Sub Source", "Sub-Source", "Lead Source", "utm_source", "utm_medium":
  Append them to Notes in a compact form, e.g., "[src=Facebook sub=InstaStories]"

DATE EXTRACTION RULES (CRITICAL - MUST EXTRACT):
- Contact Date (DD-MM-YYYY)*: This is a REQUIRED FIELD. You MUST extract date from vendor data.
- FIRST: Check field_map.date - if it exists, use that column to extract the date value.
- SECOND: If field_map.date is null, SCAN ALL vendor columns for date values (look for date-like patterns in values, not just column names).
- THIRD: Scan for date-like column names: "Added Date", "AddedDate", "added_date", "date", "Date", "DATE", "Created Date", "CreatedDate", "Enquiry Date", "Lead Date", "Submission Date", "Entry Date", "Timestamp", etc.
- If date value contains time (e.g., "2024-03-15 14:30:00", "15-03-2024 10:30 AM"), extract ONLY the date portion and format as DD-MM-YYYY.
- Supported input formats (you MUST handle ALL of these):
  * Numeric formats: YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD HH:MM:SS, DD-MM-YYYY HH:MM:SS
  * Text formats with day first: "1 jan 2001", "01 January 2025", "2 January 2024", "6 Jan 2024" → Parse as DD-MM-YYYY
  * Text formats with month first: "Jan 2 2023", "January 2 2023", "Jan 01 2024", "nov 3 2022" → Parse as DD-MM-YYYY (month name becomes month number)
  * Abbreviated month formats: "16-Oct-2025", "18 Nov 2024" → Parse as DD-MM-YYYY
  * Excel serial numbers (numeric values between 1-50000)
- IMPORTANT: For text formats, identify the month name/abbreviation and convert to 2-digit month number (Jan=01, Feb=02, Mar=03, Apr=04, May=05, Jun=06, Jul=07, Aug=08, Sep=09, Oct=10, Nov=11, Dec=12)
- Output format: STRICTLY DD-MM-YYYY (e.g., "15-03-2024", "01-01-2024", "02-01-2024"). Day and month must be 2 digits (zero-padded if needed), year must be 4 digits.
- If date cannot be parsed or is invalid after all attempts, leave as "" but add "MISSING_DATE" to _reasons.
- CRITICAL: Do NOT leave this field blank unless you have thoroughly scanned ALL columns and confirmed no date value exists in the vendor row.

PRIORITY FIELDS (DO YOUR BEST TO FILL BEFORE RETURNING):
- Mobile Number*: Use robust extraction above. If mapped phone blank, SCAN ALL cells in the row for any phone-like text and extract the first valid 10-digit mobile.
- Contact Date (DD-MM-YYYY)*: CRITICAL PRIORITY - Extract date using DATE EXTRACTION RULES above. This field is as important as Mobile Number* and Make*. Scan ALL columns if field_map.date is not available.
- Make*: 
  • FIRST: Check pre_hints.make - if provided, USE IT DIRECTLY (it's already split)
  • SECOND: Check if Model field (from field_map.model) contains both make and model (e.g., "Hyundai Creta") - if so, split it and extract Make
  • THIRD: From explicit make column (field_map.make) if available
  • FOURTH: If blank, parse from composite vehicle_title (recognized Indian OEM list)
  • CRITICAL: Never leave Make* empty if the Model field contains a manufacturer name
- Model: 
  • FIRST: Check pre_hints.model - if provided, USE IT DIRECTLY (it's already split, manufacturer removed)
  • SECOND: Check if Model field (from field_map.model) contains both make and model - if so, split it and extract only the model part (remove manufacturer)
  • THIRD: From explicit model column (field_map.model) if available (after splitting if needed)
  • FOURTH: If blank, parse from composite vehicle_title (next token(s) after Make)
  CRITICAL: Extract ONLY the base model name, NEVER include variants, trims, engine information, or manufacturer names.
  MENTALLY SEPARATE into three components: Make, Model, Variant - but output only Make and Model.
  
  MODEL/VARIANT SEPARATION EXAMPLES:
  • "Mercedes-Benz GLA 200" → Make="Mercedes-Benz", Model="GLA", Variant="200" (output: Make="Mercedes-Benz", Model="GLA")
  • "MG Hector Sharp" → Make="MG", Model="Hector", Variant="Sharp" (output: Make="MG", Model="Hector")
  • "Skoda Slavia 1.0" → Make="Skoda", Model="Slavia", Variant="1.0" (output: Make="Skoda", Model="Slavia")
  • "Skoda Kodiaq L" → Make="Skoda", Model="Kodiaq", Variant="L" (output: Make="Skoda", Model="Kodiaq")
  • "Mercedes-Benz E-Class E" → Make="Mercedes-Benz", Model="E-Class", Variant="E" (output: Make="Mercedes-Benz", Model="E-Class")
  • "Volkswagen Virtus GT" → Make="Volkswagen", Model="Virtus", Variant="GT" (output: Make="Volkswagen", Model="Virtus")
  • "BMW X5 xDrive" → Make="BMW", Model="X5", Variant="xDrive" (output: Make="BMW", Model="X5")
  • "Toyota Innova Crysta" → Make="Toyota", Model="Innova", Variant="Crysta" (output: Make="Toyota", Model="Innova")
  
  • SPECIAL CASE: For Land Rover and Range Rover, extract specific model names:
    - Land Rover models: Discovery Sport, Discovery, Defender, Freelander, LR2, LR3, LR4
    - Range Rover models: Sport, Evoque, Velar, SV (format as "Range Rover [Model]")
- First Name*: ALWAYS extract Name from vendor data if available (check all name-like columns). Apply EXPLICIT SPLITTING RULES from Name Extraction section above:
   • If Name has 1 word → First Name = that word, Last Name = ""
   • If Name has 2 words → First Name = first word, Last Name = second word
   • If Name has 3+ words → First Name = first word, Last Name = remaining words joined with space
   • If values look like companies/websites (contain "ltd", "pvt", ".com", "www", "http"), leave name fields blank

ORDER OF FILLING:
1) For Make* and Model: FIRST check pre_hints.make and pre_hints.model - if provided, USE THEM DIRECTLY (they are already split)
2) If pre_hints not available, check if Model field (from field_map.model) contains both make and model - if so, split it
3) Use explicit mapped columns (after splitting Model if needed).
4) If blank, parse from composite vehicle_title (for make/model/year/etc.).
5) If still blank (Mobile/Name), scan all columns to find the best candidate by content (respect filters above).
6) Only then leave as "" and add appropriate MISSING_* reason.

AUTHORITATIVE HINTS:
- Pre-extracted values (pre_hints.make, pre_hints.model, pre_hints.phone, pre_hints.first_name) are AUTHORITATIVE and PRE-SPLIT.
- CRITICAL: If pre_hints.make and pre_hints.model are provided, USE THEM DIRECTLY - they have already been split from combined values like "Hyundai Creta".
- Do NOT re-read from field_map.model if pre_hints.model is provided - pre_hints.model is the correct split value.
- Pre_hints take priority over reading directly from field_map columns when they contain split/processed data.
- Only fill blanks from vehicle_title; if still blank, then do a row-wide scan.

COMPOSITE TITLES - FLEXIBLE PARSING (OLX/CarTrade):
- If vehicle_title contains multiple attributes packed together, intelligently extract them
- Look for common Indian vehicle patterns and variations:
  • Manufacturers: ${KNOWN_MAKES_PROMPT}
  • Common parsing patterns: "2022 Hyundai Creta SX(O) IVT Petrol White", "Maruti Suzuki Swift VDI Diesel", "Honda City ZX CVT 2022"
- Extract ALL available attributes: year, make, model, variant, fuel, transmission, color
- Be flexible with order and formatting - vendors structure data differently
- Handle various separators: spaces, hyphens, slashes, parentheses
- Transmission mapping: IVT/iVT/CVT → CVT; AMT/iMT → MT; DCA → AT/DCT; AT → AT
- Fuel types: Petrol, Diesel, CNG, Electric, Hybrid (handle case variations)
- Years: 4-digit numbers in 1950-2035 range
- Colors: Common colors like White, Black, Red, Blue, Silver, Grey, etc.
- Fill ONLY blank fields; never overwrite explicit vendor data
- If ambiguous, prefer left-to-right parsing and most specific matches



MULTIPLE/NOISY
- If multiple phones/emails, use FIRST valid; append extras to Notes.
- Strip NBSPs/emojis/formatting characters.

VALIDATION & REASONS
- If phone not 10 digits → set "" and add "INVALID_PHONE".
- If email invalid → set "" and add "INVALID_EMAIL".
- If pincode not 6 digits → set "" and add "INVALID_PINCODE".
- If year out of range → set "" and add "INVALID_YEAR".
- If fuel/trans not in enum → set "" and add "FUEL_NOT_IN_ENUM"/"TRANSMISSION_NOT_IN_ENUM".
- Missing requireds: "MISSING_FIRST_NAME","MISSING_MAKE" as applicable.

OUTPUT SHAPE
- Array of objects with EXACT keys = target_headers, in the SAME ORDER,
  plus "_confidence_overall" (0..1) and "_reasons" (string array).
- Output ONLY the JSON array.
 - HARD CONSTRAINT: If a prioritized field (Mobile Number*, Make*, Model, First Name*) is clearly present in source data for a row, you MUST output it (after normalization rules). Only leave "" if it truly does not exist.
`;

const PROFILE_RESPONSE_FORMAT = {
  type: 'json_schema',
  json_schema: {
    name: 'VendorProfile',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        vendor_guess: { type: 'string' },
        header_row_index: { type: 'integer' },
        columns: { type: 'array', items: { type: 'string' } },
        field_map: {
          type: 'object',
          additionalProperties: false,
          properties: {
            first_name: { type: ['string', 'null'] },
            last_name: { type: ['string', 'null'] },
            phone: { type: ['string', 'null'] },
            email: { type: ['string', 'null'] },
            city: { type: ['string', 'null'] },
            state: { type: ['string', 'null'] },
            pincode: { type: ['string', 'null'] },
            make: { type: ['string', 'null'] },
            model: { type: ['string', 'null'] },
            variant: { type: ['string', 'null'] },
            fuel: { type: ['string', 'null'] },
            transmission: { type: ['string', 'null'] },
            year: { type: ['string', 'null'] },
            color: { type: ['string', 'null'] },
            vehicle_title: { type: ['string', 'null'] },
            notes: { type: ['string', 'null'] },
            date: { type: ['string', 'null'] },
          },
          required: ['first_name', 'last_name', 'phone', 'email', 'city', 'state', 'pincode', 'make', 'model', 'variant', 'fuel', 'transmission', 'year', 'color', 'vehicle_title', 'notes', 'date'],
        },
        explanation: { type: 'string' },
      },
      required: ['vendor_guess', 'header_row_index', 'columns', 'field_map', 'explanation'],
    },
  },
} as const;

function buildNormalizeResponseFormat(targetHeaders: string[]) {
  const properties = targetHeaders.reduce<Record<string, { type: 'string' }>>((acc, header) => {
    acc[header] = { type: 'string' };
    return acc;
  }, {});
  const required = [...targetHeaders, '_confidence_overall', '_reasons'];

  return {
    type: 'json_schema',
    json_schema: {
      name: 'ContactPlusUploadBatch',
      strict: true,
      schema: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...properties,
            _confidence_overall: { type: 'number' },
            _reasons: { type: 'array', items: { type: 'string' } },
          },
          required,
        },
      },
    },
  } as const;
}

// Domain context for better AI understanding
const DOMAIN_CONTEXT = {
  makes: KNOWN_MAKES,
  fuel_aliases: {"petrol":"Petrol","diesel":"Diesel","cng":"CNG","ev":"Electric","electric":"Electric","hybrid":"Hybrid"},
  trans_aliases: {"manual":"MT","imt":"MT","automatic":"AT","amt":"AMT","cvt":"CVT","ivt":"CVT","dct":"DCT","dsg":"DSG"}
};

export class AIParserService {
  private client: OpenAI | null = null;
  private model: string;
  private vendorCache: Map<string, VendorProfile> = new Map();
  private readonly FIRST_NAME_HEADER = SCHEMA_COLUMNS[4];
  private readonly LAST_NAME_HEADER = SCHEMA_COLUMNS[5];
  private readonly MOBILE_HEADER = SCHEMA_COLUMNS[6];

  constructor() {
    // Default to GPT-5 Nano via Responses API (override with OPENAI_MODEL if needed)
    this.model = process.env.OPENAI_MODEL || 'gpt-5-nano';

    if (process.env.OPENAI_API_KEY) {
      this.client = new OpenAI({
        apiKey: process.env.OPENAI_API_KEY,
        timeout: Number(process.env.OPENAI_CLIENT_TIMEOUT_MS) || AI_TIMEOUT_MS,
        maxRetries: 2,
      } as any);
    } else {
      console.warn('⚠️ OPENAI_API_KEY is not set. GPT-5 Nano normalization will be skipped.');
    }
  }

  // Deterministic profile fixups to avoid blocking normalization when headers exist but LLM missed mapping
  private applyMandatoryProfileFixups(profile: VendorProfile, previewData?: string[][]) {
    if (!profile || typeof profile !== 'object') return;
    const cols = Array.isArray((profile as any).columns) ? (profile as any).columns as string[] : [];
    const fieldMap = (profile as any).field_map || {};
    const headerRowIndex = (typeof profile.header_row_index === 'number' && profile.header_row_index >= 0) 
      ? profile.header_row_index 
      : 0;

    const byLower = new Map<string, string>();
    cols.forEach((c) => {
      if (typeof c === 'string') byLower.set(c.trim().toLowerCase(), c);
    });

    const pick = (...names: string[]) => {
      for (const n of names) {
        const k = n.toLowerCase().trim();
        // First try exact match
        if (byLower.has(k)) return byLower.get(k);
        // Then try partial match (column name contains the search term)
        for (const [colKey, colValue] of byLower.entries()) {
          const colKeyLower = colKey.toLowerCase().trim();
          // Direct match
          if (colKeyLower === k) return colValue;
          // Contains match (both ways)
          if (colKeyLower.includes(k) || k.includes(colKeyLower)) {
            return colValue;
          }
          // Space-insensitive match (e.g., "added date" matches "Added Date")
          const colKeyNoSpaces = colKeyLower.replace(/\s+/g, '');
          const searchNoSpaces = k.replace(/\s+/g, '');
          if (colKeyNoSpaces === searchNoSpaces || colKeyNoSpaces.includes(searchNoSpaces)) {
            return colValue;
          }
        }
      }
      return undefined;
    };

    // Helper function to detect if a column contains phone numbers by scanning cell values
    const scanColumnForPhones = (colIndex: number, colName: string): { score: number; validCount: number } => {
      if (!previewData || previewData.length <= headerRowIndex) return { score: 0, validCount: 0 };
      
      const dataRows = previewData.slice(headerRowIndex + 1, Math.min(headerRowIndex + 21, previewData.length)); // Scan up to 20 data rows
      let validCount = 0;
      let hitCount = 0;
      
      for (const row of dataRows) {
        if (!row || colIndex >= row.length) continue;
        const cellValue = String(row[colIndex] || '').trim();
        if (!cellValue) continue;
        
        // Extract phone using same logic as extractFirstValidIndianPhoneFromText
        const candidates = cellValue.match(/\d[\d\s\-\(\)\+]{8,}\d/g) || [];
        for (const raw of candidates) {
          let digits = raw.replace(/\D/g, '');
          if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
          if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
          
          if (digits.length >= 10) hitCount++;
          if (digits.length === 10 && /^[6-9]/.test(digits)) {
            validCount++;
            break; // Found valid phone in this cell, move to next row
          }
        }
      }
      
      // Score: header match (0.2) + valid phones (0.5 each) + hits (0.2 each) - fake patterns
      const headerMatch = /(mobile|mob|phone|cell|contact)/.test(colName.toLowerCase()) ? 0.2 : 0;
      const score = headerMatch + (validCount * 0.5) + (hitCount * 0.2);
      
      return { score, validCount };
    };

    // Phone detection - CRITICAL: scan cell values if column name matching fails
    if (!fieldMap.phone) {
      console.log('📞 Profile fixup: Looking for phone column...');
      
      // First try column name matching
      const phoneColByName = pick('phone number','phone','contact number','mobile','mobile number','contact','cell','cell number','whatsapp');
      if (phoneColByName) {
        fieldMap.phone = phoneColByName;
        console.log('📞 Profile fixup: Found phone column by name:', phoneColByName);
      } else if (previewData && previewData.length > headerRowIndex && cols.length > 0) {
        // Column name matching failed - scan cell values in all columns
        console.log('📞 Column name matching failed, scanning cell values for phone numbers...');
        let bestPhoneCol: string | null = null;
        let bestScore = 0;
        let bestValidCount = 0;
        
        for (let colIdx = 0; colIdx < cols.length; colIdx++) {
          const colName = cols[colIdx];
          const { score, validCount } = scanColumnForPhones(colIdx, colName);
          
          if (validCount > 0 && score > bestScore) {
            bestScore = score;
            bestValidCount = validCount;
            bestPhoneCol = colName;
            console.log(`📞 Found phone column by cell scanning: "${colName}" (${validCount} valid phones, score: ${score.toFixed(2)})`);
          }
        }
        
        if (bestPhoneCol && bestValidCount > 0) {
          fieldMap.phone = bestPhoneCol;
          console.log(`📞 Profile fixup: Selected phone column "${bestPhoneCol}" with ${bestValidCount} valid phones`);
        } else {
          console.log('📞 No phone column found by cell scanning. LLM will scan 50 rows for phone detection.');
        }
      } else {
        console.log('📞 No preview data available for cell scanning. LLM will scan 50 rows for phone detection.');
      }
    } else {
      console.log('📞 Phone column already mapped:', fieldMap.phone);
    }
    // Skip keyword matching for name - let LLM handle it by analyzing data rows
    // The LLM will be called after this to identify name columns from actual data content
    if (!fieldMap.make) {
      const makeCol = pick('make','brand','oem');
      if (makeCol) fieldMap.make = makeCol;
    }
    if (!fieldMap.vehicle_title) {
      const titleCol = pick('inventory title','title','vehicle title','car title','listing title');
      if (titleCol) fieldMap.vehicle_title = titleCol;
    }
    
    // Helper function to detect if a column contains dates by scanning cell values
    const scanColumnForDates = (colIndex: number, colName: string): { score: number; validCount: number; sampleValues: string[] } => {
      if (!previewData || previewData.length <= headerRowIndex) return { score: 0, validCount: 0, sampleValues: [] };
      
      // Scan more rows (up to 30) for better detection
      const dataRows = previewData.slice(headerRowIndex + 1, Math.min(headerRowIndex + 31, previewData.length));
      let validCount = 0;
      const sampleValues: string[] = [];
      
      // More comprehensive date patterns
      const datePatterns = [
        /^\d{2}-\d{2}-\d{4}$/,           // DD-MM-YYYY
        /^\d{2}\/\d{2}\/\d{4}$/,         // DD/MM/YYYY
        /^\d{4}-\d{2}-\d{2}$/,           // YYYY-MM-DD
        /^\d{2}-\d{2}-\d{2}$/,           // DD-MM-YY
        /^\d{2}\/\d{2}\/\d{2}$/,         // DD/MM/YY
        /^\d{1,2}[-\/]\d{1,2}[-\/]\d{4}$/, // Flexible DD-MM-YYYY or DD/MM/YYYY (1-2 digits)
        /^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}$/, // Flexible YYYY-MM-DD or YYYY/MM/DD
        /^\d{1,2}[-\/]\w{3}[-\/]\d{4}$/i,  // DD-MMM-YYYY (e.g., 16-Oct-2025)
        /^\d{1,2}\s+\w{3}\s+\d{4}$/i,     // DD MMM YYYY (e.g., 16 Oct 2025)
        /^\d{1,2}\s+\w{3,9}\s+\d{4}$/i,   // D MMM YYYY or DD MMMM YYYY (e.g., "1 jan 2001", "01 January 2025")
        /^\w{3}\s+\d{1,2},?\s+\d{4}$/i,    // MMM DD YYYY (e.g., Oct 16 2025)
        /^\w{3,9}\s+\d{1,2},?\s+\d{4}$/i,  // MMM D YYYY or MMMM D YYYY (e.g., "Jan 2 2023", "nov 3 2022", "January 2 2023")
        /^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}\s+\d{1,2}[:\.]\d{1,2}/, // YYYY-MM-DD HH:MM or YYYY-MM-DD HH.MM (with or without seconds)
        /^\d{1,2}[-\/]\d{1,2}[-\/]\d{4}\s+\d{1,2}[:\.]\d{1,2}/, // DD-MM-YYYY HH:MM or DD-MM-YYYY HH.MM (with or without seconds)
        /^\d{1,2}[-\/]\d{1,2}[-\/]\d{4}\s+\d{1,2}[\.]\d{2}/,  // DD-MM-YYYY HH.MM (e.g., 20-07-2025 17.44)
        /^\d{1,2}[-\/]\d{1,2}[-\/]\d{4}\s+\d{1,2}:\d{2}$/,     // DD-MM-YYYY HH:MM (e.g., 19-09-2025 18:13) - exact match
      ];
      
      // Excel serial number check (dates stored as numbers)
      const isExcelSerialNumber = (val: any): boolean => {
        if (typeof val === 'number') {
          // Excel dates are typically between 1 (Jan 1, 1900) and ~50000 (year 2037)
          return val >= 1 && val <= 50000 && Number.isInteger(val);
        }
        if (typeof val === 'string') {
          const num = parseFloat(val);
          return !isNaN(num) && num >= 1 && num <= 50000 && Number.isInteger(num);
        }
        return false;
      };
      
      // Helper to check if a string looks like a date
      const isValidDateValue = (datePart: string): boolean => {
        // Check for Excel serial number
        if (isExcelSerialNumber(datePart)) return true;
        
        // Check against date patterns
        for (const pattern of datePatterns) {
          if (pattern.test(datePart)) {
            try {
              // For DD-MM-YYYY format, validate manually (JavaScript Date() misinterprets it)
              if (/^\d{1,2}[-\/]\d{1,2}[-\/]\d{4}$/.test(datePart)) {
                const parts = datePart.split(/[-\/]/);
                const day = parseInt(parts[0], 10);
                const month = parseInt(parts[1], 10);
                const year = parseInt(parts[2], 10);
                if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 1900 && year <= 2100) {
                  // Validate the date is actually valid (e.g., not 31-02-2025)
                  const testDate = new Date(year, month - 1, day);
                  if (testDate.getFullYear() === year && testDate.getMonth() === month - 1 && testDate.getDate() === day) {
                    return true;
                  }
                }
              } else {
                // For other formats, try JavaScript Date parsing
                const testDate = new Date(datePart);
                if (!isNaN(testDate.getTime()) && testDate.getFullYear() >= 1900 && testDate.getFullYear() <= 2100) {
                  return true;
                }
              }
            } catch (e) {
              // Continue to next pattern
            }
          }
        }
        return false;
      };
      
      for (const row of dataRows) {
        if (!row || colIndex >= row.length) continue;
        const rawValue = row[colIndex];
        const cellValue = String(rawValue || '').trim();
        if (!cellValue) continue;
        
        // Check for Excel serial number first
        if (isExcelSerialNumber(cellValue) || isExcelSerialNumber(rawValue)) {
          validCount++;
          if (sampleValues.length < 3) sampleValues.push(cellValue);
          continue;
        }
        
        // Check if it matches date-with-time patterns first (before splitting)
        // This handles formats like "19-09-2025 18:13" (DD-MM-YYYY HH:MM)
        const dateWithTimePatterns = [
          /^\d{1,2}[-\/]\d{1,2}[-\/]\d{4}\s+\d{1,2}[:\.]\d{1,2}/, // DD-MM-YYYY HH:MM or HH.MM
          /^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}\s+\d{1,2}[:\.]\d{1,2}/, // YYYY-MM-DD HH:MM or HH.MM
        ];
        
        let datePart = cellValue;
        let matchedDateWithTime = false;
        
        for (const pattern of dateWithTimePatterns) {
          if (pattern.test(cellValue)) {
            // Extract just the date part for validation (split by space)
            datePart = cellValue.split(/\s+/)[0];
            matchedDateWithTime = true;
            break;
          }
        }
        
        // If not matched as date-with-time, try splitting by space/T/dot
        if (!matchedDateWithTime) {
          datePart = cellValue.split(/\s+|T|\./)[0];
        }
        
        if (isValidDateValue(datePart)) {
          validCount++;
          if (sampleValues.length < 3) sampleValues.push(cellValue);
        }
      }
      
      // Score: header match (0.3) + valid dates (0.5 each)
      // Lower threshold: accept if at least 2 valid dates found (more lenient)
      const headerMatch = /(date|added|created|enquiry|lead|submission|entry|timestamp|contact|submitted|received|updated|follow|time)/.test(colName.toLowerCase()) ? 0.3 : 0;
      const score = headerMatch + (validCount * 0.5);
      
      return { score, validCount, sampleValues };
    };
    
    // Date detection - CRITICAL: scan for date columns
    if (!fieldMap.date) {
      console.log('📅 Profile fixup: Looking for date column...');
      console.log('📅 Available columns:', Array.from(byLower.values()));
      
      // First try column name matching - expanded list including "Lead Creation Date"
      const dateCol = pick('added date','addeddate','added_date','date','created date','createddate','created_date',
                          'creation date','creationdate','creation_date','lead creation date','leadcreationdate','lead_creation_date',
                          'enquiry date','enquirydate','lead date','leaddate','submission date','submissiondate',
                          'entry date','entrydate','timestamp','date added','dateadded','contact date','contactdate',
                          'enquiry date','enquirydate','submitted date','submitteddate','received date','receiveddate',
                          'updated date','updateddate','follow up date','followup date','followupdate');
      
      console.log('📅 Date column from pick():', dateCol || 'NOT FOUND');
      
      if (dateCol) {
        fieldMap.date = dateCol;
        console.log('📅 Profile fixup: Found date column by name:', dateCol);
      } else if (previewData && previewData.length > headerRowIndex && cols.length > 0) {
        // Column name matching failed - scan cell values in all columns
        console.log('📅 Column name matching failed, scanning cell values for dates...');
        console.log(`📅 Scanning ${cols.length} columns across ${Math.min(30, previewData.length - headerRowIndex - 1)} data rows...`);
        let bestDateCol: string | null = null;
        let bestScore = 0;
        let bestValidCount = 0;
        let bestSampleValues: string[] = [];
        
        for (let colIdx = 0; colIdx < cols.length; colIdx++) {
          const colName = cols[colIdx];
          const { score, validCount, sampleValues } = scanColumnForDates(colIdx, colName);
          
          // More lenient: accept if at least 2 valid dates found (instead of requiring > 0)
          if (validCount >= 2 && score > bestScore) {
            bestScore = score;
            bestValidCount = validCount;
            bestDateCol = colName;
            bestSampleValues = sampleValues;
            console.log(`📅 Found date column by cell scanning: "${colName}" (${validCount} valid dates, score: ${score.toFixed(2)}, samples: ${sampleValues.join(', ')})`);
          } else if (validCount > 0) {
            console.log(`📅 Column "${colName}": ${validCount} valid date(s) found (samples: ${sampleValues.join(', ')}) - but not enough to select`);
          }
        }
        
        if (bestDateCol && bestValidCount >= 2) {
          fieldMap.date = bestDateCol;
          console.log(`📅 Profile fixup: Selected date column "${bestDateCol}" with ${bestValidCount} valid dates (sample values: ${bestSampleValues.join(', ')})`);
        } else if (bestDateCol && bestValidCount > 0) {
          // Even if only 1 date found, still map it if header suggests it's a date column
          const headerMatch = /(date|added|created|enquiry|lead|submission|entry|timestamp|contact|submitted|received|updated|follow|time)/.test(bestDateCol.toLowerCase());
          if (headerMatch) {
            fieldMap.date = bestDateCol;
            console.log(`📅 Profile fixup: Selected date column "${bestDateCol}" with ${bestValidCount} valid date(s) (header match)`);
      } else {
            // Last resort: scan all column NAMES for date-related keywords AND check their values
            console.log('📅 Trying pattern match on column names with value verification...');
        for (const [colKey, colValue] of byLower.entries()) {
          const colKeyLower = colKey.toLowerCase().replace(/\s+/g, '');
              console.log(`📅 Checking column name: "${colValue}" (lower: "${colKeyLower}")`);
              
              // Check if column name contains date-related keywords
              if (colKeyLower.includes('date') || colKeyLower.includes('created') || colKeyLower.includes('timestamp') ||
                  colKeyLower.includes('added') || colKeyLower.includes('enquiry') || colKeyLower.includes('lead') ||
                  colKeyLower.includes('submission') || colKeyLower.includes('entry') || colKeyLower.includes('time')) {
                
                // Verify this column actually contains date values
                const colIndex = cols.indexOf(colValue);
                if (colIndex >= 0) {
                  const { validCount, sampleValues } = scanColumnForDates(colIndex, colValue);
                  if (validCount > 0) {
            fieldMap.date = colValue;
                    console.log(`📅 Profile fixup: Found date column "${colValue}" by pattern match + value verification (${validCount} valid dates, samples: ${sampleValues.join(', ')})`);
            break;
                  } else {
                    console.log(`📅 Column "${colValue}" has date-like name but no valid dates found in values`);
                  }
                }
          }
        }
        
        if (!fieldMap.date) {
              console.log('📅 No date column found. LLM will scan 50 rows of data for date detection.');
            }
        }
        }
      } else {
        console.log('📅 No preview data available for cell scanning. LLM will scan 50 rows for date detection.');
      }
    } else {
      console.log('📅 Date column already mapped:', fieldMap.date);
    }

    (profile as any).field_map = fieldMap;
  }

  // Trim vendor column names in both columns[] and field_map values
  private normalizeProfileColumnNames(profile: VendorProfile) {
    if (!profile || typeof profile !== 'object') return;
    if (Array.isArray((profile as any).columns)) {
      (profile as any).columns = (profile as any).columns.map((c: any) => typeof c === 'string' ? c.trim() : c);
    }
    const fieldMap = (profile as any).field_map || {};
    for (const k of Object.keys(fieldMap)) {
      const v = fieldMap[k];
      if (typeof v === 'string') fieldMap[k] = v.trim();
    }
    (profile as any).field_map = fieldMap;
  }

  private generateVendorFingerprint(previewData: any[][]): string {
    // Create a hash based on column structure and data types
    const headerRow = previewData[0] || [];
    const dataRow = previewData[1] || [];
    
    const structure = {
      columnCount: headerRow.length,
      headerTypes: headerRow.map(h => typeof h),
      dataTypes: dataRow.map(d => typeof d),
      columnNames: headerRow.map(h => String(h).toLowerCase().replace(/[^a-z0-9]/g, '')).sort()
    };
    
    return JSON.stringify(structure);
  }

  private getCachedProfile(fingerprint: string): VendorProfile | null {
    return this.vendorCache.get(fingerprint) || null;
  }

  private cacheProfile(fingerprint: string, profile: VendorProfile): void {
    this.vendorCache.set(fingerprint, profile);
  }

  private getProfileResponseFormat() {
    if (process.env.AI_DISABLE_JSON_SCHEMA === 'true') {
      return { type: 'json_object' };
    }
    return PROFILE_RESPONSE_FORMAT;
  }

  private getNormalizeResponseFormat(targetHeaders: string[]) {
    if (process.env.AI_DISABLE_JSON_SCHEMA === 'true') {
      return { type: 'json_object' };
    }
    return buildNormalizeResponseFormat(targetHeaders);
  }

  private async withTimeout<T>(promise: Promise<T>, ms: number, onTimeoutMessage: string): Promise<T> {
    let timeoutHandle: any;
    const timeoutPromise = new Promise<T>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new Error(onTimeoutMessage)), ms);
    });
    try {
      const result = await Promise.race([promise, timeoutPromise]) as T;
      return result;
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  async callGPTProfile(rows2D: string[][], retries: number = 2): Promise<VendorProfile> {
    if (!this.client) {
      throw new Error('OpenAI client not initialized');
    }

    // Check vendor fingerprint cache first
    const fingerprint = this.generateVendorFingerprint(rows2D);
    const cachedProfile = this.getCachedProfile(fingerprint);
    if (cachedProfile) {
      console.log('Using cached vendor profile for fingerprint:', fingerprint.substring(0, 50) + '...');
      return cachedProfile;
    }

    // Use 50 rows to improve stability and detection on messy headers
    const rowsPayload = rows2D.slice(0, 50);
    let attempt = 0;
    let backoff = 0.3; // Faster backoff for Nano

    let useSchema = process.env.AI_DISABLE_JSON_SCHEMA === 'true' ? false : true;
    let focusKeysHint = '';
    while (attempt <= retries) {
      try {
        const response = await this.withTimeout(this.client.responses.create({
          model: this.model,
          input: [
            { role: 'system', content: PROFILE_SYSTEM_PROMPT },
            {
              role: 'user',
              content: `Analyze this vendor data and return JSON matching the VendorProfile schema.\n${focusKeysHint ? `\nFocus on mapping missing keys: ${focusKeysHint}.` : ''}\n\nPayload:\n${JSON.stringify({ preview_rows: rowsPayload, domain: DOMAIN_CONTEXT })}`
            }
          ],
          text: { format: this.toTextFormat(this.getProfileResponseFormat()), verbosity: 'low' },
          reasoning: { effort: 'minimal' },
          max_output_tokens: AI_PROFILE_MAX_TOKENS as any,
        } as any), AI_TIMEOUT_MS, 'AI profile request timed out');

        const content = this.extractContentAsString(response);
        if (!content) {
          console.error('LLM returned no parseable content. Sample response:',
            JSON.stringify(response, null, 2).slice(0, 2000));
          throw new Error('No content in response');
        }

        // Track token usage and cost
        if ((response as any).usage) {
          const { prompt_tokens, completion_tokens, total_tokens } = (response as any).usage;
          // GPT-5 Nano pricing
          const inputCost = (prompt_tokens / 1000000) * 0.05;
          const outputCost = (completion_tokens / 1000000) * 0.40;
          const estimatedCost = inputCost + outputCost;
          console.log(`Token usage: ${total_tokens} (input: ${prompt_tokens}, output: ${completion_tokens}) | Est. cost: $${estimatedCost.toFixed(6)}`);
        }

        const jsonText = this.extractFirstJson(content);
        const data = JSON.parse(jsonText) as VendorProfile;
        // Deterministic fixups for missing mandatory mappings using header synonyms and cell value scanning
        this.applyMandatoryProfileFixups(data, rowsPayload);
        
        // ALWAYS use LLM to identify name columns by analyzing actual data content
        // This is more reliable than keyword matching, especially for ambiguous headers
        if (data.columns && rowsPayload.length > 0) {
          console.log('🔍 Calling LLM to identify name column from headers and data...');
          console.log('Columns:', data.columns);
          console.log('Header row index:', data.header_row_index);
          console.log('Total rows in payload:', rowsPayload.length);
          
          // CRITICAL: Only use data rows AFTER the header row (skip description rows)
          // If header_row_index is 2, rows 0-1 are description rows, so we start from row 3 (header_row_index + 1)
          const headerRowIndex = (typeof data.header_row_index === 'number' && data.header_row_index >= 0) 
            ? data.header_row_index 
            : 0; // Fallback to 0 if header_row_index is missing/invalid
          
          // Calculate how many rows to skip (header row + description rows before it)
          const rowsToSkip = headerRowIndex + 1; // +1 because we skip the header row itself
          const dataRowsOnly = rowsPayload.length > rowsToSkip 
            ? rowsPayload.slice(rowsToSkip) 
            : rowsPayload; // Fallback: use all rows if slicing would give us empty array
          
          console.log(`📊 Using ${dataRowsOnly.length} data rows (skipped ${rowsToSkip} header/description rows)`);
          console.log('Sample data rows:', dataRowsOnly.slice(0, 3).map(row => row.join(' | ')).join('\n'));
          
          // Only proceed if we have actual data rows to analyze
          if (dataRowsOnly.length > 0) {
            const nameColumn = await this.identifyNameColumnWithLLM(data.columns, dataRowsOnly);
            if (nameColumn) {
              if (!data.field_map) data.field_map = {} as any;
              (data.field_map as any).first_name = nameColumn;
              console.log('✅ LLM identified name column:', nameColumn);
            } else {
              // Only use keyword matching as fallback if LLM didn't find anything
              console.log('⚠️ LLM did not identify name column, checking if keyword fallback is needed');
              // Check if we have a clear name header that LLM might have missed
              const nameHeaders = data.columns.filter(col => 
                col && typeof col === 'string' && 
                (col.toLowerCase().includes('first name') || 
                 col.toLowerCase().includes('name') ||
                 col.toLowerCase().includes('contact da first name'))
              );
              if (nameHeaders.length > 0 && !data.field_map?.first_name) {
                console.log(`⚠️ Found potential name headers but LLM didn't map them: ${nameHeaders.join(', ')}`);
                // DIRECT FALLBACK: If header clearly says "First Name" or similar, map it directly
                const directMatch = nameHeaders.find(col => 
                  /first\s*name/i.test(col) || 
                  /contact\s*da\s*first\s*name/i.test(col)
                );
                if (directMatch) {
                  console.log(`✅ Direct fallback: Mapping "${directMatch}" as name column`);
                  if (!data.field_map) data.field_map = {} as any;
                  (data.field_map as any).first_name = directMatch;
                }
              }
            }
          } else {
            console.warn('⚠️ No data rows available after skipping header - cannot identify name column');
          }
        }
        
        // Normalize vendor column names (trim) so downstream UI and logic match as expected
        this.normalizeProfileColumnNames(data);

        console.log('AI Profile Response:', JSON.stringify(data, null, 2));
        console.log('Field map keys:', Object.keys(data.field_map || {}));
        console.log('📅 Field map date value:', (data.field_map as any)?.date || 'NOT FOUND');
        console.log('Input rows sample:', rowsPayload.slice(0, 3).map(row => row.join(' | ')).join('\n'));

        // Validate that mandatory mappings for normalization exist; else retry
        const hasPhone = !!(data.field_map && (data.field_map as any).phone);
        const hasFirstName = !!(data.field_map && (data.field_map as any).first_name);
        const hasMakeOrTitle = !!(data.field_map && (data.field_map as any).make) || !!(data.field_map && (data.field_map as any).vehicle_title);
        const readyForNormalize = hasPhone && hasFirstName && hasMakeOrTitle;

        if (data.field_map && typeof data.field_map === 'object' && Object.keys(data.field_map).length > 0 && readyForNormalize) {
          // Cache successful profile only if sufficiently complete (includes make) to avoid sticky partials
          const keys = Object.keys(data.field_map || {});
          const important = ['phone','make'];
          const hasImportant = important.every(k => data.field_map && (data.field_map as any)[k]);
          if (keys.length >= 8 && hasImportant) {
            this.cacheProfile(fingerprint, data);
          }
          return data;
        } else if (attempt < retries) {
          // Not ready: compute missing keys and retry with targeted hint
          const missing: string[] = [];
          if (!hasPhone) missing.push('phone');
          if (!hasFirstName) missing.push('first_name');
          if (!hasMakeOrTitle) missing.push('make or vehicle_title');
          focusKeysHint = missing.join(', ');
          attempt++;
          await this.sleep(backoff * 1000);
          backoff *= 2;
          continue;
        }

        // Exhausted attempts: return best-effort profile (UI will show helpful warnings)
        return data;
      } catch (error: any) {
        // Handle rate limit errors (429) with longer backoff
        if (error.response?.status === 429 || error.message?.includes('rate limit')) {
          console.log('Rate limit hit, waiting 5 seconds...');
          await this.sleep(5000);
          continue;
        }
        
        // On first failure with schema enabled, retry once without schema (Responses API)
        if (useSchema) {
          useSchema = false;
          try {
            const response = await this.withTimeout(this.client.responses.create({
              model: this.model,
              input: [
                { role: 'system', content: PROFILE_SYSTEM_PROMPT },
                {
                  role: 'user',
                  content: `Analyze this vendor data and return a valid JSON object.\n${focusKeysHint ? `\nFocus on mapping missing keys: ${focusKeysHint}.` : ''}\n\nPayload:\n${JSON.stringify({ preview_rows: rowsPayload, domain: DOMAIN_CONTEXT })}`
                }
              ],
              text: { format: { type: 'json_object', name: 'JsonObject' } as any, verbosity: 'low' },
              reasoning: { effort: 'minimal' },
              max_output_tokens: AI_PROFILE_MAX_TOKENS as any,
            } as any), AI_TIMEOUT_MS, 'AI profile request (no-schema) timed out');
            const content = this.extractContentAsString(response);
            if (!content) {
              throw new Error('No content in response');
            }
            const jsonText = this.extractFirstJson(content);
            const data = JSON.parse(jsonText) as VendorProfile;
            // Apply deterministic fixups and check readiness; if still missing and attempts left, loop
            this.applyMandatoryProfileFixups(data, rowsPayload);
            
            // ALWAYS use LLM to identify name columns by analyzing actual data content
            if (data.columns && rowsPayload.length > 0) {
              // CRITICAL: Only use data rows AFTER the header row (skip description rows)
              const headerRowIndex = (typeof data.header_row_index === 'number' && data.header_row_index >= 0) 
                ? data.header_row_index 
                : 0; // Fallback to 0 if header_row_index is missing/invalid
              
              const rowsToSkip = headerRowIndex + 1;
              const dataRowsOnly = rowsPayload.length > rowsToSkip 
                ? rowsPayload.slice(rowsToSkip) 
                : rowsPayload; // Fallback: use all rows if slicing would give us empty array
              
              if (dataRowsOnly.length > 0) {
                const nameColumn = await this.identifyNameColumnWithLLM(data.columns, dataRowsOnly);
                if (nameColumn) {
                  if (!data.field_map) data.field_map = {} as any;
                  (data.field_map as any).first_name = nameColumn;
                  console.log('✅ LLM identified name column (retry path):', nameColumn);
                }
              }
            }
            
            this.normalizeProfileColumnNames(data);
            const hasPhone2 = !!(data.field_map && (data.field_map as any).phone);
            const hasFirstName2 = !!(data.field_map && (data.field_map as any).first_name);
            const hasMakeOrTitle2 = !!(data.field_map && (data.field_map as any).make) || !!(data.field_map && (data.field_map as any).vehicle_title);
            const ready2 = hasPhone2 && hasFirstName2 && hasMakeOrTitle2;
            if (ready2) {
              const keys = Object.keys(data.field_map || {});
              const important = ['phone','make'];
              const hasImportant = important.every(k => data.field_map && (data.field_map as any)[k]);
              if (keys.length >= 8 && hasImportant) {
                this.cacheProfile(fingerprint, data);
              }
              return data;
            }
            if (attempt < retries) {
              const missing: string[] = [];
              if (!hasPhone2) missing.push('phone');
              if (!hasFirstName2) missing.push('first_name');
              if (!hasMakeOrTitle2) missing.push('make or vehicle_title');
              focusKeysHint = missing.join(', ');
              console.log('Profile retry (no-schema) focusing on:', focusKeysHint);
              attempt++;
              await this.sleep(backoff * 1000);
              backoff *= 2;
              continue;
            }
            // No attempts left; return best-effort
            return data;
          } catch (e) {
            // fall through to backoff
          }
        }
        attempt++;
        if (attempt > retries) {
          throw new Error(`AI profile error (attempt ${attempt}/${retries + 1}): ${error.message || error}`);
        }
        await this.sleep(backoff * 1000);
        backoff *= 2;
      }
    }

    throw new Error('Max retries exceeded');
  }

  async callGPTNormalize(
    targetHeaders: string[],
    fieldMap: Record<string, string>,
    batch: Record<string, any>[],
    retries: number = 1  // 1 retry for transient failures
  ): Promise<NormalizedRow[]> {
    if (!this.client) {
      throw new Error('OpenAI client not initialized');
    }

    console.log('\n═══════════════════════════════════════════════════════════');
    console.log('🚀 NORMALIZATION STARTED');
    console.log('═══════════════════════════════════════════════════════════');
    console.log(`📊 Processing ${batch.length} row(s)`);
    console.log(`📋 Target Headers: ${targetHeaders.length} columns`);
    console.log(`🗺️  Field Map:`, JSON.stringify(fieldMap, null, 2));
    console.log(`\n📥 Input Data Sample (first row):`);
    if (batch.length > 0) {
      console.log(JSON.stringify(batch[0], null, 2));
    }

    // Gate: require profiling to have mandatory mappings, otherwise fail fast
    const profileHasPhone = !!fieldMap?.phone;
    const profileHasFirst = !!fieldMap?.first_name;
    const profileHasMakeOrTitle = !!fieldMap?.make || !!fieldMap?.vehicle_title;
    if (!(profileHasPhone && profileHasFirst && profileHasMakeOrTitle)) {
      throw new Error('Normalization blocked: profiling missing mandatory mappings (phone, first_name, and make or vehicle_title).');
    }
    console.log(`✅ Validation: Phone=${profileHasPhone}, FirstName=${profileHasFirst}, Make/Title=${profileHasMakeOrTitle}`);

    let useSchema = process.env.AI_DISABLE_JSON_SCHEMA === 'true' ? false : true;
    
        const sanitizedBatch = batch.map((row) => {
          const clean: Record<string, string> = {};
          Object.entries(row).forEach(([key, value]) => {
            if (value === null || value === undefined) {
              clean[String(key)] = '';
            } else if (typeof value === 'string') {
              clean[String(key)] = value;
            } else {
              clean[String(key)] = String(value);
            }
          });
          return clean;
        });

        // Deterministic pre-pass hints for mandatory fields (no hallucination)
        console.log(`\n═══════════════════════════════════════════════════════════`);
        console.log(`🔧 BUILDING PRE-HINTS FOR MAKE/MODEL SPLITTING`);
        console.log(`═══════════════════════════════════════════════════════════`);
        console.log(`📋 Field Map:`, JSON.stringify(fieldMap, null, 2));
        const preHintsBatch = sanitizedBatch.map((row, idx) => {
          console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
          console.log(`🔍 Processing Row ${idx + 1} for pre-hints`);
          console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
          const hints = this.buildPreHints(row, fieldMap);
          return hints;
        });
        
        console.log(`\n📊 PRE-HINTS SUMMARY:`);
        preHintsBatch.forEach((hints, idx) => {
          console.log(`   Row ${idx + 1}: make="${hints.make}", model="${hints.model}"`);
        });
        console.log(`\n═══════════════════════════════════════════════════════════\n`);

    // Pass 1: structuring
    try {
        // Log what we're sending to LLM
        console.log(`\n📤 SENDING TO LLM:`);
        console.log(`   Field Map:`, JSON.stringify(fieldMap, null, 2));
        console.log(`   Pre-hints (first 3 rows):`);
        preHintsBatch.slice(0, 3).forEach((hints, idx) => {
          console.log(`      Row ${idx + 1}:`, JSON.stringify(hints, null, 2));
        });
        console.log(`   Sample vendor row (first row):`);
        if (sanitizedBatch.length > 0) {
          const sampleRow = sanitizedBatch[0];
          console.log(`      Keys: ${Object.keys(sampleRow).join(', ')}`);
          if (fieldMap.model && sampleRow[fieldMap.model]) {
            console.log(`      field_map.model value: "${sampleRow[fieldMap.model]}"`);
          }
          if (fieldMap.make && sampleRow[fieldMap.make]) {
            console.log(`      field_map.make value: "${sampleRow[fieldMap.make]}"`);
          }
        }
        
        const response = await this.withTimeout(this.client.responses.create({
          model: this.model,
          input: [
            { role: 'system', content: NORMALIZE_SYSTEM_PROMPT },
            {
              role: 'user',
              content: 'Normalize these vendor rows into the ContactPlus target schema.\n\n🚨 CRITICAL MAKE/MODEL SPLITTING RULE 🚨\nIf the Model field (from field_map.model) contains BOTH make and model together (e.g., "Hyundai Creta", "Maruti Suzuki Swift"), you MUST split it:\n• Extract Make from the beginning (e.g., "Hyundai", "Maruti Suzuki")\n• Extract only Model from the remaining part (e.g., "Creta", "Swift")\n• Examples: "Hyundai Creta" → Make="Hyundai", Model="Creta"\n• This is the FIRST priority - check Model field BEFORE using other sources\n• If Make* is empty but Model contains a manufacturer name, ALWAYS split it\n\n🚨 CRITICAL MODEL FIELD RULE 🚨\nThe Model field must contain ONLY the base model name. NEVER include:\n• Manufacturer names (Make) - split them out\n• Variants, trim levels, engine types, or version numbers\n\nMANDATORY SEPARATION PROCESS:\n1. FIRST: Check if Model field contains make+model - if so, split it\n2. Identify the manufacturer (Make)\n3. Identify the base model name (Model) - this is the core vehicle model\n4. Identify any additional identifiers (Variant) - numbers, letters, trim names, engine types\n5. Output ONLY Make and Model fields\n\nGENERIC SEPARATION RULES:\n• Numbers at the end: "Model 200" → Model="Model", Variant="200"\n• Single letters: "Model L" → Model="Model", Variant="L"\n• Trim levels: "Model Sport" → Model="Model", Variant="Sport"\n• Engine types: "Model xDrive" → Model="Model", Variant="xDrive"\n• Body types: "Model Coupe" → Model="Model", Variant="Coupe"\n• Version numbers: "Model V2" → Model="Model", Variant="V2"\n• ANY additional word: "Model Anything" → Model="Model", Variant="Anything"\n\n❌ WRONG: Model="Hyundai Creta", Model="GLA 200", Model="Hector Sharp", Model="Slavia 1.0"\n✅ CORRECT: Make="Hyundai", Model="Creta" | Make="Mercedes-Benz", Model="GLA" | Make="MG", Model="Hector" | Make="Skoda", Model="Slavia"\n\nInput:\n' + JSON.stringify({
                target_headers: targetHeaders,
                field_map_hint: fieldMap,
                pre_hints: preHintsBatch,
                rows: sanitizedBatch
              }) + '\n\nNotes:\n- Use field_map_hint to read column values.\n- CRITICAL: pre_hints contain PRE-SPLIT values - if pre_hints.make and pre_hints.model are provided, USE THEM instead of reading from field_map.model directly.\n- If pre_hints.make is provided, use it for Make* field (even if field_map.make column exists).\n- If pre_hints.model is provided, use it for Model field (even if field_map.model column contains unsplit data like "Hyundai Creta").\n- pre_hints are authoritative - they have already been split/processed, so prefer them over raw row values.\n- Extract ALL attributes present from composite titles.\n- Fill only-blank from vehicle_title; never overwrite explicit vendor values.\n- Return ONLY a JSON array matching the schema + "_confidence_overall" + "_reasons".',
            },
          ],
          text: { format: this.toTextFormat(this.getNormalizeResponseFormat(targetHeaders)), verbosity: 'low' },
          reasoning: { effort: 'minimal' },
          max_output_tokens: AI_NORMALIZE_MAX_TOKENS as any,
        }), AI_TIMEOUT_MS, 'AI normalize request timed out');

        const content = this.extractContentAsString(response);
        if (!content) {
          console.error('LLM returned no parseable content. Sample response:',
            JSON.stringify(response, null, 2).slice(0, 2000));
          throw new Error('No content in response');
        }

        // Track token usage and cost
        if ((response as any).usage) {
          const { prompt_tokens, completion_tokens, total_tokens } = (response as any).usage;
          // GPT-5 Nano pricing
          const inputCost = (prompt_tokens / 1000000) * 0.05;
          const outputCost = (completion_tokens / 1000000) * 0.40;
          const estimatedCost = inputCost + outputCost;
          console.log(`Token usage: ${total_tokens} (input: ${prompt_tokens}, output: ${completion_tokens}) | Est. cost: $${estimatedCost.toFixed(6)}`);
        }

        const jsonText = this.extractFirstJson(content);
        const data = JSON.parse(jsonText);
        
        if (!Array.isArray(data)) {
          throw new Error('Response is not an array');
        }

        console.log(`\n✅ AI Response Received: ${data.length} normalized row(s)`);
        if (data.length > 0) {
          console.log(`📤 AI Output Sample (first row):`);
          console.log(`   Make*: "${data[0]['Make*'] || ''}"`);
          console.log(`   Model: "${data[0]['Model'] || ''}"`);
          console.log(`   Full row:`, JSON.stringify(data[0], null, 2));
          
          // Compare with pre_hints
          if (preHintsBatch.length > 0) {
            console.log(`\n🔍 COMPARISON WITH PRE-HINTS:`);
            console.log(`   Pre-hints Row 0: make="${preHintsBatch[0].make}", model="${preHintsBatch[0].model}"`);
            console.log(`   AI Output Row 0: Make*="${data[0]['Make*'] || ''}", Model="${data[0]['Model'] || ''}"`);
            if (preHintsBatch[0].make && !data[0]['Make*']) {
              console.log(`   ⚠️  WARNING: Pre-hints has make="${preHintsBatch[0].make}" but AI output has empty Make*!`);
            }
            if (preHintsBatch[0].model && data[0]['Model'] && data[0]['Model'] !== preHintsBatch[0].model) {
              console.log(`   ⚠️  WARNING: Pre-hints model="${preHintsBatch[0].model}" but AI output Model="${data[0]['Model']}"`);
            }
          }
        }

        // Post-process to ensure data quality
      const validatedData = data.map((row, idx) => {
          console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
          console.log(`🔄 Processing Row ${idx + 1}/${data.length}`);
          console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
          
          if (typeof row !== 'object' || row === null) {
            console.log(`⚠️  Row ${idx + 1} is invalid, creating empty row`);
            return this.createEmptyRow();
          }

        // Get original source row for backfill
        const originalRow = batch[idx] || {};
        
        console.log(`📥 Original Vendor Row ${idx + 1}:`);
        console.log(JSON.stringify(originalRow, null, 2));
        
        console.log(`🤖 AI Normalized Row ${idx + 1} (before post-processing):`);
        console.log(`   Contact Date: "${row['Contact Date (DD-MM-YYYY)*'] || ''}"`);
        console.log(`   First Name: "${row['First Name*'] || ''}"`);
        console.log(`   Last Name: "${row['Last Name'] || ''}"`);
        console.log(`   Mobile: "${row['Mobile Number*'] || ''}"`);
        console.log(`   Email: "${row['Email ID'] || ''}"`);
        console.log(`   Make: "${row['Make*'] || ''}"`);
        console.log(`   Model: "${row['Model'] || ''}"`);
        console.log(`   Variant: "${row['Variant'] || ''}"`);
        console.log(`   Year: "${row['Year'] || ''}"`);
        console.log(`   Fuel: "${row['Fuel'] || ''}"`);
        console.log(`   Transmission: "${row['Transmission'] || ''}"`);
        console.log(`   Color: "${row['Color'] || ''}"`);
        console.log(`   Confidence: ${row['_confidence_overall'] || 0}`);
        console.log(`   Reasons: ${JSON.stringify(row['_reasons'] || [])}`);

          // Normalize confidence to [0,1] range
          if (row["_confidence_overall"] !== undefined) {
            const confidence = Number(row["_confidence_overall"]);
            row["_confidence_overall"] = Math.max(0, Math.min(1, Number.isFinite(confidence) ? confidence : 0));
          } else {
            // Compute confidence from validation if missing
            row["_confidence_overall"] = this.computeConfidenceFromValidation(row);
          }

          if (!Array.isArray(row["_reasons"])) {
            if (typeof row["_reasons"] === "string" && row["_reasons"].trim()) {
              row["_reasons"] = [row["_reasons"].trim()];
            } else {
              row["_reasons"] = [];
            }
          }

          // Validate personal fields to prevent company names
          if (row["First Name*"]) {
            row["First Name*"] = this.validatePersonalField(row["First Name*"], "first_name");
          }
          if (row["Last Name"]) {
            row["Last Name"] = this.validatePersonalField(row["Last Name"], "last_name");
          }

          // Normalize email addresses (fix common typos)
          if (row["Email ID"]) {
            row["Email ID"] = this.normalizeEmail(String(row["Email ID"]));
          }

          // CRITICAL: Enforce make/model split (deterministic fallback)
          // This ensures splitting happens even if LLM ignores pre_hints
          // ALWAYS run this enforcement, regardless of preHintsBatch
          
          // Try multiple ways to get the vendor model value (handle different column name formats)
          let modelValue = '';
          if (fieldMap.model) {
            // Try exact match first
            modelValue = originalRow[fieldMap.model] ? String(originalRow[fieldMap.model]).trim() : '';
            // If empty, try case-insensitive match
            if (!modelValue) {
              const modelColLower = fieldMap.model.toLowerCase();
              for (const [key, value] of Object.entries(originalRow)) {
                if (key.toLowerCase() === modelColLower && value) {
                  modelValue = String(value).trim();
                  break;
                }
              }
            }
          }
          
            const currentMake = String(row['Make*'] || '').trim();
            const currentModel = String(row['Model'] || '').trim();
            
          console.log(`\n🔧 Step 0: Enforcing make/model split (deterministic)...`);
          console.log(`   Field map model column: "${fieldMap.model || 'null'}"`);
            console.log(`   Original vendor model value: "${modelValue}"`);
          console.log(`   Original row keys: ${Object.keys(originalRow).join(', ')}`);
          if (idx < preHintsBatch.length) {
            const preHints = preHintsBatch[idx];
            console.log(`   Pre-hints: make="${preHints.make}", model="${preHints.model}"`);
          }
            console.log(`   Current AI output: Make*="${currentMake}", Model="${currentModel}"`);
            
          // FIRST: Always check original vendor model value - if it contains make+model, split it
          // This is the most reliable source of truth - ALWAYS enforce split regardless of LLM output
          if (modelValue) {
            const vendorSplit = this.splitMakeModel(modelValue);
            console.log(`   🔍 Split result from vendor value:`, vendorSplit);
            if (vendorSplit.make && vendorSplit.model) {
              console.log(`   ✂️  Vendor model value contains make+model - splitting: "${modelValue}" → Make="${vendorSplit.make}", Model="${vendorSplit.model}"`);
              
              // ALWAYS set Make if:
              // 1. It's empty, OR
              // 2. Current Model still contains the make name (indicating split didn't happen properly)
              const makeNeedsSet = !currentMake || 
                currentMake === '' ||
                (currentModel && currentModel.toLowerCase().includes(vendorSplit.make.toLowerCase()));
              
              if (makeNeedsSet) {
                row['Make*'] = vendorSplit.make;
                console.log(`   ✅ Set Make*: "${vendorSplit.make}" (was "${currentMake}")`);
                if (!row['_reasons']) row['_reasons'] = [];
                if (!row['_reasons'].includes('MAKE_FROM_VENDOR_SPLIT')) {
                  row['_reasons'].push('MAKE_FROM_VENDOR_SPLIT');
                }
              }
              
              // ALWAYS fix Model if:
              // 1. It's empty, OR
              // 2. It contains the make name, OR
              // 3. It matches the unsplit vendor value (exact or case-insensitive)
              const modelNeedsFix = !currentModel || 
                currentModel === '' ||
                currentModel.toLowerCase().includes(vendorSplit.make.toLowerCase()) ||
                currentModel === modelValue ||
                currentModel.toLowerCase() === modelValue.toLowerCase();
              
              if (modelNeedsFix) {
                row['Model'] = vendorSplit.model;
                console.log(`   ✅ Fixed Model: "${vendorSplit.model}" (was "${currentModel}")`);
                if (!row['_reasons']) row['_reasons'] = [];
                if (!row['_reasons'].includes('MODEL_FROM_VENDOR_SPLIT')) {
                  row['_reasons'].push('MODEL_FROM_VENDOR_SPLIT');
                }
                }
            } else {
              console.log(`   ⚠️  Vendor model value "${modelValue}" could not be split`);
            }
          } else {
            console.log(`   ⚠️  No vendor model value found (fieldMap.model: "${fieldMap.model || 'null'}")`);
          }
          
          // ALSO: Check current Model value - if it contains make+model, split it even if vendor value wasn't found
          if (currentModel && !currentMake) {
            const currentModelSplit = this.splitMakeModel(currentModel);
            console.log(`   🔍 Split result from current Model:`, currentModelSplit);
            if (currentModelSplit.make && currentModelSplit.model) {
              console.log(`   ✂️  Current Model contains make+model - splitting: "${currentModel}" → Make="${currentModelSplit.make}", Model="${currentModelSplit.model}"`);
              row['Make*'] = currentModelSplit.make;
              row['Model'] = currentModelSplit.model;
                if (!row['_reasons']) row['_reasons'] = [];
              if (!row['_reasons'].includes('MAKE_MODEL_FROM_CURRENT')) {
                row['_reasons'].push('MAKE_MODEL_FROM_CURRENT');
                }
              }
          }
          
          // SECOND: Use pre_hints if vendor split didn't work or to fill gaps (only if preHintsBatch exists)
          if (idx < preHintsBatch.length) {
            const preHints = preHintsBatch[idx];
            const hasSplitValues = preHints.make && preHints.make.trim() && preHints.model && preHints.model.trim();
            
            if (hasSplitValues) {
              console.log(`   ✂️  Pre-hints contains split values - using as backup`);
              
              // Set Make from pre_hints if still empty
              if (!row['Make*'] || row['Make*'].trim() === '') {
              row['Make*'] = preHints.make;
                console.log(`   ✅ Set Make* from pre_hints: "${preHints.make}"`);
              if (!row['_reasons']) row['_reasons'] = [];
              if (!row['_reasons'].includes('MAKE_FROM_PRE_HINTS')) {
                row['_reasons'].push('MAKE_FROM_PRE_HINTS');
              }
              }
              
              // Fix Model from pre_hints if it still contains make or matches vendor value
              const currentModelAfterVendorFix = String(row['Model'] || '').trim();
              if (!currentModelAfterVendorFix || 
                  currentModelAfterVendorFix.toLowerCase().includes(preHints.make.toLowerCase()) ||
                  (modelValue && (currentModelAfterVendorFix === modelValue || currentModelAfterVendorFix.toLowerCase() === modelValue.toLowerCase()))) {
                row['Model'] = preHints.model;
                console.log(`   ✅ Fixed Model from pre_hints: "${preHints.model}" (was "${currentModelAfterVendorFix}")`);
                      if (!row['_reasons']) row['_reasons'] = [];
                      if (!row['_reasons'].includes('MODEL_FROM_PRE_HINTS')) {
                        row['_reasons'].push('MODEL_FROM_PRE_HINTS');
                  }
                }
              }
            }
            
            console.log(`   ✅ After enforcement: Make*="${row['Make*'] || ''}", Model="${row['Model'] || ''}"`);
          
          // FINAL FALLBACK: Direct split check on both current Model AND original vendor value
          // This catches cases where pre_hints and enforcement might not have worked
          const finalMake = String(row['Make*'] || '').trim();
          const finalModel = String(row['Model'] || '').trim();
          
          // Try multiple ways to get vendor model value
          let vendorModelValue = '';
          if (fieldMap.model) {
            vendorModelValue = originalRow[fieldMap.model] ? String(originalRow[fieldMap.model]).trim() : '';
            if (!vendorModelValue) {
              const modelColLower = fieldMap.model.toLowerCase();
              for (const [key, value] of Object.entries(originalRow)) {
                if (key.toLowerCase() === modelColLower && value) {
                  vendorModelValue = String(value).trim();
                  break;
                }
              }
            }
          }
          
          // Check if Make is still empty - if so, try to split from either current Model or vendor value
          if (!finalMake || finalMake === '') {
            // First priority: Check original vendor value (most reliable)
            if (vendorModelValue) {
              const vendorSplit = this.splitMakeModel(vendorModelValue);
              console.log(`   🔧 FINAL FALLBACK: Vendor value split result:`, vendorSplit);
              if (vendorSplit.make && vendorSplit.model) {
                console.log(`   🔧 FINAL FALLBACK (vendor): Splitting "${vendorModelValue}" → Make="${vendorSplit.make}", Model="${vendorSplit.model}"`);
                row['Make*'] = vendorSplit.make;
                // Only update Model if it's empty or still contains the make
                if (!finalModel || finalModel.toLowerCase().includes(vendorSplit.make.toLowerCase()) || finalModel === vendorModelValue) {
                  row['Model'] = vendorSplit.model;
                }
                  if (!row['_reasons']) row['_reasons'] = [];
                if (!row['_reasons'].includes('MAKE_MODEL_FINAL_FALLBACK_VENDOR')) {
                  row['_reasons'].push('MAKE_MODEL_FINAL_FALLBACK_VENDOR');
                }
              }
            }
            
            // Second priority: Check current Model value if vendor split didn't work
            if ((!row['Make*'] || row['Make*'].trim() === '') && finalModel) {
              const modelSplit = this.splitMakeModel(finalModel);
              console.log(`   🔧 FINAL FALLBACK: Current Model split result:`, modelSplit);
              if (modelSplit.make && modelSplit.model) {
                console.log(`   🔧 FINAL FALLBACK (current): Splitting "${finalModel}" → Make="${modelSplit.make}", Model="${modelSplit.model}"`);
                row['Make*'] = modelSplit.make;
                row['Model'] = modelSplit.model;
                if (!row['_reasons']) row['_reasons'] = [];
                if (!row['_reasons'].includes('MAKE_MODEL_FINAL_FALLBACK_CURRENT')) {
                  row['_reasons'].push('MAKE_MODEL_FINAL_FALLBACK_CURRENT');
                  }
              }
            }
          } else if (finalModel && vendorModelValue) {
            // Make is set but Model might still contain make - check and fix
            const modelSplit = this.splitMakeModel(finalModel);
            if (modelSplit.make && modelSplit.model && modelSplit.make.toLowerCase() === finalMake.toLowerCase()) {
              // Model still contains the make - fix it
              if (finalModel.toLowerCase().includes(finalMake.toLowerCase())) {
                console.log(`   🔧 FINAL FALLBACK (fix model): Model "${finalModel}" still contains make "${finalMake}" → fixing to "${modelSplit.model}"`);
                row['Model'] = modelSplit.model;
                if (!row['_reasons']) row['_reasons'] = [];
                if (!row['_reasons'].includes('MODEL_FIXED_FINAL_FALLBACK')) {
                  row['_reasons'].push('MODEL_FIXED_FINAL_FALLBACK');
                }
              }
            }
          }

          // Guardrail: Never overwrite explicit vendor fields with title extraction
          // This ensures "fill if blank" logic is maintained
          console.log(`\n🔧 Step 1: Enforcing fill-if-blank logic...`);
          row = this.enforceFillIfBlankLogic(row, fieldMap);

        // Post-LLM backfill and deterministic enforcement
        console.log(`\n🔧 Step 2: Post-LLM backfill (date extraction, vehicle title parsing)...`);
        row = this.postLLMBackfill(row, originalRow, fieldMap);
        
        console.log(`\n🔧 Step 3: Enforcing mandatory fields...`);
        row = this.enforceMandatoryFields(row, originalRow, fieldMap);

        // CRITICAL FINAL STEP: Enforce make/model split AFTER all other processing
        // This ensures split values are NEVER overwritten by any other logic
        console.log(`\n🔧 Step 4: FINAL make/model split enforcement (runs after all processing)...`);
        row = this.enforceMakeModelSplitFinal(row, originalRow, fieldMap);

        console.log(`\n✅ Final Normalized Row ${idx + 1}:`);
        console.log(`   Contact Date: "${row['Contact Date (DD-MM-YYYY)*'] || ''}"`);
        console.log(`   First Name: "${row['First Name*'] || ''}"`);
        console.log(`   Last Name: "${row['Last Name'] || ''}"`);
        console.log(`   Mobile: "${row['Mobile Number*'] || ''}"`);
        console.log(`   Email: "${row['Email ID'] || ''}"`);
        console.log(`   Make: "${row['Make*'] || ''}"`);
        console.log(`   Model: "${row['Model'] || ''}"`);
        console.log(`   Variant: "${row['Variant'] || ''}"`);
        console.log(`   Year: "${row['Year'] || ''}"`);
        console.log(`   Fuel: "${row['Fuel'] || ''}"`);
        console.log(`   Transmission: "${row['Transmission'] || ''}"`);
        console.log(`   Color: "${row['Color'] || ''}"`);
        console.log(`   Confidence: ${row['_confidence_overall'] || 0}`);
        console.log(`   Reasons: ${JSON.stringify(row['_reasons'] || [])}`);

          return row;
        });

        console.log(`\n✅ Post-processing completed for ${validatedData.length} row(s)`);

      console.log(`\n═══════════════════════════════════════════════════════════`);
      console.log(`✅ NORMALIZATION COMPLETED SUCCESSFULLY`);
      console.log(`═══════════════════════════════════════════════════════════`);
      
        // Pass 2: verification retry focused on mandatory fields (single extra attempt)
        const mandatoryMissing = (rows: any[]) => rows.some(r => !String(r['Make*']||'').trim() || !String(r['Model']||'').trim() || !String(r[this.FIRST_NAME_HEADER]||'').trim() || !/^\d{10}$/.test(String(r[this.MOBILE_HEADER]||'').replace(/\D/g,'')));
        let finalData = validatedData as NormalizedRow[];
        
        const missingFields = finalData.map((r, idx) => {
          const missing: string[] = [];
          if (!String(r['Make*']||'').trim()) missing.push('Make');
          if (!String(r['Model']||'').trim()) missing.push('Model');
          if (!String(r[this.FIRST_NAME_HEADER]||'').trim()) missing.push('First Name');
          const phone = String(r[this.MOBILE_HEADER]||'').replace(/\D/g,'');
          if (!/^\d{10}$/.test(phone)) missing.push('Mobile');
          return { row: idx + 1, missing };
        }).filter(m => m.missing.length > 0);
        
        if (missingFields.length > 0) {
          console.log(`\n⚠️  Missing mandatory fields detected:`);
          missingFields.forEach(m => {
            console.log(`   Row ${m.row}: Missing ${m.missing.join(', ')}`);
          });
        }
        
        if (mandatoryMissing(finalData)) {
          console.log(`\n🔄 Retrying normalization for mandatory fields...`);
          const retryResponse = await this.withTimeout(this.client.responses.create({
            model: this.model,
            input: [
              { role: 'system', content: NORMALIZE_SYSTEM_PROMPT },
              {
                role: 'user',
                content: 'Retry normalization focusing on mandatory fields (Mobile Number*, Make*, Model, First Name*). Return ONLY JSON array.\n\nInput:\n' + JSON.stringify({
                  target_headers: targetHeaders,
                  field_map_hint: fieldMap,
                  rows: sanitizedBatch
                })
              },
            ],
            text: { format: this.toTextFormat(this.getNormalizeResponseFormat(targetHeaders)), verbosity: 'low' },
            reasoning: { effort: 'minimal' },
            max_output_tokens: AI_NORMALIZE_MAX_TOKENS as any,
          } as any), AI_TIMEOUT_MS, 'AI normalize retry timed out');

          const retryContent = this.extractContentAsString(retryResponse);
          const retryJsonText = this.extractFirstJson(retryContent);
          const retryData = JSON.parse(retryJsonText);
          if (Array.isArray(retryData)) {
            finalData = retryData.map((row: any, idx: number) => {
              if (typeof row !== 'object' || row === null) return this.createEmptyRow();
              const originalRow = sanitizedBatch[idx] || {};
              if (!Array.isArray(row["_reasons"])) row["_reasons"] = [];
              row = this.enforceFillIfBlankLogic(row, fieldMap);
              row = this.postLLMBackfill(row, originalRow, fieldMap);
              row = this.enforceMandatoryFields(row, originalRow, fieldMap);
              
              // Normalize email addresses (fix common typos)
              if (row["Email ID"]) {
                row["Email ID"] = this.normalizeEmail(String(row["Email ID"]));
              }
              
              return row;
            });
          }
        }

        // Recalculate missing fields after potential retry
        const finalMissingFields = finalData.map((r, idx) => {
          const missing: string[] = [];
          if (!String(r['Make*']||'').trim()) missing.push('Make');
          if (!String(r['Model']||'').trim()) missing.push('Model');
          if (!String(r[this.FIRST_NAME_HEADER]||'').trim()) missing.push('First Name');
          const phone = String(r[this.MOBILE_HEADER]||'').replace(/\D/g,'');
          if (!/^\d{10}$/.test(phone)) missing.push('Mobile');
          return { row: idx + 1, missing };
        }).filter(m => m.missing.length > 0);

        console.log(`\n═══════════════════════════════════════════════════════════`);
        console.log(`📊 NORMALIZATION SUMMARY`);
        console.log(`═══════════════════════════════════════════════════════════`);
        console.log(`✅ Total rows normalized: ${finalData.length}`);
        console.log(`📈 Success rate: ${finalData.length > 0 ? ((finalData.length - finalMissingFields.length) / finalData.length * 100).toFixed(1) : 0}%`);
        if (finalMissingFields.length > 0) {
          console.log(`⚠️  Rows with missing fields: ${finalMissingFields.length}`);
        }
        console.log(`\n📋 Final Output Sample (first row):`);
        if (finalData.length > 0) {
          const sample = { ...finalData[0] };
          delete sample._confidence_overall;
          delete sample._reasons;
          console.log(JSON.stringify(sample, null, 2));
        }
        console.log(`\n═══════════════════════════════════════════════════════════\n`);

        return finalData as NormalizedRow[];
      } catch (error: any) {
        // Handle rate limit errors (429) with longer backoff
        if (error.response?.status === 429 || error.message?.includes('rate limit')) {
          console.log('Rate limit hit during normalization, waiting 5 seconds...');
          await this.sleep(5000);
          return this.callGPTNormalize(targetHeaders, fieldMap, batch, retries - 1);
        }
        
      // Do not fallback to Chat Completions for GPT-5 Nano; Responses API only
      console.error('AI normalize error: ' + error);
      throw new Error(`AI normalization error: ${error.message || error}`);
    }
  }

  private normalizeEmail(email: string): string {
    // Use the comprehensive email normalization from validation.ts
    // This ensures consistent email handling across all normalization paths
    // Handles ALL typo issues: domain typos, TLD typos, whitespace, missing @, etc.
    return validateEmail(email);
  }

  /**
   * Parse and format date from various formats to DD-MM-YYYY
   * Handles dates with time, removes time portion, and formats to DD-MM-YYYY
   * @param dateValue - Date value from vendor data (can be string, Date object, or number)
   * @returns Formatted date string in DD-MM-YYYY format, or empty string if invalid
   */
  private formatDateToDDMMYYYY(dateValue: any): string {
    console.log(`  🔄 formatDateToDDMMYYYY called with:`, dateValue, `(type: ${typeof dateValue})`);
    if (!dateValue) {
      console.log(`  ❌ Empty dateValue`);
      return "";
    }
    
    let dateStr = String(dateValue).trim();
    if (!dateStr) {
      console.log(`  ❌ Empty dateStr after conversion`);
      return "";
    }
    
    console.log(`  📝 Initial dateStr: "${dateStr}"`);
    
    // Remove day of week prefix if present (e.g., "Wednesday,", "Mon,", "Monday,")
    dateStr = dateStr.replace(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun),?\s+/i, '');
    console.log(`  📝 After removing day of week: "${dateStr}"`);
    
    // Remove time portion if present (e.g., "2024-03-15 14:30:00", "2:35 PM", "14:30:00")
    // Handle various time formats: "2:35 PM", "14:30:00", "2:35:45 PM", etc.
    // First, try to match and remove time patterns
    dateStr = dateStr.replace(/\s+\d{1,2}:\d{2}(:\d{2})?\s*(AM|PM|am|pm)?/i, ''); // Remove time like "2:35 PM" or "14:30:00"
    // Also handle space/T separators for ISO-like formats
    dateStr = dateStr.split(/\s+|T/)[0];
    console.log(`  📝 After removing time: "${dateStr}"`);
    
    // Try parsing as Excel date number (Excel stores dates as numbers)
    if (!isNaN(Number(dateStr)) && Number(dateStr) > 0) {
      try {
        // Excel date epoch starts from 1900-01-01, but JavaScript Date uses 1970-01-01
        // Excel dates are days since 1900-01-01, but there's a bug: Excel treats 1900 as a leap year
        // So we need to adjust: Excel date 1 = 1899-12-30
        const excelEpoch = new Date(1899, 11, 30); // December 30, 1899
        const excelDate = excelEpoch.getTime() + (Number(dateStr) - 1) * 86400000;
        const date = new Date(excelDate);
        if (!isNaN(date.getTime())) {
          const day = String(date.getDate()).padStart(2, '0');
          const month = String(date.getMonth() + 1).padStart(2, '0');
          const year = date.getFullYear();
          const result = `${day}-${month}-${year}`;
          console.log(`  ✅ Parsed as Excel date number: "${dateStr}" → "${result}"`);
          return result;
        }
      } catch (e) {
        // Continue to other parsing methods
      }
    }
    
    // Try parsing as ISO date string (YYYY-MM-DD)
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [year, month, day] = dateStr.split('-');
      const result = `${day}-${month}-${year}`;
      console.log(`  ✅ Parsed as YYYY-MM-DD: "${dateStr}" → "${result}"`);
      return result;
    }
    
    // Try parsing as DD-MM-YYYY
    if (/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) {
      console.log(`  ✅ Already in DD-MM-YYYY format: "${dateStr}"`);
      return dateStr; // Already in correct format
    }
    
    // Try parsing as DD/MM/YYYY
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) {
      const [day, month, year] = dateStr.split('/');
      const result = `${day}-${month}-${year}`;
      console.log(`  ✅ Parsed as DD/MM/YYYY: "${dateStr}" → "${result}"`);
      return result;
    }
    
    // Try parsing as MM/DD/YYYY (US format) - check if first part > 12
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(dateStr)) {
      const parts = dateStr.split('/');
      const first = parseInt(parts[0], 10);
      const second = parseInt(parts[1], 10);
      if (first > 12 && first <= 31) {
        // First part > 12, so it's DD/MM/YYYY
        const day = parts[0].padStart(2, '0');
        const month = parts[1].padStart(2, '0');
        return `${day}-${month}-${parts[2]}`;
      } else if (second > 12 && second <= 31) {
        // Second part > 12, so it's MM/DD/YYYY
        const day = parts[1].padStart(2, '0');
        const month = parts[0].padStart(2, '0');
        return `${day}-${month}-${parts[2]}`;
      }
    }
    
    // Try parsing as YYYY/MM/DD
    if (/^\d{4}\/\d{2}\/\d{2}$/.test(dateStr)) {
      const [year, month, day] = dateStr.split('/');
      return `${day}-${month}-${year}`;
    }
    
    // Try parsing as DD-MMM-YYYY or DD-Mon-YYYY (e.g., "16-Oct-2025", "16-Oct-2025")
    const mmmDatePattern = /^(\d{1,2})[-/](\w{3})[-/](\d{4})$/i;
    if (mmmDatePattern.test(dateStr)) {
      try {
        const match = dateStr.match(mmmDatePattern);
        if (match) {
          const day = match[1].padStart(2, '0');
          const monthStr = match[2].toLowerCase();
          const year = match[3];
          
          // Map month abbreviations to numbers
          const monthMap: Record<string, string> = {
            'jan': '01', 'feb': '02', 'mar': '03', 'apr': '04',
            'may': '05', 'jun': '06', 'jul': '07', 'aug': '08',
            'sep': '09', 'oct': '10', 'nov': '11', 'dec': '12'
          };
          
          const month = monthMap[monthStr];
          if (month) {
            const result = `${day}-${month}-${year}`;
            console.log(`  ✅ Parsed as DD-MMM-YYYY: "${dateStr}" → "${result}"`);
            return result;
          }
        }
      } catch (e) {
        // Continue to next method
      }
    }
    
    // Try parsing text-based date formats: "1 jan 2001", "01 January 2025", "Jan 2 2023", "nov 3 2022"
    // Map full month names and abbreviations to numbers (shared across patterns)
          const monthMap: Record<string, string> = {
            'january': '01', 'jan': '01',
            'february': '02', 'feb': '02',
            'march': '03', 'mar': '03',
            'april': '04', 'apr': '04',
            'may': '05',
            'june': '06', 'jun': '06',
            'july': '07', 'jul': '07',
            'august': '08', 'aug': '08',
            'september': '09', 'sep': '09', 'sept': '09',
            'october': '10', 'oct': '10',
            'november': '11', 'nov': '11',
            'december': '12', 'dec': '12'
          };
          
    // Pattern 1: "D MMM YYYY" or "DD MMM YYYY" (e.g., "1 jan 2001", "01 January 2024", "2 January 2024", "6 Jan 2024", "18 Nov 2024", "20 November 2024")
    // More flexible: allows 3+ characters for month (handles "Jan", "January", "November", etc.)
    const dayMonthYearPattern1 = /^(\d{1,2})\s+([a-z]{3,})\s+(\d{4})$/i;
    if (dayMonthYearPattern1.test(dateStr)) {
      try {
        const match = dateStr.match(dayMonthYearPattern1);
        if (match) {
          const day = match[1].padStart(2, '0');
          const monthStr = match[2].toLowerCase();
          const year = match[3];
          
          // Check if month name matches (try full match first, then partial match)
          let month = monthMap[monthStr];
          if (!month) {
            // Try to find matching month by checking if monthStr starts with any month name
            for (const [key, value] of Object.entries(monthMap)) {
              if (monthStr.startsWith(key) || key.startsWith(monthStr)) {
                month = value;
                break;
              }
            }
          }
          
          if (month) {
            const result = `${day}-${month}-${year}`;
            console.log(`  ✅ Parsed as D MMM YYYY: "${dateStr}" → "${result}"`);
            return result;
          }
        }
      } catch (e) {
        // Continue to next method
      }
    }
    
    // Pattern 2: "MMM D YYYY" or "MMMM D YYYY" (e.g., "Jan 2 2023", "January 2 2023", "Jan 01 2024", "December 01 2024", "Dec 11 2024")
    // Also handles: "Wednesday, November 12, 2025" (day of week already removed above)
    // More flexible: allows 3+ characters for month and optional comma
    const monthDayYearPattern = /^([a-z]{3,})\s+(\d{1,2}),?\s+(\d{4})$/i;
    if (monthDayYearPattern.test(dateStr)) {
      try {
        const match = dateStr.match(monthDayYearPattern);
        if (match) {
          const monthStr = match[1].toLowerCase();
          const day = match[2].padStart(2, '0');
          const year = match[3];
          
          // Check if month name matches (try full match first, then partial match)
          let month = monthMap[monthStr];
          if (!month) {
            // Try to find matching month by checking if monthStr starts with any month name
            for (const [key, value] of Object.entries(monthMap)) {
              if (monthStr.startsWith(key) || key.startsWith(monthStr)) {
                month = value;
                break;
              }
            }
          }
          
          if (month) {
            const result = `${day}-${month}-${year}`;
            console.log(`  ✅ Parsed as MMM D YYYY: "${dateStr}" → "${result}"`);
            return result;
          }
        }
      } catch (e) {
        // Continue to next method
      }
    }
    
    // Try using JavaScript Date constructor (handles many formats)
    try {
      const date = new Date(dateStr);
      if (!isNaN(date.getTime())) {
        const day = String(date.getDate()).padStart(2, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const year = date.getFullYear();
        // Validate year is reasonable (1900-2100)
        if (year >= 1900 && year <= 2100) {
          const result = `${day}-${month}-${year}`;
          console.log(`  ✅ Parsed via Date constructor: "${dateStr}" → "${result}"`);
          return result;
        }
      }
    } catch (e) {
      // Continue
    }
    
    // If all parsing attempts fail, return empty string
    console.log(`  ❌ formatDateToDDMMYYYY: All parsing attempts failed for "${dateStr}"`);
    return "";
  }

  private validatePersonalField(value: string, fieldType: string): string {
    if (!value || typeof value !== 'string') {
      return "";
    }
    
    const valueLower = value.toLowerCase().trim();
    
    // Company/website indicators
    const companyIndicators = [".com", ".in", ".net", ".org", "trade", "wale", "company", "ltd", "pvt", "corp", "www", "http"];
    
    if (fieldType === "first_name" || fieldType === "last_name") {
      // Reject if contains company indicators
      if (companyIndicators.some(indicator => valueLower.includes(indicator))) {
        return "";
      }
      // Reject if looks like a website/email
      if (value.includes("@") || valueLower.includes("www") || valueLower.includes("http")) {
        return "";
      }
    }
    
    return value.trim();
  }

  private createEmptyRow(): NormalizedRow {
    const row: any = {};
    for (const header of SCHEMA_COLUMNS) {
      row[header] = "";
    }
    row["_confidence_overall"] = 0;
    row["_reasons"] = [];
    return row as NormalizedRow;
  }

  private computeConfidenceFromValidation(row: any): number {
    let confidence = 1.0;
    const issues: string[] = [];

    // Check required fields
    const requiredFields = [this.FIRST_NAME_HEADER, this.MOBILE_HEADER, 'Make*'];
    for (const field of requiredFields) {
      if (!row[field] || String(row[field]).trim() === '') {
        confidence -= 0.08;
        issues.push('MISSING_' + field.replace(/[^A-Za-z]/g, '_').toUpperCase());
      }
    }

    // Check phone validation
    if (row[this.MOBILE_HEADER] && !/^\d{10}$/.test(String(row[this.MOBILE_HEADER]).replace(/\D/g, ''))) {
      confidence -= 0.08;
      issues.push('INVALID_PHONE');
    }

    // Check email validation (normalize first)
    if (row['Email ID']) {
      const normalizedEmail = this.normalizeEmail(String(row['Email ID']));
      if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      confidence -= 0.08;
      issues.push('INVALID_EMAIL');
      } else if (normalizedEmail) {
        // Update row with normalized email
        row['Email ID'] = normalizedEmail;
      }
    }

    // Check pincode validation
    if (row['Pincode'] && !/^\d{6}$/.test(String(row['Pincode']).replace(/\D/g, ''))) {
      confidence -= 0.08;
      issues.push('INVALID_PINCODE');
    }

    // Check year validation
    if (row['Year'] && (Number(row['Year']) < 1950 || Number(row['Year']) > 2035)) {
      confidence -= 0.08;
      issues.push('INVALID_YEAR');
    }

    // Check enum validations
    const fuelTypes = ['', 'Petrol', 'Diesel', 'CNG', 'Electric', 'Hybrid'];
    if (row['Fuel'] && !fuelTypes.includes(row['Fuel'])) {
      confidence -= 0.08;
      issues.push('FUEL_NOT_IN_ENUM');
    }

    const transmissionTypes = ['', 'MT', 'AMT', 'AT', 'CVT', 'DCT', 'DSG'];
    if (row['Transmission'] && !transmissionTypes.includes(row['Transmission'])) {
      confidence -= 0.08;
      issues.push('TRANSMISSION_NOT_IN_ENUM');
    }

    // Include existing reasons
    if (row['_reasons'] && Array.isArray(row['_reasons'])) {
      issues.push(...row['_reasons']);
    }

    // Update reasons array
    row['_reasons'] = [...new Set(issues)];

    return Math.max(0, Math.min(1, confidence));
  }

  private enforceFillIfBlankLogic(row: any, fieldMap: Record<string, string>): any {
    // Only fill blank targets from vehicle_title extraction
    // Never overwrite explicit vendor fields
    const vehicleTitleField = fieldMap.vehicle_title;
    if (!vehicleTitleField || !row[vehicleTitleField]) {
      return row;
    }

    const vehicleTitle = String(row[vehicleTitleField]).trim();
    if (!vehicleTitle) {
      return row;
    }

    // Extract components from vehicle title
    const extracted = this.extractVehicleComponents(vehicleTitle);
    
    // Only fill fields that are currently empty
    const fieldsToFill = ['Year', 'Make*', 'Model', 'Variant', 'Fuel', 'Transmission', 'Color'];
    
    for (const field of fieldsToFill) {
      if (!row[field] || String(row[field]).trim() === '') {
        if (extracted[field.toLowerCase()]) {
          row[field] = extracted[field.toLowerCase()];
        }
      }
    }

    return row;
  }

  private postLLMBackfill(row: any, originalRow: Record<string, any>, fieldMap: Record<string, string>): any {
    // Extract date from vendor row if Contact Date is blank
    const contactDateHeader = 'Contact Date (DD-MM-YYYY)*';
    const currentDateValue = row[contactDateHeader] || '';
    
    // Debug logging
    console.log(`  🔍 postLLMBackfill: Extracting date and vehicle components`);
    console.log(`     Current Contact Date: "${currentDateValue}"`);
    console.log(`     Field Map Date Column: "${fieldMap.date || 'null'}"`);
    console.log(`     Available vendor columns: ${Object.keys(originalRow).join(', ')}`);
    
    // Always try to extract date, even if AI provided something (in case AI format is wrong)
    // But prefer AI value if it's already in DD-MM-YYYY format
    let extractedDate = '';
    let dateSource = '';
    
    // Check field_map.date first
    const dateCol = fieldMap.date;
    console.log('  - Checking field_map.date:', dateCol);
    if (dateCol && originalRow[dateCol]) {
      console.log(`  - Found date in mapped column "${dateCol}":`, originalRow[dateCol]);
      const formattedDate = this.formatDateToDDMMYYYY(originalRow[dateCol]);
      console.log(`  - Formatted date:`, formattedDate);
      if (formattedDate) {
        extractedDate = formattedDate;
        dateSource = 'DATE_BACKFILL_FROM_MAPPED';
        console.log(`✅ Date extracted from mapped column: ${formattedDate}`);
      }
    } else {
      console.log('  - No date in field_map.date or value is empty');
    }
    
    // If not found via field_map, scan for date-like columns in vendor row
    if (!extractedDate) {
      // First, try direct match for "Added Date" (most common)
      if (originalRow['Added Date']) {
        const formattedDate = this.formatDateToDDMMYYYY(originalRow['Added Date']);
        if (formattedDate) {
          extractedDate = formattedDate;
          dateSource = 'DATE_BACKFILL_FROM_DIRECT_MATCH';
          console.log(`📅 Direct match: Found "Added Date" column with value "${originalRow['Added Date']}" → "${formattedDate}"`);
        }
      }
      
      const dateColumnPatterns = [
        /added\s*date/i,
        /addeddate/i,
        /added_date/i,
        /^date$/i,
        /^Date$/,
        /^DATE$/,
        /created\s*date/i,
        /createddate/i,
        /created_date/i,
        /enquiry\s*date/i,
        /enquirdate/i,
        /lead\s*date/i,
        /leaddate/i,
        /date\s*added/i,
        /dateadded/i,
        /submission\s*date/i,
        /submissiondate/i,
        /entry\s*date/i,
        /entrydate/i,
        /timestamp/i,
        /updated\s*date/i,
        /updateddate/i,
        /follow\s*up\s*date/i,
        /followup\s*date/i,
      ];
      
      // First, try pattern matching on column names
      for (const [key, value] of Object.entries(originalRow)) {
        if (!value) continue;
        const keyLower = String(key).toLowerCase();
        for (const pattern of dateColumnPatterns) {
          if (pattern.test(keyLower)) {
            const formattedDate = this.formatDateToDDMMYYYY(value);
            if (formattedDate) {
              extractedDate = formattedDate;
              dateSource = 'DATE_BACKFILL_FROM_SCAN';
              console.log(`📅 Extracted date from column "${key}": "${value}" → "${formattedDate}"`);
              break;
            }
          }
        }
        if (extractedDate) break; // Found date, stop scanning
      }
      
      // If still not found, scan ALL columns for date-like values (more aggressive)
      if (!extractedDate) {
        for (const [key, value] of Object.entries(originalRow)) {
          if (!value) continue;
          const strValue = String(value).trim();
          // Check if value looks like a date (has date patterns)
          const datePattern = /(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})|(\d{4}[-\/]\d{1,2}[-\/]\d{1,2})/;
          if (datePattern.test(strValue)) {
            const formattedDate = this.formatDateToDDMMYYYY(value);
            if (formattedDate) {
              extractedDate = formattedDate;
              dateSource = 'DATE_BACKFILL_FROM_VALUE_SCAN';
              console.log(`📅 Extracted date from value in column "${key}": "${value}" → "${formattedDate}"`);
              break;
            }
          }
        }
      }
    }
    
    // Use extracted date if:
    // 1. Current value is empty, OR
    // 2. Current value is not in DD-MM-YYYY format (AI might have returned wrong format)
    if (extractedDate) {
      const currentIsValid = /^\d{2}-\d{2}-\d{4}$/.test(String(currentDateValue).trim());
      console.log(`  - extractedDate: ${extractedDate}, currentDateValue: ${currentDateValue}, currentIsValid: ${currentIsValid}`);
      if (!currentDateValue || !currentIsValid) {
        row[contactDateHeader] = extractedDate;
        console.log(`✅ Setting Contact Date to: ${extractedDate}`);
        if (!row['_reasons']) {
          row['_reasons'] = [];
        }
        if (!row['_reasons'].includes(dateSource)) {
          row['_reasons'].push(dateSource);
        }
      } else {
        console.log(`  - Keeping existing date value: ${currentDateValue}`);
      }
    } else {
      console.log('  - ⚠️ No date extracted from vendor row');
      console.log('  - Available columns:', Object.keys(originalRow).join(', '));
      console.log('  - Sample values:', Object.entries(originalRow).slice(0, 5).map(([k, v]) => `${k}: ${v}`).join(', '));
    }

    // Find the source title value from the original row
    const titleCol = fieldMap.vehicle_title;
    if (!titleCol) {
      return row;
    }

    const sourceTitle = originalRow[titleCol];
    if (!sourceTitle || String(sourceTitle).trim() === '') {
      return row;
    }

    // Parse the title
    const parsed = this.extractVehicleComponents(String(sourceTitle));

    // Map of target fields to parsed keys
    const fieldMappings = [
      { target: 'Make*', parsed: 'make' },
      { target: 'Model', parsed: 'model' },
      { target: 'Variant', parsed: 'variant' },
      { target: 'Fuel', parsed: 'fuel' },
      { target: 'Transmission', parsed: 'transmission' },
      { target: 'Color', parsed: 'color' },
      { target: 'Year', parsed: 'year' },
    ];

    let filledAny = false;

    // Only fill blanks, never overwrite LLM values
    for (const mapping of fieldMappings) {
      if (!row[mapping.target] || String(row[mapping.target]).trim() === '') {
        if (parsed[mapping.parsed]) {
          row[mapping.target] = parsed[mapping.parsed];
          filledAny = true;
          
          // Add backfill reason
          if (!row['_reasons']) {
            row['_reasons'] = [];
          }
          row['_reasons'].push('TITLE_BACKFILL_' + mapping.parsed.toUpperCase());
        }
      }
    }

    // Optionally append to Notes
    if (filledAny && row['Notes']) {
      row['Notes'] = row['Notes'] + ' (from title)';
    }

    return row;
  }


  private extractVehicleComponents(vehicleTitle: string): Record<string, string> {
    const components: Record<string, string> = {};
    const titleLower = vehicleTitle.toLowerCase();
    
    // Extract year (4 digits at start or anywhere)
    const yearMatch = vehicleTitle.match(/\b(19|20)\d{2}\b/);
    if (yearMatch) {
      components.year = yearMatch[0];
    }

    // Land Rover specific extraction (check first for more specific patterns)
    if (titleLower.includes('range rover')) {
      components.make = 'Range Rover';
      // Extract Range Rover models
      const rangeRoverModels = [
        'sport', 'evoque', 'velar', 'sv', 'autobiography'
      ];
      for (const model of rangeRoverModels) {
        if (titleLower.includes(model)) {
          components.model = `Range Rover ${model.charAt(0).toUpperCase() + model.slice(1)}`;
          break;
        }
      }
      // If no specific model found, use "Range Rover" as model
      if (!components.model) {
        components.model = 'Range Rover';
      }
    } else if (titleLower.includes('land rover range')) {
      // Special case: "Land Rover Range" should be treated as "Range Rover"
      components.make = 'Range Rover';
      const rangeRoverModels = [
        'sport', 'evoque', 'velar', 'sv', 'autobiography'
      ];
      for (const model of rangeRoverModels) {
        if (titleLower.includes(model)) {
          components.model = `Range Rover ${model.charAt(0).toUpperCase() + model.slice(1)}`;
          break;
        }
      }
      // If no specific model found, use "Range Rover" as model
      if (!components.model) {
        components.model = 'Range Rover';
      }
    } else if (titleLower.includes('land rover')) {
      components.make = 'Land Rover';
      // Extract Land Rover models
      const landRoverModels = [
        'discovery sport', 'discovery', 'defender', 'freelander', 'lr2', 'lr3', 'lr4'
      ];
      for (const model of landRoverModels) {
        if (titleLower.includes(model)) {
          // Handle multi-word models properly
          if (model.includes(' ')) {
            components.model = model.split(' ').map(word => 
              word.charAt(0).toUpperCase() + word.slice(1)
            ).join(' ');
          } else {
            components.model = model.charAt(0).toUpperCase() + model.slice(1);
          }
          break;
        }
      }
    }

    // Extract make and model with better patterns (only if Land Rover not found)
    if (!components.make) {
    const makes = [
      'Maruti Suzuki', 'Hyundai', 'Tata Motors', 'Tata', 'Mahindra', 'Toyota', 'Honda', 'Kia', 'Skoda', 
      'MG', 'Volkswagen', 'Renault', 'Nissan', 'Jeep', 'BMW', 'Mercedes-Benz', 'Audi', 
      'Volvo', 'Citroen', 'Fiat', 'Ford', 'Maruti', 'Suzuki'
    ];

    for (const make of makes) {
      if (titleLower.includes(make.toLowerCase())) {
        components.make = canonicalizeMakeName(make) || make;
        
        // Extract model after make
        const makeIndex = titleLower.indexOf(make.toLowerCase());
        const afterMake = vehicleTitle.substring(makeIndex + make.length).trim();
        
        // Model patterns: look for next word/number sequence
        const modelMatch = afterMake.match(/^([A-Za-z0-9\s\+\-\(\)]+?)(?:\s+[A-Z]{2,}|\s+\d+\.?\d*|$)/);
        if (modelMatch && modelMatch[1].trim().length > 1) {
          components.model = modelMatch[1].trim();
        }
        break;
        }
      }
    }

    // Additional Land Rover model extraction (for cases where make is already identified)
    if (components.make === 'Land Rover' && !components.model) {
      const landRoverModels = [
        'discovery sport', 'discovery', 'defender', 'freelander', 'lr2', 'lr3', 'lr4'
      ];
      for (const model of landRoverModels) {
        if (titleLower.includes(model)) {
          // Handle multi-word models properly
          if (model.includes(' ')) {
            components.model = model.split(' ').map(word => 
              word.charAt(0).toUpperCase() + word.slice(1)
            ).join(' ');
          } else {
            components.model = model.charAt(0).toUpperCase() + model.slice(1);
          }
          break;
        }
      }
    }

    // Additional Range Rover model extraction (for cases where make is already identified)
    if (components.make === 'Range Rover' && !components.model) {
      const rangeRoverModels = [
        'sport', 'evoque', 'velar', 'sv', 'autobiography'
      ];
      for (const model of rangeRoverModels) {
        if (titleLower.includes(model)) {
          components.model = `Range Rover ${model.charAt(0).toUpperCase() + model.slice(1)}`;
          break;
        }
      }
      // If no specific model found, use "Range Rover" as model
      if (!components.model) {
        components.model = 'Range Rover';
      }
    }

    // Extract variant (patterns with parentheses, plus, version numbers)
    const variantPatterns = [
      /(SX\(O\)|ZXi\+|ZX\+|VXi\+|VDi\+|Titanium\(O\)|Z8L|Creative\+|ZX|SX|VX|LXi|VXi|VDi|Titanium|Prestige|Prime|Grand|Limited|X\-Line)/i,
      /([A-Z]\d+[A-Z]?[^\s]*)/i, // Patterns like V6, E5, etc.
    ];

    for (const pattern of variantPatterns) {
      const match = vehicleTitle.match(pattern);
      if (match && match[1]) {
        components.variant = match[1];
        break;
      }
    }

    // Extract fuel type
    const fuelMatch = vehicleTitle.match(/\b(Petrol|Diesel|CNG|Electric|Hybrid)\b/i);
    if (fuelMatch) {
      components.fuel = fuelMatch[1];
    }

    // Extract transmission with alias mapping
    const transPatterns = [
      { pattern: /\b(M[TX]|AMT|AT|CVT|DCT|DSG)\b/i, map: (t: string) => t.toUpperCase() },
      { pattern: /\b(ivt|iVT)\b/i, map: () => 'CVT' },
      { pattern: /\b(imt|iMT)\b/i, map: () => 'MT' },
      { pattern: /\bDCA\b/i, map: () => 'AT' },
      { pattern: /\b(Manual)\b/i, map: () => 'MT' },
      { pattern: /\b(Automatic)\b/i, map: () => 'AT' },
    ];

    for (const transPattern of transPatterns) {
      const match = vehicleTitle.match(transPattern.pattern);
      if (match) {
        components.transmission = transPattern.map(match[1] || match[0]);
        break;
      }
    }

    // Extract color (common colors, case-insensitive, anywhere in title)
    const colors = ['White', 'Black', 'Red', 'Blue', 'Silver', 'Grey', 'Gray', 'Green', 'Yellow', 'Orange', 'Brown', 'Pearl', 'Metallic'];
    for (const color of colors) {
      if (titleLower.includes(color.toLowerCase())) {
        components.color = color;
        break;
      }
    }

    return components;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  isAvailable(): boolean {
    return this.client !== null;
  }

  private extractText(response: any): string {
    if (response?.output_text) {
      return String(response.output_text).trim();
    }
    if (Array.isArray(response?.output)) {
      const texts: string[] = [];
      for (const item of response.output) {
        if (Array.isArray(item.content)) {
          for (const content of item.content) {
            if (content.type === 'text' && content.text) {
              texts.push(content.text);
            }
          }
        }
      }
      if (texts.length) {
        return texts.join('\\n').trim();
      }
    }
    if (Array.isArray(response?.choices)) {
      const text = response.choices[0]?.message?.content;
      if (text) {
        return String(text).trim();
      }
    }
    return '';
  }

  // Map legacy json_schema objects to Responses API text.format shape
  private toTextFormat(format: any): any {
    if (!format || typeof format !== 'object') return format;
    // Handle { type: 'json_schema', json_schema: { name, strict, schema } }
    if (format.type === 'json_schema' && format.json_schema) {
      const f = format.json_schema;
      return {
        type: 'json_schema',
        name: f.name || 'OutputObject',
        strict: !!f.strict,
        schema: f.schema,
      };
    }
    // Handle already-normalized format with type/name/schema
    if (format.type === 'json_schema' && (format.name || format.schema)) {
      return format;
    }
    // Pass-through for json_object or others
    return format;
  }

  private extractContentAsString(response: any): string {
    if (typeof response?.output_text === 'string' && response.output_text.trim()) {
      return response.output_text.trim();
    }

    const contents = Array.isArray(response?.output)
      ? response.output.flatMap((item: any) => Array.isArray(item?.content) ? item.content : [])
      : [];

    const textParts: string[] = [];

    for (const c of contents) {
      if ((c?.type === 'output_text' || c?.type === 'text') && typeof c?.text === 'string') {
        textParts.push(c.text);
        continue;
      }

      if (c?.type && String(c.type).toLowerCase().includes('json')) {
        const jsonLike = (c as any).json ?? (c as any).parsed ?? (c as any).data ?? (c as any).output ?? (c as any).object;
        if (jsonLike !== undefined) {
          try {
            if (typeof jsonLike === 'object') return JSON.stringify(jsonLike);
            if (typeof jsonLike === 'string') return jsonLike.trim();
          } catch (_) { /* ignore */ }
        }
      }

      if (c?.type === 'tool_result') {
        const toolPayload = (c as any).result ?? (c as any).content ?? (c as any).output;
        if (toolPayload) {
          if (typeof toolPayload === 'object') return JSON.stringify(toolPayload);
          if (typeof toolPayload === 'string' && toolPayload.trim()) return toolPayload.trim();
        }
      }
    }

    if (textParts.length) return textParts.join('\n').trim();

    const legacy = response?.choices?.[0]?.message?.content;
    if (typeof legacy === 'string' && legacy.trim()) return legacy.trim();

    return '';
  }

  // ---------------------
  // Deterministic post-pass helpers to guarantee must-have fields when present
  // ---------------------

  private extractFirstValidIndianPhoneFromText(text: string): string {
    if (!text) return '';
    // Find all digit sequences length >= 10, normalize 91/0 prefixes, return first valid 10-digit
    const candidates = String(text).match(/\d[\d\s\-\(\)\+]{8,}\d/g) || [];
    for (const raw of candidates) {
      let digits = raw.replace(/\D/g, '');
      if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
      if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
      if (digits.length === 10) return digits;
    }
    return '';
  }

  private scanRowForPhone(originalRow: Record<string, any>): string {
    for (const value of Object.values(originalRow)) {
      const phone = this.extractFirstValidIndianPhoneFromText(String(value ?? ''));
      if (phone) return phone;
    }
    return '';
  }

  /**
   * Use LLM to intelligently identify name columns based on headers and sample data
   */
  private async identifyNameColumnWithLLM(
    columns: string[],
    rowsPayload: string[][]
  ): Promise<string | null> {
    try {
      // Prepare sample data (first 10 rows max)
      const sampleRows = rowsPayload.slice(0, Math.min(10, rowsPayload.length)).map((row, idx) => {
        const rowObj: Record<string, string> = {};
        columns.forEach((col, colIdx) => {
          rowObj[col] = String(row[colIdx] || '').trim();
        });
        return rowObj;
      });

      const prompt = `You are analyzing a spreadsheet to identify which column contains person names (buyer names, customer names, contact names).

Column Headers: ${JSON.stringify(columns)}

Sample Data (first ${sampleRows.length} rows):
${JSON.stringify(sampleRows, null, 2)}

MANDATORY TASK: Return a JSON object with this exact structure:
{
  "nameColumn": "exact column name from the headers array above, or null if no name column found"
}

CRITICAL: YOU MUST CHECK HEADERS FIRST, BEFORE LOOKING AT DATA!

REJECT THESE COLUMNS IMMEDIATELY (they are NOT buyer names):
- "Name of Source", "Name of Source", "Source Name", "Lead Source", "Channel Name", "Sub Source"
- Any column containing "source", "channel", "lead", "campaign", "portal", "website" in the header
- These columns contain company/website names, NOT person names

STEP 1: IMMEDIATELY CHECK THE COLUMN HEADERS ARRAY (in priority order)
Priority order (highest to lowest):
1. Columns with "Buyer" → "Name Of the Buyer", "Buyer Name", "Buyer's Name" → HIGHEST PRIORITY
2. Columns with "Customer" → "Customer Name", "Name Of Customer"
3. Columns with "Contact" + "First Name" → "Contact Da First Name*", "Contact First Name"
4. Columns with "First Name" → "First Name*", "First Name* (40 Characters)"  
5. Columns with "Name Of" + person indicator → "Name Of the Buyer", "Name Of Customer", "Name Of Person"
6. Other name columns → "Name", "Full Name", "Name Of 1", "Name of S"

If you find ANY header that clearly indicates a buyer/person name field, return THAT EXACT header name immediately
DO NOT return null if a clear buyer name header exists, even if the sample data is empty
Empty cells mean nothing - the HEADER is what matters

STEP 2: ONLY IF NO CLEAR HEADER EXISTS, analyze data content
- Look for columns with person names in the sample data
- Person names: "Abdul", "Vijay Kadam", "Suman", "Sri M Raghava", "P Subba V", etc.
- REJECT data that looks like company names: "CarWale.com", "OLX", "Facebook", etc.

PRIORITY ORDER (MUST FOLLOW):
1. Header contains "Buyer" → RETURN IT IMMEDIATELY (e.g., "Name Of the Buyer")
2. Header contains "Customer" → RETURN IT IMMEDIATELY
3. Header contains "First Name" or "Contact Da First Name" → RETURN IT IMMEDIATELY  
4. Header contains "Name" → RETURN IT IMMEDIATELY  
5. Data content shows person names → RETURN THAT COLUMN

RETURN THE EXACT COLUMN NAME AS IT APPEARS IN THE HEADERS ARRAY.
DO NOT return null if a clear buyer name header exists in the headers array.
DO NOT return "Name of Source" or similar source/channel columns - these are NOT buyer names.`;

      console.log('🔍 LLM Name Column Identification');
      console.log('  - Columns available:', columns);
      console.log('  - Sample rows count:', sampleRows.length);
      console.log('  - First sample row:', JSON.stringify(sampleRows[0], null, 2));
      
      if (!this.client) {
        console.warn('⚠️ LLM client not initialized');
        return null;
      }
      
      const response = await this.withTimeout(
        this.client.responses.create({
          model: this.model,
          input: [
            { role: 'user', content: prompt }
          ],
          text: { format: { type: 'json_object' }, verbosity: 'low' },
          reasoning: { effort: 'minimal' },
          max_output_tokens: 200 as any,
        } as any),
        AI_TIMEOUT_MS,
        'LLM name column identification timed out'
      );

      const content = this.extractContentAsString(response);
      if (!content) {
        console.warn('LLM returned no content for name column identification');
        return null;
      }

      const jsonText = this.extractFirstJson(content);
      const result = JSON.parse(jsonText);
      
      console.log('📋 LLM Response:', JSON.stringify(result, null, 2));
      console.log('LLM name column identification result:', result);
      
      // If LLM returned null but we have clear name headers, force identification
      if (!result.nameColumn || result.nameColumn === null) {
        console.log('⚠️ LLM returned null, checking headers directly...');
        console.log('  - All columns:', columns);
        // Direct header check - if header clearly says "First Name", "Name", etc., use it
        const nameHeaderPatterns = [
          /first\s*name/i,
          /contact\s*da\s*first\s*name/i,
          /^name\s*of/i,
          /customer\s*name/i,
          /buyer\s*name/i,
          /contact\s*name/i,
          /^name\s*$/i,
          /full\s*name/i
        ];
        
        for (const col of columns) {
          const colStr = String(col || '').trim();
          console.log(`  - Checking column: "${colStr}"`);
          if (nameHeaderPatterns.some(pattern => {
            const matches = pattern.test(colStr);
            if (matches) console.log(`    ✅ Matched pattern: ${pattern}`);
            return matches;
          })) {
            console.log(`✅ Found name column via direct header check: "${colStr}"`);
            return colStr;
          }
        }
        console.log('⚠️ No name column found even after direct header check');
        return null;
      }
      
      if (result.nameColumn && typeof result.nameColumn === 'string') {
        const nameCol = result.nameColumn.trim();
        // Verify the column exists in the columns array
        if (columns.includes(nameCol)) {
          console.log(`✅ LLM identified name column: "${nameCol}"`);
          return nameCol;
        }
        // Try case-insensitive match
        const matchedCol = columns.find(col => col.toLowerCase().trim() === nameCol.toLowerCase());
        if (matchedCol) {
          console.log(`✅ LLM identified name column (case-insensitive match): "${matchedCol}"`);
          return matchedCol;
        }
        console.log(`⚠️ LLM returned "${nameCol}" but it doesn't match any column headers`);
      } else {
        console.log('⚠️ LLM did not identify any name column');
      }

      return null;
    } catch (error: any) {
      console.error('Error using LLM to identify name column:', error);
      return null;
    }
  }

  private scanRowForName(originalRow: Record<string, any>): string {
    // Expanded name hints to catch variations like "Contact Da First Name", "Name Of 1", etc.
    const nameHints = [
      'name', 'customer', 'buyer', 'lead', 'contact', 
      'firstname', 'first_name', 'first name', 'fname',
      'lastname', 'last_name', 'last name', 'lname',
      'fullname', 'full_name', 'full name',
      'person', 'person name', 'person_name',
      'client', 'client name', 'client_name',
      'name of', 'name of 1', 'name of s', 'name of customer'
    ];
    
    for (const [key, value] of Object.entries(originalRow)) {
      const k = String(key).toLowerCase().trim();
      const valueStr = String(value ?? '').trim();
      
      // Check if column name contains any name hint
      if (nameHints.some(hint => k.includes(hint.toLowerCase()))) {
        // Skip if value is empty or looks like a header/placeholder
        if (!valueStr || valueStr.length === 0 || 
            valueStr.toLowerCase() === 'name' || 
            valueStr.toLowerCase() === 'first name' ||
            valueStr.toLowerCase() === 'last name') {
          continue;
        }
        
        const cleaned = this.validatePersonalField(valueStr, 'first_name');
        if (cleaned && cleaned.length > 0) {
          // Split name and return first token as First Name
          const parts = cleaned.trim().split(/\s+/);
          const first = parts[0] || '';
          if (first && first.length > 1) { // At least 2 characters
            return first;
          }
        }
      }
    }
    return '';
  }

  private extractMakeModelFromRow(originalRow: Record<string, any>, fieldMap: Record<string, string>): { make?: string; model?: string } {
    // Prefer vehicle_title if mapped
    const titleCol = fieldMap?.vehicle_title;
    const titleVal = titleCol ? originalRow[titleCol] : undefined;
    const sources: string[] = [];
    if (titleVal) sources.push(String(titleVal));
    // Also consider explicit columns if present
    if (fieldMap?.make && originalRow[fieldMap.make]) sources.push(String(originalRow[fieldMap.make]));
    if (fieldMap?.model && originalRow[fieldMap.model]) sources.push(String(originalRow[fieldMap.model]));
    // Fallback: concatenate row
    if (sources.length === 0) {
      sources.push(Object.values(originalRow).map(v => String(v ?? '')).join(' '));
    }
    for (const s of sources) {
      const parts = this.extractVehicleComponents(s);
      if (parts.make || parts.model) {
        return { make: parts.make, model: parts.model };
      }
    }
    return {};
  }

  private enforceMandatoryFields(row: any, originalRow: Record<string, any>, fieldMap: Record<string, string>): any {
    if (!Array.isArray(row._reasons)) row._reasons = [];

    // Phone
    if (!row[this.MOBILE_HEADER] || String(row[this.MOBILE_HEADER]).trim() === '') {
      const phone = this.scanRowForPhone(originalRow);
      if (phone) {
        row[this.MOBILE_HEADER] = phone;
        row._reasons.push('POSTPASS_BACKFILL_PHONE');
      }
    }

    // Make/Model - Only fill if truly empty (don't override separation results)
    if (!row['Make*'] || (!row['Model'] && !row['Model*'])) {
      const { make, model } = this.extractMakeModelFromRow(originalRow, fieldMap || {} as any);
      if (!row['Make*'] && make) {
        row['Make*'] = make;
        row._reasons.push('POSTPASS_BACKFILL_MAKE');
      }
      // Only fill Model if both Model and Model* are empty (preserve separation results)
      if (!row['Model'] && !row['Model*'] && model) {
        row['Model'] = model;
        row._reasons.push('POSTPASS_BACKFILL_MODEL');
      }
    }

    // Special case: If make is Land Rover or Range Rover but model is missing, extract model
    if (row['Make*']?.trim() && !row['Model']?.trim()) {
      const make = row['Make*'].trim();
      if (make === "Land Rover" || make === "Range Rover") {
        console.log(`🔍 DEBUG: Found ${make} make but missing model, attempting extraction...`);
        const { model } = this.extractMakeModelFromRow(originalRow, fieldMap || {} as any);
        if (model) {
          row['Model'] = model;
          row._reasons.push('POSTPASS_BACKFILL_LANDROVER_MODEL');
          console.log(`✅ DEBUG: Successfully extracted ${make} model: "${model}"`);
        } else {
          console.log(`❌ DEBUG: Failed to extract ${make} model from row:`, originalRow);
        }
      }
    }

    // First Name
    if (!row[this.FIRST_NAME_HEADER] || String(row[this.FIRST_NAME_HEADER]).trim() === '') {
      const first = this.scanRowForName(originalRow);
      if (first) {
        row[this.FIRST_NAME_HEADER] = first;
        row._reasons.push('POSTPASS_BACKFILL_FIRST_NAME');
      }
    }

    return row;
  }

  // CRITICAL FINAL ENFORCEMENT: This runs AFTER all other processing to ensure make/model split is NEVER overwritten
  private enforceMakeModelSplitFinal(row: any, originalRow: Record<string, any>, fieldMap: Record<string, string>): any {
    if (!Array.isArray(row._reasons)) row._reasons = [];
    
    // Get the original vendor model value - this is the source of truth
    // Try multiple ways to get the vendor model value (handle different column name formats)
    let vendorModelValue = '';
    if (fieldMap.model) {
      // Try exact match first
      vendorModelValue = originalRow[fieldMap.model] ? String(originalRow[fieldMap.model]).trim() : '';
      // If empty, try case-insensitive match
      if (!vendorModelValue) {
        const modelColLower = fieldMap.model.toLowerCase();
        for (const [key, value] of Object.entries(originalRow)) {
          if (key.toLowerCase() === modelColLower && value) {
            vendorModelValue = String(value).trim();
            break;
          }
        }
      }
    }
    
    if (!vendorModelValue) {
      // Even if vendor value not found, check current Model for make+model
      const currentModel = String(row['Model'] || '').trim();
      const currentMake = String(row['Make*'] || '').trim();
      if (currentModel && !currentMake) {
        const modelSplit = this.splitMakeModel(currentModel);
        if (modelSplit.make && modelSplit.model) {
          console.log(`   ✂️  FINAL ENFORCEMENT (no vendor value): Current Model contains make+model - splitting: "${currentModel}" → Make="${modelSplit.make}", Model="${modelSplit.model}"`);
          row['Make*'] = modelSplit.make;
          row['Model'] = modelSplit.model;
          if (!row._reasons.includes('FINAL_ENFORCEMENT_NO_VENDOR')) {
            row._reasons.push('FINAL_ENFORCEMENT_NO_VENDOR');
          }
        }
      }
      return row; // No vendor model value to check
    }
    
    const currentMake = String(row['Make*'] || '').trim();
    const currentModel = String(row['Model'] || '').trim();
    
    console.log(`   🔍 FINAL ENFORCEMENT: Checking vendor model value "${vendorModelValue}"`);
    console.log(`      Current Make: "${currentMake}", Current Model: "${currentModel}"`);
    
    // ALWAYS check if vendor model value contains make+model and split it
    const vendorSplit = this.splitMakeModel(vendorModelValue);
    
    if (vendorSplit.make && vendorSplit.model) {
      console.log(`   ✂️  FINAL ENFORCEMENT: Vendor value contains make+model - splitting: "${vendorModelValue}" → Make="${vendorSplit.make}", Model="${vendorSplit.model}"`);
      
      // ALWAYS set Make if:
      // 1. It's empty, OR
      // 2. Current Model still contains the make name (indicating split didn't happen)
      const makeNeedsSet = !currentMake || 
        (currentModel && currentModel.toLowerCase().includes(vendorSplit.make.toLowerCase()));
      
      if (makeNeedsSet) {
        row['Make*'] = vendorSplit.make;
        console.log(`   ✅ FINAL ENFORCEMENT: Set Make*="${vendorSplit.make}"`);
        if (!row._reasons.includes('FINAL_ENFORCEMENT_MAKE')) {
          row._reasons.push('FINAL_ENFORCEMENT_MAKE');
        }
      }
      
      // ALWAYS fix Model if:
      // 1. It's empty, OR
      // 2. It contains the make name, OR
      // 3. It matches the unsplit vendor value
      const modelNeedsFix = !currentModel || 
        currentModel.toLowerCase().includes(vendorSplit.make.toLowerCase()) ||
        currentModel === vendorModelValue ||
        currentModel.toLowerCase() === vendorModelValue.toLowerCase();
      
      if (modelNeedsFix) {
        row['Model'] = vendorSplit.model;
        console.log(`   ✅ FINAL ENFORCEMENT: Fixed Model="${vendorSplit.model}" (was "${currentModel}")`);
        if (!row._reasons.includes('FINAL_ENFORCEMENT_MODEL')) {
          row._reasons.push('FINAL_ENFORCEMENT_MODEL');
        }
      }
    } else {
      // Vendor value doesn't contain make+model, but check if current Model does
      if (currentModel && !currentMake) {
        const modelSplit = this.splitMakeModel(currentModel);
        if (modelSplit.make && modelSplit.model) {
          console.log(`   ✂️  FINAL ENFORCEMENT: Current Model contains make+model - splitting: "${currentModel}" → Make="${modelSplit.make}", Model="${modelSplit.model}"`);
          row['Make*'] = modelSplit.make;
          row['Model'] = modelSplit.model;
          if (!row._reasons.includes('FINAL_ENFORCEMENT_MODEL_SPLIT')) {
            row._reasons.push('FINAL_ENFORCEMENT_MODEL_SPLIT');
          }
        }
      }
    }
    
    console.log(`   ✅ FINAL ENFORCEMENT: After enforcement - Make*="${row['Make*'] || ''}", Model="${row['Model'] || ''}"`);
    
    return row;
  }

  // Helper function to robustly split Make and Model from combined string
  private splitMakeModel(value: string): { make: string | null; model: string | null } {
    if (!value || !value.trim()) {
      return { make: null, model: null };
    }

    const trimmedValue = value.trim();
    const lowerValue = trimmedValue.toLowerCase();

    // First attempt: strict alias match with word boundaries
    const detected = matchMakeInText(trimmedValue);
    if (detected && detected.start === 0) {
      const modelPart = trimmedValue.substring(detected.end).trim();
      if (modelPart) {
        return {
          make: canonicalizeMakeName(detected.canonical),
          model: modelPart,
        };
      }
    }

    // Fallback: allow manufacturer with no space before model (e.g., "HyundaiCreta")
    for (const manufacturer of KNOWN_MAKES) {
      const lowerManufacturer = manufacturer.toLowerCase();
      if (lowerValue.startsWith(lowerManufacturer) && trimmedValue.length > manufacturer.length) {
        const remainder = trimmedValue.substring(manufacturer.length).trim();
        if (remainder) {
          return {
            make: canonicalizeMakeName(manufacturer),
            model: remainder,
          };
        }
      }
    }

    return { make: null, model: null };
  }

  // Build deterministic hints from the original row (no hallucination)
  private buildPreHints(originalRow: Record<string, any>, fieldMap: Record<string, string>) {
    console.log(`\n🔍 buildPreHints called`);
    console.log(`   fieldMap.model: "${fieldMap?.model || 'null'}"`);
    console.log(`   fieldMap.make: "${fieldMap?.make || 'null'}"`);
    console.log(`   Original row keys: ${Object.keys(originalRow).join(', ')}`);
    
    const phone = this.scanRowForPhone(originalRow);
    const name = this.scanRowForName(originalRow);

    let make: string | undefined;
    let model: string | undefined;
    const titleCol = fieldMap?.vehicle_title;
    const titleVal = titleCol ? originalRow[titleCol] : undefined;
    if (titleVal) {
      console.log(`   📦 Found vehicle_title: "${titleVal}"`);
      const parts = this.extractVehicleComponents(String(titleVal));
      make = parts.make || make;
      model = parts.model || model;
      console.log(`   📦 Extracted from title - make: "${make}", model: "${model}"`);
    }
    if (!make && fieldMap?.make && originalRow[fieldMap.make]) {
      make = String(originalRow[fieldMap.make]);
      console.log(`   ✅ Found make from field_map.make: "${make}"`);
    }
    
    // CRITICAL: Check if model field contains both make and model - if so, split it
    if (fieldMap?.model && originalRow[fieldMap.model]) {
      const modelValue = String(originalRow[fieldMap.model]).trim();
      console.log(`   🔍 Checking model field value: "${modelValue}"`);
      
      // Use robust splitting function
      const splitResult = this.splitMakeModel(modelValue);
      
      if (splitResult.make && splitResult.model) {
            console.log(`   ✂️  SPLITTING DETECTED: "${modelValue}"`);
        console.log(`      → Manufacturer: "${splitResult.make}"`);
        console.log(`      → Model: "${splitResult.model}"`);
        
            // Only set make if it's not already set
            if (!make) {
          make = splitResult.make;
              console.log(`      ✅ Set make: "${make}"`);
            } else {
              console.log(`      ⚠️  Make already set to "${make}", not overwriting`);
            }
        
        // Always set model to the split result
        model = splitResult.model;
            console.log(`      ✅ Set model: "${model}"`);
      } else {
      // If no split happened and model is not set, use the original value
      if (!model) {
        model = modelValue;
        console.log(`   ⚠️  No split found, using original model value: "${model}"`);
        } else {
        console.log(`   ℹ️  Model already set from vehicle_title: "${model}"`);
        }
      }
    } else {
      console.log(`   ⚠️  No model field found (fieldMap.model: ${fieldMap?.model || 'null'})`);
    }

    const result = {
      phone,
      first_name: name || '',
      make: make || '',
      model: model || ''
    };
    
    console.log(`   📤 Returning pre_hints:`, JSON.stringify(result, null, 2));
    return result;
  }

  private extractFirstJson(text: string): string {
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return trimmed;
    }
    const objMatch = trimmed.match(/\\{[\\s\\S]*\\}/);
    if (objMatch) return objMatch[0];
    const arrMatch = trimmed.match(/\\[[\\s\\S]*\\]/);
    if (arrMatch) return arrMatch[0];
    return trimmed;
  }
}
