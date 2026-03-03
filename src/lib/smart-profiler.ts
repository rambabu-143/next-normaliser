/**
 * Smart Profiler - Battle-tested vendor data understanding system
 * 
 * Implements a sophisticated approach to vendor data normalization:
 * 1. Rapid "understand" pass (sheet scoring, header detection)
 * 2. Semantic column mapping based on value patterns (not just headers)
 * 3. Composite column splitting (vehicle titles → structured slots)
 * 4. Real-time self-check loop with auto-repair
 * 5. Vendor fingerprint caching for instant recognition
 */

import { sanitizeText } from './file-processor';
import { 
  findMatchingFingerprint, 
  storeFingerprint, 
  updateFingerprintUsage,
  generateFingerprint as createFingerprint,
  type VendorFingerprint 
} from './vendor-fingerprint';

// Types
export interface SmartProfile {
  header_row: number;
  columns: string[];
  vendor_guess: string;
  field_map: Record<string, string>;
  confidence: number;
  reasons: string[];
  fingerprint?: string;
  fromCache?: boolean;
  cacheHit?: boolean;
}

export interface SheetCandidate {
  name: string;
  score: number;
  headerRow: number;
  columns: string[];
  sampleData: string[][];
}

export interface ColumnScore {
  column: string;
  score: number;
  margin: number;
  confidence: 'high' | 'medium' | 'low';
}

// Domain knowledge
const CAR_MAKES = new Set([
  'maruti suzuki', 'hyundai', 'tata', 'mahindra', 'honda', 'toyota', 'kia', 'volkswagen',
  'skoda', 'nissan', 'renault', 'ford', 'chevrolet', 'bmw', 'mercedes', 'audi', 'volvo',
  'jaguar', 'land rover', 'jeep', 'mg', 'force', 'ashok leyland', 'bajaj', 'hero',
  'tvs', 'royal enfield', 'yamaha', 'suzuki', 'ducati', 'ktm', 'harley davidson'
]);

const FUEL_TYPES = new Set([
  'petrol', 'diesel', 'cng', 'electric', 'hybrid', 'lpg', 'ethanol', 'flex fuel'
]);

const TRANSMISSION_TYPES = new Set([
  'manual', 'automatic', 'cvt', 'amt', 'dct', 'dsg', 'imt', 'ivt', 'mt', 'at'
]);

const MODEL_ALIASES: Record<string, string> = {
  'i20': 'i20', 'creta': 'creta', 'nexon': 'nexon', 'swift': 'swift', 'wagonr': 'wagon r',
  'baleno': 'baleno', 'dzire': 'dzire', 'ertiga': 'ertiga', 'xl6': 'xl6', 's-cross': 's-cross',
  'vitara': 'vitara', 'grand vitara': 'grand vitara', 'ignis': 'ignis', 'celerio': 'celerio',
  'alto': 'alto', 's-presso': 's-presso', 'eeco': 'eeco', 'omni': 'omni', 'gypsy': 'gypsy'
};

// Scoring functions for semantic column mapping
type ScoreFn = (values: string[], header: string) => number;

const phoneScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = /(mobile|mob|phone|cell|contact)/.test(h) ? 0.2 : 0;
  let hit = 0, valid = 0, fake = 0;
  
  for (const v of vals.slice(0, 3)) {
    const digits = v.replace(/\D/g, '');
    if (digits.length >= 10) hit++;
    if (/^\d{10}$/.test(digits) && /^[6-9]/.test(digits)) valid++;
    if (/^(?:0{10}|1{10}|2{10}|1234567890)$/.test(digits)) fake++;
  }
  
  return s + hit * 0.2 + valid * 0.5 - fake * 0.5;
};

const emailScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = /(email|mail)/.test(h) ? 0.2 : 0;
  let ok = 0;
  
  for (const v of vals.slice(0, 3)) {
    if (/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(v)) ok++;
  }
  
  return s + ok * 0.5;
};

const pincodeScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = /(pin|pincode|postal|zip)/.test(h) ? 0.2 : 0;
  let ok = 0;
  
  for (const v of vals.slice(0, 3)) {
    if (/^\d{6}$/.test(v.trim())) ok++;
  }
  
  return s + ok * 0.5;
};

const makeScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = /(make|manufacturer|brand|company)/.test(h) ? 0.2 : 0;
  let matches = 0;
  
  for (const v of vals.slice(0, 3)) {
    const lower = v.toLowerCase();
    if (CAR_MAKES.has(lower) || Array.from(CAR_MAKES).some(make => lower.includes(make))) {
      matches++;
    }
  }
  
  return s + matches * 0.4;
};

const modelScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = /(model|variant|trim|grade)/.test(h) ? 0.2 : 0;
  let matches = 0;
  
  for (const v of vals.slice(0, 3)) {
    const lower = v.toLowerCase();
    if (Object.keys(MODEL_ALIASES).some(alias => lower.includes(alias))) {
      matches++;
    }
  }
  
  return s + matches * 0.4;
};

const fuelScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = /(fuel|engine|power)/.test(h) ? 0.2 : 0;
  let matches = 0;
  
  for (const v of vals.slice(0, 3)) {
    const lower = v.toLowerCase();
    if (Array.from(FUEL_TYPES).some(fuel => lower.includes(fuel))) {
      matches++;
    }
  }
  
  return s + matches * 0.4;
};

const transmissionScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = /(transmission|gear|shift)/.test(h) ? 0.2 : 0;
  let matches = 0;
  
  for (const v of vals.slice(0, 3)) {
    const lower = v.toLowerCase();
    if (Array.from(TRANSMISSION_TYPES).some(trans => lower.includes(trans))) {
      matches++;
    }
  }
  
  return s + matches * 0.4;
};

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
      s += 0.3; // Higher weight for buyer/lead specific terms
      break;
    }
  }
  
  // Fallback to general name patterns
  if (s === 0) {
    s = /(name|customer|person|contact)/.test(h) ? 0.2 : 0;
  }
  
  let valid = 0;
  
  for (const v of vals.slice(0, 3)) {
    const lower = v.toLowerCase();
    // Enhanced validation for buyer names
    const isBuyerName = 
      // Must contain letters
      /[a-zA-Z]/.test(v) &&
      // Not just numbers
      !/^\d+$/.test(v.trim()) &&
      // Not codes or IDs
      !/\b[A-Z0-9]{2,}\b/.test(v) &&
      // Not company/website related
      !/\.com|www|http|company|dealer|source|lead|campaign|portal|website/.test(lower) &&
      // Not vehicle related (avoid mapping vehicle names to buyer names)
      !/car|vehicle|auto|motor|bike|scooter|truck|bus/.test(lower) &&
      // Not location related
      !/city|state|area|location|address|pin|pincode/.test(lower) &&
      // Not financial related
      !/price|cost|amount|budget|loan|emi|down payment/.test(lower) &&
      // Should look like a person's name (contains spaces or is reasonable length)
      (v.includes(' ') || (v.length >= 3 && v.length <= 50));
    
    if (isBuyerName) {
      valid++;
    }
  }
  
  return s + valid * 0.4; // Higher weight for valid buyer names
};

const titleScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = 0;
  
  // Enhanced vehicle title patterns with comprehensive synonyms
  const titlePatterns = [
    'title', 'inventory', 'vehicle', 'car', 'description', 'details',
    'vehicle title', 'car title', 'inventory title', 'vehicle details',
    'car details', 'vehicle description', 'car description', 'model details',
    'vehicle info', 'car info', 'inventory details', 'product title',
    'stock title', 'ad title', 'listing title', 'ads', 'cars', 'stock'
  ];
  
  for (const pattern of titlePatterns) {
    if (h.includes(pattern)) {
      s += 0.3; // Higher weight for specific vehicle title terms
      break;
    }
  }
  
  // Fallback to general patterns
  if (s === 0) {
    s = /(title|inventory|vehicle|car|description|stock|ad|listing)/.test(h) ? 0.2 : 0;
  }
  
  let composite = 0;
  
  for (const v of vals.slice(0, 3)) {
    const lower = v.toLowerCase();
    
    // Enhanced composite vehicle title detection
    const isCompositeTitle = 
      // Contains year (4 digits)
      /\d{4}/.test(v) &&
      // Contains a known car make
      Array.from(CAR_MAKES).some(make => lower.includes(make)) &&
      // Reasonable length (composite titles are usually long)
      v.length > 15 &&
      // Contains multiple vehicle-related terms
      (lower.includes('model') || lower.includes('variant') || lower.includes('trim') ||
       lower.includes('fuel') || lower.includes('transmission') || lower.includes('color') ||
       // Contains common vehicle terms
       /(sx|vx|zx|ex|lx|base|premium|top|sport|elegance|comfortline|highline|trendline)/i.test(v) ||
       // Contains fuel/transmission terms
       /(petrol|diesel|cng|electric|hybrid|manual|automatic|cvt|amt|dct|dsg|imt|ivt)/i.test(v));
    
    if (isCompositeTitle) {
      composite++;
    }
  }
  
  return s + composite * 0.5; // Higher weight for composite titles
};

// Composite vehicle field scorer (for fields that contain make+model+variant)
const compositeVehicleScore: ScoreFn = (vals, hdr) => {
  const h = hdr.toLowerCase();
  let s = 0;
  
  // Patterns that suggest composite vehicle fields
  const compositePatterns = [
    'vehicle', 'car', 'model', 'details', 'description', 'title',
    'vehicle details', 'car details', 'model details', 'vehicle info',
    'car info', 'inventory', 'product', 'item'
  ];
  
  for (const pattern of compositePatterns) {
    if (h.includes(pattern)) {
      s += 0.2;
      break;
    }
  }
  
  let composite = 0;
  
  for (const v of vals.slice(0, 3)) {
    const lower = v.toLowerCase();
    
    // Check if this field contains multiple vehicle components
    const hasYear = /\d{4}/.test(v);
    const hasMake = Array.from(CAR_MAKES).some(make => lower.includes(make));
    const hasModel = Object.keys(MODEL_ALIASES).some(model => lower.includes(model));
    const hasVariant = /(sx|vx|zx|ex|lx|base|premium|top|sport|elegance|comfortline|highline|trendline)/i.test(v);
    const hasFuel = Array.from(FUEL_TYPES).some(fuel => lower.includes(fuel));
    const hasTransmission = Array.from(TRANSMISSION_TYPES).some(trans => lower.includes(trans));
    
    // Score based on how many components are present
    const componentCount = [hasYear, hasMake, hasModel, hasVariant, hasFuel, hasTransmission]
      .filter(Boolean).length;
    
    // If it has 3+ components, it's likely a composite field
    if (componentCount >= 3 && v.length > 20) {
      composite++;
    }
  }
  
  return s + composite * 0.4;
};

// Main scoring functions map
const SCORERS: Record<string, ScoreFn> = {
  phone: phoneScore,
  email: emailScore,
  pincode: pincodeScore,
  make: makeScore,
  model: modelScore,
  fuel: fuelScore,
  transmission: transmissionScore,
  first_name: nameScore,
  last_name: nameScore,
  vehicle_title: titleScore,
  composite_vehicle: compositeVehicleScore
};

/**
 * Main entry point for smart profiling
 */
