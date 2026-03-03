import { sanitizeText } from './file-processor';
import { ProfileResponse } from '@/types';

export type PreviewMatrix = Array<Array<unknown>>;

export function normaliseProfile(previewData: PreviewMatrix, profile: Partial<ProfileResponse>): ProfileResponse {
  const heuristic = heuristicProfileDetection(previewData);
  let headerRowIndex =
    typeof profile.header_row_index === 'number' && profile.header_row_index >= 0
      ? profile.header_row_index
      : heuristic.header_row_index;

  if (headerRowIndex >= previewData.length) {
    headerRowIndex = heuristic.header_row_index;
  }

  const headerRow = previewData[headerRowIndex] ?? [];
  const { columns, aliasMap } = buildUniqueColumns(headerRow);
  const dataRows = previewData.slice(headerRowIndex + 1).map((row) => (Array.isArray(row) ? row : []));

  let fieldMap = mapFieldHints(profile.field_map ?? {}, aliasMap, columns, dataRows);

  if (Object.keys(fieldMap).length === 0) {
    fieldMap = mapFieldHints(heuristic.field_map, aliasMap, columns, dataRows);
  }

  return {
    vendor_guess: profile.vendor_guess || heuristic.vendor_guess || 'Unknown',
    header_row_index: headerRowIndex,
    columns,
    field_map: fieldMap,
    explanation: profile.explanation || heuristic.explanation,
  };
}

export function heuristicProfileDetection(previewData: PreviewMatrix): ProfileResponse {
  let headerRowIndex = 0;
  let bestScore = 0;

  const anchors = ['phone', 'mobile', 'contact', 'email', 'make', 'model', 'variant', 'title'];

  for (let i = 0; i < Math.min(previewData.length, 10); i++) {
    const row = previewData[i];
    const rowVals = row.map((x) => String(x).toLowerCase());
    const nonEmpty = rowVals.filter((v) => v.trim());

    let score = 0;
    for (const val of nonEmpty) {
      score += anchors.filter((a) => val.includes(a)).length;
    }

    if (nonEmpty.length >= 3 && score > bestScore) {
      bestScore = score;
      headerRowIndex = i;
    }
  }

  const headerRow = previewData[headerRowIndex] || [];
  const { columns, aliasMap } = buildUniqueColumns(headerRow);

  const fieldMap: Record<string, string> = {};
  const colsLower = columns.map((c) => c.toLowerCase());

  const phoneCol = findColumn(colsLower, ['mobile', 'phone', 'contact']);
  if (phoneCol) fieldMap.phone = columns[colsLower.indexOf(phoneCol)];

  const nameCol = findColumn(colsLower, ['name', 'customer', 'contact person']);
  if (nameCol) fieldMap.first_name = columns[colsLower.indexOf(nameCol)];

  const emailCol = findColumn(colsLower, ['email', 'mail']);
  if (emailCol) fieldMap.email = columns[colsLower.indexOf(emailCol)];

  const titleCol = findColumn(colsLower, ['title', 'inventory', 'vehicle', 'car']);
  if (titleCol) fieldMap.vehicle_title = columns[colsLower.indexOf(titleCol)];

  const makeCol = findColumn(colsLower, ['make', 'manufacturer', 'brand']);
  if (makeCol) fieldMap.make = columns[colsLower.indexOf(makeCol)];

  const modelCol = findColumn(colsLower, ['model', 'mdl']);
  if (modelCol) fieldMap.model = columns[colsLower.indexOf(modelCol)];

  const variantCol = findColumn(colsLower, ['variant', 'varient', 'trim', 'grade']);
  if (variantCol) fieldMap.variant = columns[colsLower.indexOf(variantCol)];

  const cityCol = findColumn(colsLower, ['city', 'location', 'place']);
  if (cityCol) fieldMap.city = columns[colsLower.indexOf(cityCol)];

  const stateCol = findColumn(colsLower, ['state']);
  if (stateCol) fieldMap.state = columns[colsLower.indexOf(stateCol)];

  const pincodeCol = findColumn(colsLower, ['pin', 'pincode', 'postal']);
  if (pincodeCol) fieldMap.pincode = columns[colsLower.indexOf(pincodeCol)];

  return {
    vendor_guess: 'Generic',
    header_row_index: headerRowIndex,
    columns,
    field_map: mapFieldHints(
      fieldMap,
      aliasMap,
      columns,
      previewData.slice(headerRowIndex + 1).map((row) => (Array.isArray(row) ? row : []))
    ),
    explanation: 'Heuristic detection based on column name patterns',
  };
}

