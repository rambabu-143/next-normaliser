/**
 * Enhanced Composite Field Splitter
 * 
 * Handles splitting of composite vehicle fields during normalization
 * and provides better understanding of ContactPlus output schema
 */

import { splitCompositeTitle } from './smart-profiler';

export interface CompositeSplitResult {
  year?: string;
  make?: string;
  model?: string;
  variant?: string;
  fuel?: string;
  transmission?: string;
  color?: string;
  original: string;
  confidence: number;
  reasons: string[];
  needsManualReview: boolean;
}

export interface ContactPlusFieldMapping {
  // Core buyer information
  firstName: string;
  lastName?: string;
  phone: string;
  email?: string;
  
  // Vehicle information
  make: string;
  model: string;
  variant?: string;
  year?: string;
  fuel?: string;
  transmission?: string;
  color?: string;
  vehicleTitle?: string;
  
  // Location information
  city?: string;
  state?: string;
  pincode?: string;
  
  // Additional information
  notes?: string;
}

/**
 * Enhanced composite field splitter with ContactPlus schema awareness
 */
export function splitCompositeField(
  value: string,
  fieldType: 'vehicle_title' | 'composite_vehicle' | 'auto_detect' = 'auto_detect'
): CompositeSplitResult {
  const result: CompositeSplitResult = {
    original: value,
    confidence: 0,
    reasons: [],
    needsManualReview: false
  };

  if (!value || typeof value !== 'string' || value.trim().length === 0) {
    result.reasons.push('Empty or invalid input');
    result.needsManualReview = true;
    return result;
  }

  const trimmed = value.trim();
  const lower = trimmed.toLowerCase();

  // Auto-detect if this looks like a vehicle field
  if (fieldType === 'auto_detect') {
    const hasYear = /\d{4}/.test(trimmed);
    const hasMake = /(maruti|hyundai|tata|mahindra|honda|toyota|kia|volkswagen|skoda|nissan|renault|ford|chevrolet|bmw|mercedes|audi|volvo|jaguar|land rover|jeep|mg|force|ashok leyland)/i.test(lower);
    
    if (hasYear && hasMake && trimmed.length > 15) {
      fieldType = 'vehicle_title';
    } else {
      result.reasons.push('Does not appear to be a vehicle field');
      result.needsManualReview = true;
      return result;
    }
  }

  if (fieldType === 'vehicle_title' || fieldType === 'composite_vehicle') {
    return splitVehicleTitleEnhanced(trimmed);
  }

  return result;
}

/**
 * Enhanced vehicle title splitting with better pattern recognition
 */