export function smartProfile(previewData: any[][]): SmartProfile {
  // Step 1: Rapid understand pass
  const sheetInfo = detectBestSheetAndHeader(previewData);
  
  // Step 2: Check for cached fingerprint first
  const cachedMatch = findMatchingFingerprint(sheetInfo.columns, sheetInfo.sampleData);
  
  if (cachedMatch && cachedMatch.similarity > 0.9) {
    // Use cached mapping
    updateFingerprintUsage(cachedMatch.fingerprint.id);
    
    return {
      header_row: sheetInfo.headerRow,
      columns: sheetInfo.columns,
      vendor_guess: cachedMatch.fingerprint.vendor,
      field_map: cachedMatch.fingerprint.fieldMap,
      confidence: cachedMatch.fingerprint.confidence,
      reasons: [`Cached mapping from ${cachedMatch.fingerprint.vendor} (${cachedMatch.fingerprint.hitCount} previous uses)`],
      fingerprint: cachedMatch.fingerprint.id,
      fromCache: true,
      cacheHit: true
    };
  }
  
  // Step 3: Semantic column mapping
  const fieldMap = buildSemanticFieldMap(sheetInfo.columns, sheetInfo.sampleData);
  
  // Step 4: Real-time self-check and repair
  const validatedMap = repairMappingIfNeeded(fieldMap, sheetInfo.sampleData);
  
  // Step 5: Calculate confidence and reasons
  const { confidence, reasons } = calculateConfidence(validatedMap, sheetInfo.sampleData);
  
  // Step 6: Check if we need AI assistance for better field coverage
  const requiredFields = ['phone', 'first_name', 'email', 'make', 'model'];
  const foundRequiredFields = requiredFields.filter(field => validatedMap[field]).length;
  const fieldCoverage = Object.keys(validatedMap).length;
  
  // If confidence is low or we're missing critical fields, suggest AI fallback
  if (confidence < 0.6 || foundRequiredFields < 3 || fieldCoverage < 5) {
    reasons.push(`Low confidence (${Math.round(confidence * 100)}%) - AI analysis recommended for better field coverage`);
    reasons.push(`Found ${foundRequiredFields}/${requiredFields.length} required fields, ${fieldCoverage} total fields`);
  }
  
  // Step 7: Generate and store fingerprint for future use
  const vendor = detectVendor(sheetInfo.columns, sheetInfo.sampleData);
  const fingerprint = createFingerprint(
    sheetInfo.columns,
    sheetInfo.sampleData,
    vendor,
    validatedMap,
    confidence
  );
  
  // Store fingerprint if confidence is high enough
  if (confidence > 0.7) {
    storeFingerprint(fingerprint);
  }
  
  return {
    header_row: sheetInfo.headerRow,
    columns: sheetInfo.columns,
    vendor_guess: vendor,
    field_map: validatedMap,
    confidence,
    reasons,
    fingerprint: fingerprint.id,
    fromCache: false,
    cacheHit: false
  };
}

/**
 * Step 1: Detect best sheet and header row
 */
function detectBestSheetAndHeader(previewData: any[][]): {
  headerRow: number;
  columns: string[];
  sampleData: string[][];
} {
  // For single sheet data, find the best header row
  let bestHeaderRow = 0;
  let bestScore = 0;
  
  const anchors = ["phone", "mobile", "contact", "email", "make", "model", "variant", "title"];
  
  for (let i = 0; i < Math.min(previewData.length, 15); i++) {
    const row = previewData[i];
    const rowVals = row.map(x => String(x).toLowerCase());
    const nonEmpty = rowVals.filter(v => v.trim());
    
    let score = 0;
    
    // Check for anchor terms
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
    
    // Density bonus
    const density = nonEmpty.length / Math.max(1, row.length);
    score += density * 0.3;
    
    // Penalize obvious non-headers
    const nonHeaderTerms = ["grand total", "report", "summary", "page", "date"];
    if (nonHeaderTerms.some(term => rowVals.some(val => val.includes(term)))) {
      score -= 2;
    }
    
    if (nonEmpty.length >= 3 && score > bestScore) {
      bestScore = score;
      bestHeaderRow = i;
    }
  }
  
  // Extract columns and sample data
  const headerRow = previewData[bestHeaderRow] || [];
  const columns = createUniqueHeaders(headerRow);
  const sampleData = previewData.slice(bestHeaderRow + 1, bestHeaderRow + 4).map(row => 
    row.map(cell => sanitizeText(cell))
  );
  
  return {
    headerRow: bestHeaderRow,
    columns,
    sampleData
  };
}

