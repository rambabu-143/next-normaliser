/**
 * Vendor Fingerprinting System
 * 
 * Creates and manages vendor fingerprints for instant recognition
 * and caching of successful mappings
 */

export interface VendorFingerprint {
  id: string;
  vendor: string;
  columns: string[];
  headerTokens: string[];
  typeSignature: string;
  fieldMap: Record<string, string>;
  confidence: number;
  lastUsed: Date;
  hitCount: number;
}

export interface FingerprintMatch {
  fingerprint: VendorFingerprint;
  similarity: number;
  exact: boolean;
}

// In-memory cache (in production, this would be Redis or database)
const fingerprintCache = new Map<string, VendorFingerprint>();

/**
 * Generate a fingerprint from sheet data
 */
export function generateFingerprint(
  columns: string[],
  sampleData: string[][],
  vendor: string,
  fieldMap: Record<string, string>,
  confidence: number
): VendorFingerprint {
  const columnNames = columns.map(c => c.toLowerCase()).sort();
  const headerTokens = columns.slice(0, 5).map(c => c.toLowerCase().split(' ')[0]);
  
  // Create type signature from sample data
  const typeSignature = sampleData[0]?.map(val => {
    if (/^\d{10}$/.test(val)) return 'phone';
    if (/@/.test(val)) return 'email';
    if (/^\d{6}$/.test(val)) return 'pincode';
    if (/^\d{4}$/.test(val)) return 'year';
    if (/^\d+$/.test(val)) return 'number';
    return 'text';
  }).join(',') || '';
  
  // Create unique ID from hash of key components
  const id = createHash(columnNames.join('|') + headerTokens.join('|') + typeSignature);
  
  return {
    id,
    vendor,
    columns: columnNames,
    headerTokens,
    typeSignature,
    fieldMap,
    confidence,
    lastUsed: new Date(),
    hitCount: 0
  };
}

/**
 * Find matching fingerprint in cache
 */
export function findMatchingFingerprint(
  columns: string[],
  sampleData: string[][]
): FingerprintMatch | null {
  const columnNames = columns.map(c => c.toLowerCase()).sort();
  const headerTokens = columns.slice(0, 5).map(c => c.toLowerCase().split(' ')[0]);
  const typeSignature = sampleData[0]?.map(val => {
    if (/^\d{10}$/.test(val)) return 'phone';
    if (/@/.test(val)) return 'email';
    if (/^\d{6}$/.test(val)) return 'pincode';
    if (/^\d{4}$/.test(val)) return 'year';
    if (/^\d+$/.test(val)) return 'number';
    return 'text';
  }).join(',') || '';
  
  let bestMatch: FingerprintMatch | null = null;
  let bestSimilarity = 0;
  
  for (const fingerprint of fingerprintCache.values()) {
    const similarity = calculateSimilarity(
      { columnNames, headerTokens, typeSignature },
      { 
        columnNames: fingerprint.columns, 
        headerTokens: fingerprint.headerTokens, 
        typeSignature: fingerprint.typeSignature 
      }
    );
    
    if (similarity > bestSimilarity && similarity > 0.8) {
      bestMatch = {
        fingerprint,
        similarity,
        exact: similarity === 1.0
      };
      bestSimilarity = similarity;
    }
  }
  
  return bestMatch;
}

/**
 * Calculate similarity between two fingerprint components
 */
function calculateSimilarity(
  a: { columnNames: string[]; headerTokens: string[]; typeSignature: string },
  b: { columnNames: string[]; headerTokens: string[]; typeSignature: string }
): number {
  // Column name similarity (Jaccard index)
  const columnIntersection = a.columnNames.filter(name => b.columnNames.includes(name)).length;
  const columnUnion = new Set([...a.columnNames, ...b.columnNames]).size;
  const columnSimilarity = columnUnion > 0 ? columnIntersection / columnUnion : 0;
  
  // Header token similarity
  const tokenIntersection = a.headerTokens.filter(token => b.headerTokens.includes(token)).length;
  const tokenUnion = new Set([...a.headerTokens, ...b.headerTokens]).size;
  const tokenSimilarity = tokenUnion > 0 ? tokenIntersection / tokenUnion : 0;
  
  // Type signature similarity
  const typeSimilarity = a.typeSignature === b.typeSignature ? 1.0 : 0;
  
  // Weighted average
  return (columnSimilarity * 0.5) + (tokenSimilarity * 0.3) + (typeSimilarity * 0.2);
}

/**
 * Store fingerprint in cache
 */
export function storeFingerprint(fingerprint: VendorFingerprint): void {
  fingerprintCache.set(fingerprint.id, fingerprint);
  
  // Clean up old fingerprints (keep only last 100)
  if (fingerprintCache.size > 100) {
    const sorted = Array.from(fingerprintCache.values())
      .sort((a, b) => b.lastUsed.getTime() - a.lastUsed.getTime());
    
    fingerprintCache.clear();
    sorted.slice(0, 100).forEach(fp => fingerprintCache.set(fp.id, fp));
  }
}

/**
 * Update fingerprint usage
 */
export function updateFingerprintUsage(id: string): void {
  const fingerprint = fingerprintCache.get(id);
  if (fingerprint) {
    fingerprint.lastUsed = new Date();
    fingerprint.hitCount++;
  }
}

/**
 * Get fingerprint statistics
 */
export function getFingerprintStats(): {
  totalFingerprints: number;
  totalHits: number;
  topVendors: Array<{ vendor: string; count: number }>;
  recentFingerprints: VendorFingerprint[];
} {
  const fingerprints = Array.from(fingerprintCache.values());
  const totalHits = fingerprints.reduce((sum, fp) => sum + fp.hitCount, 0);
  
  // Group by vendor
  const vendorCounts = new Map<string, number>();
  fingerprints.forEach(fp => {
    vendorCounts.set(fp.vendor, (vendorCounts.get(fp.vendor) || 0) + 1);
  });
  
  const topVendors = Array.from(vendorCounts.entries())
    .map(([vendor, count]) => ({ vendor, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  
  const recentFingerprints = fingerprints
    .sort((a, b) => b.lastUsed.getTime() - a.lastUsed.getTime())
    .slice(0, 10);
  
  return {
    totalFingerprints: fingerprints.length,
    totalHits,
    topVendors,
    recentFingerprints
  };
}

/**
 * Create a simple hash from string
 */
function createHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(36).slice(0, 8);
}

/**
 * Clear all fingerprints (for testing)
 */
export function clearFingerprints(): void {
  fingerprintCache.clear();
}

/**
 * Export fingerprints for backup
 */
export function exportFingerprints(): VendorFingerprint[] {
  return Array.from(fingerprintCache.values());
}

/**
 * Import fingerprints from backup
 */
export function importFingerprints(fingerprints: VendorFingerprint[]): void {
  fingerprints.forEach(fp => {
    fingerprintCache.set(fp.id, fp);
  });
}