type ColumnBuildResult = {
  columns: string[];
  aliasMap: Map<string, string>;
};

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

export function mapFieldHints(
  fieldMap: Record<string, string>,
  aliasMap: Map<string, string>,
  columns: string[],
  dataRows: Array<Array<unknown>>
): Record<string, string> {
  const normalized: Record<string, string> = {};
  const fallbackLookup = columns.map((col) => col.toLowerCase());

  for (const [canonical, rawHeader] of Object.entries(fieldMap)) {
    if (!rawHeader) continue;
    
    // For name fields, prioritize buyer/customer-specific columns
    if (canonical === 'first_name' || canonical === 'last_name') {
      // Priority order: buyer > customer > contact > name of > first name > name
      const priorityPatterns = [
        /buyer/i,           // Highest priority: "Name Of the Buyer", "Buyer Name"
        /customer/i,        // Second priority: "Customer Name"
        /contact\s+(da\s+)?first/i, // "Contact Da First Name"
        /^first\s*name/i,   // "First Name*"
        /^name\s*of\s+(the\s+)?(buyer|customer|person|contact)/i, // "Name Of the Buyer", "Name Of Customer"
        /^name\s*of/i,      // "Name Of 1", "Name Of S" (lower priority)
        /^name\s*$/i,       // Just "Name"
        /full\s*name/i      // "Full Name"
      ];
      
      // Find all matching columns with their priority scores
      const candidates: Array<{ col: string; priority: number; index: number }> = [];
      columns.forEach((col, idx) => {
        const colLower = col.toLowerCase();
        for (let i = 0; i < priorityPatterns.length; i++) {
          if (priorityPatterns[i].test(colLower)) {
            candidates.push({ col, priority: priorityPatterns.length - i, index: idx });
            break;
          }
        }
      });
      
      // Sort by priority (highest first), then by index (first occurrence)
      candidates.sort((a, b) => {
        if (a.priority !== b.priority) return b.priority - a.priority;
        return a.index - b.index;
      });
      
      // Try candidates in priority order
      for (const candidate of candidates) {
        if (validateMapping(canonical, candidate.col, columns, dataRows)) {
          normalized[canonical] = candidate.col;
          console.log(`✅ Mapped ${canonical} to "${candidate.col}" (priority: ${candidate.priority})`);
          break;
        }
      }
      
      // If no priority match found, fall back to original logic
      if (!normalized[canonical]) {
        const direct = aliasMap.get(rawHeader) || aliasMap.get(rawHeader.toLowerCase());
        if (direct && columns.includes(direct) && validateMapping(canonical, direct, columns, dataRows)) {
          normalized[canonical] = direct;
          continue;
        }

        const idx = fallbackLookup.indexOf(rawHeader.toLowerCase());
        if (idx !== -1) {
          const candidate = columns[idx];
          if (validateMapping(canonical, candidate, columns, dataRows)) {
            normalized[canonical] = candidate;
          }
          continue;
        }

        const matchIndex = columns.findIndex((col) => col.toLowerCase().includes(rawHeader.toLowerCase()));
        if (matchIndex !== -1) {
          const candidate = columns[matchIndex];
          if (validateMapping(canonical, candidate, columns, dataRows)) {
            normalized[canonical] = candidate;
          }
        }
      }
      continue;
    }
    
    // Original logic for non-name fields
    const direct = aliasMap.get(rawHeader) || aliasMap.get(rawHeader.toLowerCase());
    if (direct && columns.includes(direct) && validateMapping(canonical, direct, columns, dataRows)) {
      normalized[canonical] = direct;
      continue;
    }

    const idx = fallbackLookup.indexOf(rawHeader.toLowerCase());
    if (idx !== -1) {
      const candidate = columns[idx];
      if (validateMapping(canonical, candidate, columns, dataRows)) {
        normalized[canonical] = candidate;
      }
      continue;
    }

    const matchIndex = columns.findIndex((col) => col.toLowerCase().includes(rawHeader.toLowerCase()));
    if (matchIndex !== -1) {
      const candidate = columns[matchIndex];
      if (validateMapping(canonical, candidate, columns, dataRows)) {
        normalized[canonical] = candidate;
      }
    }
  }

  return normalized;
}