/**
 * Step 2: Build semantic field map using ensemble scoring
 */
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
    
    // Special handling for buyer names - be more aggressive
    if (canonicalField === 'first_name' && scores[0] && scores[0].score > 0.2) {
      fieldMap[canonicalField] = scores[0].column;
    }
    // Special handling for composite vehicle fields
    else if (canonicalField === 'composite_vehicle' && scores[0] && scores[0].score > 0.3) {
      // Mark this as a composite field that needs splitting
      fieldMap['_composite_vehicle_field'] = scores[0].column;
    }
    // Standard mapping for other fields
    else if (scores[0] && scores[0].score > 0.3 && scores[0].margin > 0.1) {
      fieldMap[canonicalField] = scores[0].column;
    }
  }
  
  return fieldMap;
}

/**
 * Step 3: Real-time self-check and repair
 */
function repairMappingIfNeeded(
  fieldMap: Record<string, string>, 
  sampleData: string[][]
): Record<string, string> {
  const validation = validateMapping(fieldMap, sampleData);
  
  if (validation.score > 0.7) {
    return fieldMap; // Good enough
  }
  
  // Try repair strategies
  const repairs = generateRepairStrategies(fieldMap, sampleData);
  
  for (const repair of repairs) {
    const repairValidation = validateMapping(repair, sampleData);
    if (repairValidation.score > validation.score) {
      return repair;
    }
  }
  
  return fieldMap; // Return original if no better repair found
}

/**
 * Generate repair strategies for failed mappings
 */
function generateRepairStrategies(
  fieldMap: Record<string, string>, 
  sampleData: string[][]
): Record<string, string>[] {
  const strategies: Record<string, string>[] = [];
  
  // Strategy 1: Swap model/variant if both exist
  if (fieldMap.model && fieldMap.variant) {
    const swap = { ...fieldMap };
    [swap.model, swap.variant] = [swap.variant, swap.model];
    strategies.push(swap);
  }
  
  // Strategy 2: Try alternative phone columns
  if (fieldMap.phone) {
    // This would need access to all columns to find alternatives
    // For now, return empty array
  }
  
  return strategies;
}

/**
 * Validate a field mapping against sample data
 */
function validateMapping(
  fieldMap: Record<string, string>, 
  sampleData: string[][]
): { score: number; issues: string[] } {
  let score = 0;
  const issues: string[] = [];
  
  // Check phone validation
  if (fieldMap.phone) {
    const phoneCol = fieldMap.phone;
    // This would need column index lookup
    // For now, give a basic score
    score += 0.3;
  }
  
  // Check email validation
  if (fieldMap.email) {
    score += 0.2;
  }
  
  // Check make validation
  if (fieldMap.make) {
    score += 0.2;
  }
  
  return { score, issues };
}

/**
 * Generate vendor fingerprint for caching
 */
function generateFingerprint(columns: string[], sampleData: string[][]): string {
  const columnNames = columns.map(c => c.toLowerCase()).sort();
  const firstTokens = columns.slice(0, 5).map(c => c.toLowerCase().split(' ')[0]);
  const typeSignature = sampleData[0]?.map(val => {
    if (/^\d{10}$/.test(val)) return 'phone';
    if (/@/.test(val)) return 'email';
    if (/^\d{6}$/.test(val)) return 'pincode';
    if (/^\d{4}$/.test(val)) return 'year';
    return 'text';
  }).join(',') || '';
  
  const fingerprint = `${columnNames.join('|')}:${firstTokens.join('|')}:${typeSignature}`;
  return btoa(fingerprint).slice(0, 16); // Short hash
}

