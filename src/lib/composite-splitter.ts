/**
 * Composite Title Splitter
 * 
 * Splits composite vehicle titles like "2022 Hyundai Creta SX(O) IVT Petrol White"
 * into structured slots: year, make, model, variant, fuel, transmission, color
 */

import { splitCompositeTitle } from './smart-profiler';

export interface SplitResult {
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
}

/**
 * Enhanced composite title splitter with confidence scoring
 */
export function splitVehicleTitle(title: string): SplitResult {
  const base = splitCompositeTitle(title);
  const result: SplitResult = {
    ...base,
    confidence: 0,
    reasons: []
  };
  
  let confidence = 0;
  const reasons: string[] = [];
  
  // Score based on extracted components
  if (result.year) {
    confidence += 0.2;
    reasons.push(`Year: ${result.year}`);
  }
  
  if (result.make) {
    confidence += 0.25;
    reasons.push(`Make: ${result.make}`);
  }
  
  if (result.model) {
    confidence += 0.25;
    reasons.push(`Model: ${result.model}`);
  }
  
  if (result.variant) {
    confidence += 0.15;
    reasons.push(`Variant: ${result.variant}`);
  }
  
  if (result.fuel) {
    confidence += 0.1;
    reasons.push(`Fuel: ${result.fuel}`);
  }
  
  if (result.transmission) {
    confidence += 0.1;
    reasons.push(`Transmission: ${result.transmission}`);
  }
  
  if (result.color) {
    confidence += 0.05;
    reasons.push(`Color: ${result.color}`);
  }
  
  // Boost confidence if we have core components
  if (result.make && result.model) {
    confidence += 0.1;
    reasons.push('Core vehicle info complete');
  }
  
  result.confidence = Math.min(confidence, 1.0);
  
  if (result.confidence < 0.3) {
    reasons.push('Low confidence - manual review recommended');
  } else if (result.confidence > 0.7) {
    reasons.push('High confidence extraction');
  } else {
    reasons.push('Medium confidence extraction');
  }
  
  return result;
}

/**
 * Process a batch of vehicle titles
 */
export function processVehicleTitles(titles: string[]): SplitResult[] {
  return titles.map(title => splitVehicleTitle(title));
}

/**
 * Extract variant from composite title using advanced patterns
 */
export function extractVariant(title: string): string | undefined {
  // Common variant patterns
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
    /(L|M|H|V|S|G|X|Z)/i
  ];
  
  for (const pattern of variantPatterns) {
    const match = title.match(pattern);
    if (match) {
      return match[1];
    }
  }
  
  return undefined;
}

/**
 * Extract color from composite title
 */
export function extractColor(title: string): string | undefined {
  const colors = [
    'white', 'black', 'red', 'blue', 'green', 'yellow', 'orange', 'purple',
    'pink', 'brown', 'gray', 'grey', 'silver', 'gold', 'bronze', 'pearl',
    'metallic', 'matte', 'champagne', 'beige', 'cream', 'ivory', 'maroon',
    'navy', 'turquoise', 'lime', 'magenta', 'cyan', 'indigo', 'violet'
  ];
  
  const lowerTitle = title.toLowerCase();
  for (const color of colors) {
    if (lowerTitle.includes(color)) {
      return color;
    }
  }
  
  return undefined;
}

/**
 * Enhanced title splitter with variant and color extraction
 */
export function enhancedSplitTitle(title: string): SplitResult {
  const base = splitCompositeTitle(title);
  
  // Extract variant if not already found
  if (!base.variant) {
    base.variant = extractVariant(title);
  }
  
  // Extract color if not already found
  if (!base.color) {
    base.color = extractColor(title);
  }
  
  return splitVehicleTitle(title);
}
