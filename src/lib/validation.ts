import { NormalizedRow, ValidationIssue, FUEL_TYPES, TRANSMISSION_TYPES } from '@/types';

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

/**
 * Comprehensive email normalization that handles ALL typo issues
 * Fixes common domain typos, TLD typos, whitespace issues, and validates format
 */
function normalizeEmailAddress(email: string): string {
  if (!email || typeof email !== 'string') {
    return "";
  }
  
  // Step 1: Basic cleaning - trim and lowercase
  let normalized = email.trim().toLowerCase();
  
  // Step 2: Remove all whitespace (spaces, tabs, newlines) from email
  normalized = normalized.replace(/\s+/g, '');
  
  // Step 3: Fix missing @ symbol (if email looks like it's missing @)
  // Only if it contains a common domain name without @
  if (!normalized.includes('@')) {
    // Try to insert @ before common domain names
    const commonDomains = ['gmail', 'yahoo', 'hotmail', 'outlook', 'rediffmail', 'icloud', 'protonmail'];
    for (const domain of commonDomains) {
      const regex = new RegExp(`(\\w+)${domain}\\.`, 'i');
      if (regex.test(normalized)) {
        normalized = normalized.replace(regex, `$1@${domain}.`);
        break;
      }
    }
  }
  
  // Step 4: Fix double dots and extra dots
  normalized = normalized.replace(/\.{2,}/g, '.'); // Replace multiple dots with single dot
  normalized = normalized.replace(/\.@/g, '@'); // Fix .@ to @
  normalized = normalized.replace(/@\./g, '@'); // Fix @. to @
  
  // Step 5: Fix common domain name typos (comprehensive list)
  const domainFixes: Array<[RegExp, string]> = [
    // Gmail variations
    [/@gmail\.come(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.coma(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.comm(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.co(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.con(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmail\.c0m(\s|$|[^a-z0-9])/gi, '@gmail.com$1'], // Zero instead of O
    [/@gmail\.c0(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmai1\.com(\s|$|[^a-z0-9])/gi, '@gmail.com$1'], // 1 instead of l
    [/@gma1l\.com(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    [/@gmai\.com(\s|$|[^a-z0-9])/gi, '@gmail.com$1'], // Missing l
    [/@gma\.com(\s|$|[^a-z0-9])/gi, '@gmail.com$1'], // Missing il
    [/@gmai1\.co(\s|$|[^a-z0-9])/gi, '@gmail.com$1'],
    
    // Yahoo variations
    [/@yahoo\.co(\s|$|[^a-z0-9])/gi, '@yahoo.com$1'],
    [/@yahoo\.co\.in(\s|$|[^a-z0-9])/gi, '@yahoo.com$1'],
    [/@yahoo\.con(\s|$|[^a-z0-9])/gi, '@yahoo.com$1'],
    [/@yahoo\.come(\s|$|[^a-z0-9])/gi, '@yahoo.com$1'],
    [/@yaho\.com(\s|$|[^a-z0-9])/gi, '@yahoo.com$1'], // Missing o
    
    // Hotmail variations
    [/@hotmail\.co(\s|$|[^a-z0-9])/gi, '@hotmail.com$1'],
    [/@hotmail\.co\.in(\s|$|[^a-z0-9])/gi, '@hotmail.com$1'],
    [/@hotmail\.con(\s|$|[^a-z0-9])/gi, '@hotmail.com$1'],
    [/@hotmail\.come(\s|$|[^a-z0-9])/gi, '@hotmail.com$1'],
    [/@hotmai\.com(\s|$|[^a-z0-9])/gi, '@hotmail.com$1'], // Missing l
    
    // Outlook variations
    [/@outlook\.co(\s|$|[^a-z0-9])/gi, '@outlook.com$1'],
    [/@outlook\.co\.in(\s|$|[^a-z0-9])/gi, '@outlook.com$1'],
    [/@outlook\.con(\s|$|[^a-z0-9])/gi, '@outlook.com$1'],
    [/@outlook\.come(\s|$|[^a-z0-9])/gi, '@outlook.com$1'],
    
    // Rediffmail variations
    [/@rediffmail\.co(\s|$|[^a-z0-9])/gi, '@rediffmail.com$1'],
    [/@rediffmail\.co\.in(\s|$|[^a-z0-9])/gi, '@rediffmail.com$1'],
    [/@rediffmail\.con(\s|$|[^a-z0-9])/gi, '@rediffmail.com$1'],
    
    // Other common domains
    [/@icloud\.co(\s|$|[^a-z0-9])/gi, '@icloud.com$1'],
    [/@protonmail\.co(\s|$|[^a-z0-9])/gi, '@protonmail.com$1'],
  ];
  
  for (const [pattern, replacement] of domainFixes) {
    normalized = normalized.replace(pattern, replacement);
  }
  
  // Step 6: Fix generic TLD typos at the end (only if it's the final TLD, not part of .co.in, .co.uk, etc.)
  // Match .co, .con, .come, .coma, .comm, .c0m, .c0 at the end or before whitespace
  // But NOT if followed by another dot (like .co.in)
  const tldFixes: Array<[RegExp, string]> = [
    [/\.come(\s|$|[^a-z0-9])/gi, '.com$1'], // .come → .com
    [/\.coma(\s|$|[^a-z0-9])/gi, '.com$1'], // .coma → .com
    [/\.comm(\s|$|[^a-z0-9])/gi, '.com$1'], // .comm → .com
    [/\.con(\s|$|[^a-z0-9])/gi, '.com$1'],  // .con → .com
    [/\.c0m(\s|$|[^a-z0-9])/gi, '.com$1'],  // .c0m → .com (zero instead of O)
    [/\.c0(\s|$|[^a-z0-9])/gi, '.com$1'],   // .c0 → .com
    // .co → .com (but be careful with .co.in, .co.uk, etc.)
    // Only replace .co if it's not followed by a dot and another TLD
    [/\.co(\s|$|[^a-z0-9.])/gi, '.com$1'], // .co → .com (but not .co.in)
  ];
  
  for (const [pattern, replacement] of tldFixes) {
    normalized = normalized.replace(pattern, replacement);
  }
  
  // Step 7: Remove any trailing invalid characters
  normalized = normalized.replace(/[^a-zA-Z0-9._%+-@]+$/g, '');
  
  // Step 8: Validate with comprehensive email regex pattern
  // RFC 5322 compliant pattern (simplified but robust)
  const emailPattern = /^[a-zA-Z0-9]([a-zA-Z0-9._-]*[a-zA-Z0-9])?@[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/;
  
  if (emailPattern.test(normalized)) {
    return normalized.trim();
  }
  
  return "";
}

export function validateEmail(email: string): string {
  return normalizeEmailAddress(email);
}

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

export function validateDate(dateVal: any): string {
  if (!dateVal) return "";
  
  try {
    // Handle string dates
    const dateStr = String(dateVal);
    
    // Try common formats
    const formats = [
      { pattern: /^\d{2}-\d{2}-\d{4}$/, format: 'DD-MM-YYYY' },
      { pattern: /^\d{2}\/\d{2}\/\d{4}$/, format: 'DD/MM/YYYY' },
      { pattern: /^\d{4}-\d{2}-\d{2}$/, format: 'YYYY-MM-DD' },
      { pattern: /^\d{2}-\d{2}-\d{2}$/, format: 'DD-MM-YY' },
      { pattern: /^\d{2}\/\d{2}\/\d{2}$/, format: 'DD/MM/YY' }
    ];
    
    for (const { pattern, format } of formats) {
      if (pattern.test(dateStr)) {
        // Convert to DD-MM-YYYY format
        const parts = dateStr.split(/[-\/]/);
        if (format === 'YYYY-MM-DD') {
          return `${parts[2]}-${parts[1]}-${parts[0]}`;
        } else if (format.includes('YY') && parts[2].length === 2) {
          const year = parseInt(parts[2]) > 50 ? `19${parts[2]}` : `20${parts[2]}`;
          return `${parts[0]}-${parts[1]}-${year}`;
        } else {
          return `${parts[0]}-${parts[1]}-${parts[2]}`;
        }
      }
    }
    
    return "";
  } catch (error) {
    return "";
  }
}

export function validatePersonalField(value: string, fieldType: string): string {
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

export function validateRow(row: NormalizedRow): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  
  // Check mandatory fields
  if (!row["First Name*"]?.trim()) {
    issues.push({
      row_index: 0, // Will be set by caller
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
  
  // Check email format (using comprehensive validation that handles typos)
  const email = row["Email ID"];
  if (email) {
    // Use validateEmail which normalizes and validates emails
    // It handles all typo issues: domain typos, TLD typos, whitespace, etc.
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

export function validateYear(year: string): string {
  if (!year) return "";
  
  const yearNum = parseInt(year);
  if (yearNum >= 1950 && yearNum <= 2035) {
    return year;
  }
  return "";
}

export function clampEnum(value: string, allowed: readonly string[]): string {
  const val = (value || "").trim();
  return allowed.includes(val) ? val : "";
}