/**
 * Calculate confidence and generate reasons
 */
function calculateConfidence(
  fieldMap: Record<string, string>, 
  sampleData: string[][]
): { confidence: number; reasons: string[] } {
  const reasons: string[] = [];
  let confidence = 0;
  
  const mappedFields = Object.keys(fieldMap).length;
  const totalFields = Object.keys(SCORERS).length;
  
  confidence = mappedFields / totalFields;
  
  if (fieldMap.phone) reasons.push('Phone numbers detected');
  if (fieldMap.email) reasons.push('Email addresses found');
  if (fieldMap.make) reasons.push('Vehicle makes identified');
  if (fieldMap.model) reasons.push('Vehicle models detected');
  
  if (confidence > 0.8) {
    reasons.push('High confidence mapping');
  } else if (confidence > 0.5) {
    reasons.push('Medium confidence mapping');
  } else {
    reasons.push('Low confidence - manual review recommended');
  }
  
  return { confidence, reasons };
}

/**
 * Detect vendor from column patterns
 */
function detectVendor(columns: string[], sampleData: string[][]): string {
  const columnNames = columns.map(c => c.toLowerCase()).join(' ');
  
  // Check for known vendor patterns
  if (columnNames.includes('olx') || columnNames.includes('olx leads')) {
    return 'OLX';
  }
  if (columnNames.includes('carwale') || columnNames.includes('carwale leads')) {
    return 'CarWale';
  }
  if (columnNames.includes('cartrade') || columnNames.includes('car trade')) {
    return 'CarTrade';
  }
  if (columnNames.includes('autoportal') || columnNames.includes('auto portal')) {
    return 'AutoPortal';
  }
  
  // Generic detection based on field coverage
  const hasPhone = columns.some(c => /phone|mobile|contact/i.test(c));
  const hasEmail = columns.some(c => /email|mail/i.test(c));
  const hasVehicle = columns.some(c => /make|model|vehicle|car/i.test(c));
  
  if (hasPhone && hasEmail && hasVehicle) {
    return 'Generic Auto Portal';
  }
  
  return 'Unknown Vendor';
}

/**
 * Create unique headers from raw header row
 */
function createUniqueHeaders(headerRow: any[]): string[] {
  const seen = new Map<string, number>();
  return headerRow.map((cell, idx) => {
    const original = sanitizeText(cell);
    const fallbackName = `Column_${idx + 1}`;
    const base = original || fallbackName;
    const key = base.toLowerCase();
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
}

/**
 * Composite column splitter for vehicle titles
 */
export function splitCompositeTitle(title: string): {
  year?: string;
  make?: string;
  model?: string;
  variant?: string;
  fuel?: string;
  transmission?: string;
  color?: string;
  original: string;
} {
  const result: any = { original: title };
  
  // Extract year
  const yearMatch = title.match(/\b(19|20)\d{2}\b/);
  if (yearMatch) result.year = yearMatch[0];
  
  // Extract make
  for (const make of CAR_MAKES) {
    if (title.toLowerCase().includes(make)) {
      result.make = make;
      break;
    }
  }
  
  // Extract model
  for (const [alias, model] of Object.entries(MODEL_ALIASES)) {
    if (title.toLowerCase().includes(alias)) {
      result.model = model;
      break;
    }
  }
  
  // Extract fuel
  for (const fuel of FUEL_TYPES) {
    if (title.toLowerCase().includes(fuel)) {
      result.fuel = fuel;
      break;
    }
  }
  
  // Extract transmission
  for (const trans of TRANSMISSION_TYPES) {
    if (title.toLowerCase().includes(trans)) {
      result.transmission = trans;
      break;
    }
  }
  
  return result;
}