export function findColumn(columns: string[], patterns: string[]): string | null {
  for (const pattern of patterns) {
    for (const col of columns) {
      if (col.includes(pattern)) {
        return col;
      }
    }
  }
  return null;
}

function validateMapping(
  canonical: string,
  columnName: string,
  columns: string[],
  dataRows: Array<Array<unknown>>
): boolean {
  const idx = columns.indexOf(columnName);
  if (idx === -1) return false;

  const samples = dataRows
    .map((row) => (Array.isArray(row) ? sanitizeText(row[idx]) : ''))
    .filter((value) => value.length > 0)
    .slice(0, 12);

  if (samples.length === 0) return false;

  const valueMatches = (regex: RegExp) => samples.some((value) => regex.test(value));
  const stringMatches = (predicate: (value: string) => boolean) => samples.some(predicate);

  switch (canonical) {
    case 'first_name':
    case 'last_name': {
      // CRITICAL: If header clearly indicates a name field, accept it even if data is empty
      // Headers like "First Name*", "Contact Da First Name*", "Name Of 1" are authoritative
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
      
      // Check if column name matches name header patterns
      // PRIORITY: Reject columns that are clearly NOT buyer names (e.g., "Name of Source")
      const rejectPatterns = [
        /name\s+of\s+source/i,
        /source\s+name/i,
        /lead\s+source/i,
        /channel\s+name/i,
        /sub\s+source/i
      ];
      
      // If column name clearly indicates it's NOT a buyer name, reject it
      if (rejectPatterns.some(pattern => pattern.test(columnName))) {
        console.log(`❌ Rejecting "${columnName}" - it's a source/channel field, not a buyer name`);
        return false;
      }
      
      const isNameHeader = nameHeaderPatterns.some(pattern => pattern.test(columnName));
      if (isNameHeader) {
        console.log(`✅ Accepting name column "${columnName}" based on header pattern (even if data is empty)`);
        return true; // Accept if header clearly indicates name field
      }
      
      // Otherwise, validate data content
      const disqualifiers = ['company', 'dealer', 'source', 'lead', 'campaign', '.com', '@', 'www', 'http'];
      const valid = samples.filter((value) => {
        const lower = value.toLowerCase();
        if (/\b[A-Z0-9]{2,}\b/.test(value) && !value.includes(' ')) {
          return false;
        }
        return !disqualifiers.some((word) => lower.includes(word)) && /[a-zA-Z]/.test(value) && !/[0-9]/.test(value);
      });
      return valid.length >= Math.max(1, Math.floor(samples.length / 3));
    }
    case 'phone':
      return valueMatches(/\d{8,}/);
    case 'email':
      return valueMatches(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    case 'pincode':
      return valueMatches(/\b\d{6}\b/);
    case 'make':
      return stringMatches((value) => value.length <= 40 && /[a-zA-Z]/.test(value) && !value.toLowerCase().includes('source'));
    case 'model':
      return stringMatches((value) => value.length <= 40 && /[a-zA-Z0-9]/.test(value));
    default:
      return true;
  }
}