function splitVehicleTitleEnhanced(title: string): CompositeSplitResult {
  const result: CompositeSplitResult = {
    original: title,
    confidence: 0,
    reasons: [],
    needsManualReview: false
  };

  const lower = title.toLowerCase();
 // Normalized form: remove punctuation/hyphens/slashes, collapse whitespace for tolerant matching
  const normalizeForMatch = (s: string) => s.toLowerCase().replace(/[\-_\/(),\[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  const norm = normalizeForMatch(title);
  const normTokens = norm.split(' ');
  let confidence = 0;

  // Extract year (4 digits, usually at the beginning)
  const yearMatch = title.match(/\b(19|20)\d{2}\b/);
  if (yearMatch) {
    result.year = yearMatch[0];
    confidence += 0.2;
    result.reasons.push(`Year: ${result.year}`);
  }

  // Extract make (known car manufacturers)
  const carMakes = [
    'maruti suzuki', 'hyundai', 'tata', 'mahindra', 'honda', 'toyota', 'kia',
    'volkswagen', 'skoda', 'nissan', 'renault', 'ford', 'chevrolet', 'bmw',
    'mercedes', 'audi', 'volvo', 'jaguar', 'land rover', 'jeep', 'mg', 'force',
    'ashok leyland', 'bajaj', 'hero', 'tvs', 'royal enfield', 'yamaha', 'suzuki'
  ];

  for (const make of carMakes) {
    if (norm.includes(normalizeForMatch(make))) {
      result.make = make;
      confidence += 0.25;
      result.reasons.push(`Make: ${make}`);
      break;
    }
  }

  // Extract model (known car models + common OLX aliases/patterns)
  const carModels = [
    'i10', 'grand i10', 'i20', 'i20 active', 'venue', 'creta', 'verna', 'santro',
    'nexon', 'altroz', 'punch', 'harrier', 'safari', 'tiago', 'tigor',
    'swift', 'swift dzire', 'dzire', 'wagonr', 'baleno', 'ertiga', 'ciaz',
    'xl6', 's-cross', 'vitara', 'grand vitara', 'ignis', 'celerio', 'alto',
    's-presso', 'eeco', 'omni', 'gypsy', 'city', 'amaze', 'civic', 'accord',
    'innova', 'innova crysta', 'fortuner', 'camry',
    'seltos', 'sonet', 'carnival', 'carens',
    'polo', 'vento', 'virtus', 'taigun',
    'rapid', 'octavia', 'superb', 'kodiaq', 'slavia', 'kushaq',
    'magnite', 'kiger',
    'duster', 'triber', 'kwid',
    'ecosport', 'endeavour', 'figo', 'aspire', 'freestyle',
    'beat', 'cruze', 'optra', 'aveo', 'spark',
    'x1', 'x3', 'x5', '3 series', '5 series', '7 series',
    'a3', 'a4', 'a6', 'q3', 'q5', 'q7',
    'xc40', 'xc60', 'xc90', 's60', 's90',
    'f-pace', 'e-pace', 'discovery', 'defender', 'range rover',
    'compass', 'wrangler', 'gladiator',
    'hector', 'hector plus', 'astor', 'zs ev',
    'gurkha', 'traveller', 'ace', 'dost',
    'bolero', 'scorpio', 'scorpio n', 'xuv300', 'xuv400', 'xuv500', 'xuv700', 'thar', 'kuv100', 'tuv300', 'marazzo', 'alturas'
  ];

  let modelMatched = false;
  for (const model of carModels) {
    if (norm.includes(normalizeForMatch(model))) {
      result.model = model;
      confidence += 0.25;
      result.reasons.push(`Model: ${model}`);
      modelMatched = true;
      break;
    }
  }

  // Conservative fallback: if make is found and no model matched, try to pick token(s) after the make
  if (result.make && !modelMatched) {
    const makeNorm = normalizeForMatch(result.make);
    const makeWords = makeNorm.split(' ');
    // Find index where make starts in normTokens
    const idx = normTokens.join(' ').indexOf(makeNorm);
    if (idx >= 0) {
      // Reconstruct tokens after make using token positions
      const tokens = normTokens;
      // Build a set of stopwords/attributes to skip
      const stopSet = new Set<string>([
        'sx','sxo','vx','vxo','zx','zxo','ex','lxi','vxi','zxi','vdi','vdi(o)','vxi(o)','x','z','g','s','e','plus','o','base','standard','premium','top',
        'mt','amt','at','cvt','dct','dsg','imt','ivt','manual','automatic',
        'petrol','diesel','cng','electric','hybrid','lpg',
        'white','black','red','blue','silver','grey','gray','brown','green','orange','yellow','gold','beige','ivory','maroon',
        'year','model','variant'
      ]);
      // Also skip numeric tokens and 4-digit years
      const isSkippable = (t: string) => stopSet.has(t) || /^(19|20)\d{2}$/.test(t) || /^\d+$/.test(t);

      // Collect candidate tokens after the make words
      // Find the starting token index of make in tokens array
      const makeStartIdx = tokens.findIndex((_t, i) => tokens.slice(i, i + makeWords.length).join(' ') === makeNorm);
      if (makeStartIdx >= 0) {
        const after = tokens.slice(makeStartIdx + makeWords.length);
        const candidate = after.filter(t => !isSkippable(t))[0];
        if (candidate && candidate.length > 1) {
          result.model = candidate;
          confidence += 0.15; // smaller boost for heuristic
          result.reasons.push(`Model (fallback): ${candidate}`);
        }
      }
    }
  }

  // Extract variant (common variant patterns)
  const variantPatterns = [
    /(SX|SX\(O\)|SX Plus|SX\(O\) Plus)/i,
    /(VX|VX\(O\)|VX Plus|VX\(O\) Plus)/i,
    /(ZX|ZX\(O\)|ZX Plus|ZX\(O\) Plus)/i,
    /(EX|EX\(O\)|EX Plus|EX\(O\) Plus)/i,
    /(LX|LX\(O\)|LX Plus|LX\(O\) Plus)/i,
    /(Base|Standard|Premium|Top)/i,
    /(Sport|Sport Plus|Sport\(O\))/i,
    /(Elegance|Elegance Plus)/i,
    /(Ambiente|Comfortline|Highline|Trendline)/i,
    /(L|M|H|V|S|G|X|Z)/i,
    /(VDI|VXI|VDI\(O\)|VXI\(O\))/i,
    /(XZ|XZ\+|XZ Plus)/i,
    /(E|E\+|E Plus)/i,
    /(C|C\+|C Plus)/i
  ];

  for (const pattern of variantPatterns) {
    const match = title.match(pattern);
    if (match) {
      result.variant = match[1];
      confidence += 0.15;
      result.reasons.push(`Variant: ${result.variant}`);
      break;
    }
  }

  // Extract fuel type
  const fuelTypes = ['petrol', 'diesel', 'cng', 'electric', 'hybrid', 'lpg', 'ethanol', 'flex fuel'];
  for (const fuel of fuelTypes) {
    if (lower.includes(fuel)) {
      result.fuel = fuel;
      confidence += 0.1;
      result.reasons.push(`Fuel: ${fuel}`);
      break;
    }
  }

  // Extract transmission
  const transmissionTypes = [
    'manual', 'automatic', 'cvt', 'amt', 'dct', 'dsg', 'imt', 'ivt', 'mt', 'at'
  ];
  for (const transmission of transmissionTypes) {
    if (lower.includes(transmission)) {
      result.transmission = transmission;
      confidence += 0.1;
      result.reasons.push(`Transmission: ${transmission}`);
      break;
    }
  }

  // Extract color
  const colors = [
    'white', 'black', 'red', 'blue', 'green', 'yellow', 'orange', 'purple',
    'pink', 'brown', 'gray', 'grey', 'silver', 'gold', 'bronze', 'pearl',
    'metallic', 'matte', 'champagne', 'beige', 'cream', 'ivory', 'maroon',
    'navy', 'turquoise', 'lime', 'magenta', 'cyan', 'indigo', 'violet'
  ];
  for (const color of colors) {
    if (lower.includes(color)) {
      result.color = color;
      confidence += 0.05;
      result.reasons.push(`Color: ${color}`);
      break;
    }
  }

  // Calculate final confidence
  result.confidence = Math.min(confidence, 1.0);

  // Determine if manual review is needed
  if (result.confidence < 0.3) {
    result.needsManualReview = true;
    result.reasons.push('Low confidence - manual review recommended');
  } else if (result.confidence > 0.7) {
    result.reasons.push('High confidence extraction');
  } else {
    result.reasons.push('Medium confidence extraction');
  }

  // Boost confidence if we have core components
  if (result.make && result.model) {
    result.confidence = Math.min(result.confidence + 0.1, 1.0);
    result.reasons.push('Core vehicle info complete');
  }

  return result;
}

/**
 * Process a batch of composite fields during normalization
 */
export function processCompositeFields(
  rows: Record<string, any>[],
  compositeFieldName: string
): Record<string, any>[] {
  return rows.map(row => {
    const compositeValue = row[compositeFieldName];
    if (!compositeValue) {
      return row;
    }

    const splitResult = splitCompositeField(compositeValue, 'vehicle_title');
    
    // Add split components to the row
    if (splitResult.year) row['Year'] = splitResult.year;
    if (splitResult.make) row['Make*'] = splitResult.make;
    if (splitResult.model) row['Model*'] = splitResult.model;
    if (splitResult.variant) row['Variant'] = splitResult.variant;
    if (splitResult.fuel) row['Fuel'] = splitResult.fuel;
    if (splitResult.transmission) row['Transmission'] = splitResult.transmission;
    if (splitResult.color) row['Color'] = splitResult.color;
    
    // Keep original in notes if confidence is low
    if (splitResult.confidence < 0.5) {
      row['Notes'] = (row['Notes'] || '') + `Original: ${compositeValue}; `;
    }

    return row;
  });
}

/**
 * Enhanced buyer name detection and validation
 */
export function validateBuyerName(name: string): {
  isValid: boolean;
  confidence: number;
  reasons: string[];
} {
  const result = {
    isValid: false,
    confidence: 0,
    reasons: [] as string[]
  };

  if (!name || typeof name !== 'string') {
    result.reasons.push('Empty or invalid name');
    return result;
  }

  const trimmed = name.trim();
  const lower = trimmed.toLowerCase();

  // Check for obvious non-names
  const invalidPatterns = [
    /\.com|www|http/i,
    /company|dealer|source|lead|campaign|portal|website/i,
    /car|vehicle|auto|motor|bike|scooter|truck|bus/i,
    /city|state|area|location|address|pin|pincode/i,
    /price|cost|amount|budget|loan|emi|down payment/i,
    /^\d+$/, // Just numbers
    /\b[A-Z0-9]{2,}\b/ // Codes like AB12
  ];

  for (const pattern of invalidPatterns) {
    if (pattern.test(trimmed)) {
      result.reasons.push('Contains invalid patterns');
      return result;
    }
  }

  // Check for valid name characteristics
  const hasLetters = /[a-zA-Z]/.test(trimmed);
  const hasReasonableLength = trimmed.length >= 2 && trimmed.length <= 50;
  const hasSpaces = trimmed.includes(' ');
  const looksLikeName = /^[a-zA-Z\s\.]+$/.test(trimmed);

  if (hasLetters) result.confidence += 0.3;
  if (hasReasonableLength) result.confidence += 0.2;
  if (hasSpaces) result.confidence += 0.2;
  if (looksLikeName) result.confidence += 0.3;

  result.isValid = result.confidence >= 0.5;

  if (result.isValid) {
    result.reasons.push('Valid buyer name detected');
  } else {
    result.reasons.push('Does not appear to be a valid buyer name');
  }

  return result;
}

/**
 * Get ContactPlus field mapping recommendations
 */
export function getContactPlusMappingRecommendations(
  fieldMap: Record<string, string>,
  sampleData: any[][]
): {
  recommendations: string[];
  warnings: string[];
  confidence: number;
} {
  const recommendations: string[] = [];
  const warnings: string[] = [];
  let confidence = 0;

  // Check for buyer name mapping
  if (fieldMap.first_name) {
    recommendations.push(`✅ Buyer name mapped to: ${fieldMap.first_name}`);
    confidence += 0.2;
  } else {
    warnings.push('⚠️ No buyer name field detected - this is critical for ContactPlus');
  }

  // Check for phone mapping
  if (fieldMap.phone) {
    recommendations.push(`✅ Phone number mapped to: ${fieldMap.phone}`);
    confidence += 0.2;
  } else {
    warnings.push('⚠️ No phone number field detected - this is required for ContactPlus');
  }

  // Check for vehicle information
  if (fieldMap.make) {
    recommendations.push(`✅ Vehicle make mapped to: ${fieldMap.make}`);
    confidence += 0.15;
  } else {
    warnings.push('⚠️ No vehicle make field detected');
  }

  if (fieldMap.model) {
    recommendations.push(`✅ Vehicle model mapped to: ${fieldMap.model}`);
    confidence += 0.15;
  } else {
    warnings.push('⚠️ No vehicle model field detected');
  }

  // Check for composite vehicle field
  if (fieldMap._composite_vehicle_field) {
    recommendations.push(`🔧 Composite vehicle field detected: ${fieldMap._composite_vehicle_field} - will be split into make, model, variant, etc.`);
    confidence += 0.1;
  }

  // Check for email (optional but recommended)
  if (fieldMap.email) {
    recommendations.push(`✅ Email mapped to: ${fieldMap.email}`);
    confidence += 0.1;
  } else {
    warnings.push('ℹ️ No email field detected - optional but recommended');
  }

  return {
    recommendations,
    warnings,
    confidence: Math.min(confidence, 1.0)
  };
}


