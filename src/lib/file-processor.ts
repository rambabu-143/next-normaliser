import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { PreflightResult } from '@/types';

export function preflightFile(filename: string, content: ArrayBuffer, hardRowLimit: number = 200_000): PreflightResult {
  const name = filename.toLowerCase();
  const ext = name.endsWith('.csv') ? '.csv' : 
              name.endsWith('.xlsx') ? '.xlsx' : 
              name.endsWith('.xls') ? '.xls' : 
              name.endsWith('.xlsb') ? '.xlsb' : '';
  
  if (!ext) {
    return { ok: false, error: "Unsupported file type. Please upload .xlsx or .csv.", ext: "" };
  }
  
  // Note: .xls and .xlsb are supported via XLSX library which can read legacy formats
  // Only explicitly reject unsupported formats
  
  if (ext === '.xlsb') {
    return { ok: false, error: `${ext} not supported. Please re-export as .xlsx or .csv.`, ext };
  }
  
  if (content.byteLength === 0) {
    return { ok: false, error: "File appears to be empty.", ext };
  }
  
  // Rough size check (client-side limit)
  if (content.byteLength > 50 * 1024 * 1024) {
    return { ok: false, error: "File too large. Please split into smaller parts.", ext };
  }
  
  // Check for password protection (basic check)
  if (ext === '.xlsx' || ext === '.xls') {
    try {
      const workbook = XLSX.read(content, { type: 'array', password: undefined });
      // If we can read without password, it's not password protected
    } catch (error) {
      if (error instanceof Error && error.message.includes('password')) {
        return { ok: false, error: "Password-protected file detected. Please re-export without password.", ext };
      }
    }
  }
  
  // Estimate row count for hard limit check
  try {
    let estimatedRows = 0;
    if (ext === '.csv') {
      const text = new TextDecoder('utf-8').decode(content.slice(0, Math.min(content.byteLength, 1024 * 1024)));
      estimatedRows = (text.match(/\n/g) || []).length;
    } else if (ext === '.xlsx' || ext === '.xls') {
      const workbook = XLSX.read(content, { type: 'array' });
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      if (worksheet['!ref']) {
        const range = XLSX.utils.decode_range(worksheet['!ref']);
        estimatedRows = range.e.r + 1;
      }
    }
    
    if (estimatedRows > hardRowLimit) {
      return { 
        ok: false, 
        error: `File has ${estimatedRows.toLocaleString()} rows. Maximum ${hardRowLimit.toLocaleString()} rows allowed. Please split the file.`, 
        ext 
      };
    }
  } catch (error) {
    // If we can't estimate, continue with warning
    console.warn('Could not estimate row count:', error);
  }
  
  return { ok: true, warnings: [], ext };
}

export function readCSVSafely(content: ArrayBuffer, header?: number, nrows?: number): any[][] {
  const text = new TextDecoder('utf-8').decode(content);
  
  try {
    const result = Papa.parse(text, {
      header: false,
      skipEmptyLines: true,
      preview: nrows,
      transformHeader: (header) => header.trim(),
    });
    
    let data = result.data as any[][];
    
    if (header !== undefined && header > 0) {
      data = data.slice(header);
    }
    
    return data;
  } catch (error) {
    throw new Error(`Failed to parse CSV: ${error}`);
  }
}

export function readExcelSafely(content: ArrayBuffer, header?: number, nrows?: number, sheetName?: string): any[][] {
  try {
    // XLSX library can read both .xlsx and .xls formats automatically
    const workbook = XLSX.read(content, { type: 'array' });
    
    let worksheet;
    if (sheetName) {
      worksheet = workbook.Sheets[sheetName];
    } else {
      worksheet = workbook.Sheets[workbook.SheetNames[0]];
    }
    
    if (!worksheet) {
      throw new Error('No worksheet found');
    }
    
    // Use sheet_to_json with header: 1 to preserve merged cells and original layout
    const data = XLSX.utils.sheet_to_json(worksheet, { 
      header: 1, 
      defval: '',
      range: nrows ? `A1:Z${nrows}` : undefined,
      raw: false // Convert formulas to values but keep structure
    }) as any[][];
    
    if (header !== undefined && header > 0) {
      return data.slice(header);
    }
    
    return data;
  } catch (error) {
    throw new Error(`Failed to parse Excel: ${error}`);
  }
}

export function detectBestSheet(content: ArrayBuffer): { sheetName: string; score: number } {
  const workbook = XLSX.read(content, { type: 'array' });
  const anchors = ["phone", "mobile", "contact", "email", "make", "model", "variant", "title"];
  
  let bestSheet = workbook.SheetNames[0];
  let bestScore = 0;
  
  for (const sheetName of workbook.SheetNames) {
    try {
      const worksheet = workbook.Sheets[sheetName];
      const data = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' }) as any[][];
      
      let score = 0;
      const lim = Math.min(data.length, 5);
      
      for (let r = 0; r < lim; r++) {
        const vals = data[r].map(x => String(x).toLowerCase());
        for (const v of vals) {
          score += anchors.filter(a => v.includes(a)).length;
        }
      }
      
      if (score > bestScore) {
        bestScore = score;
        bestSheet = sheetName;
      }
    } catch (error) {
      continue;
    }
  }
  
  return { sheetName: bestSheet, score: bestScore };
}

export function sanitizeText(input: unknown): string {
  if (input === null || input === undefined) return "";
  if (typeof input === 'number' && Number.isNaN(input)) return "";

  let t = String(input);
  t = t.replace(/\u00a0/g, " "); // nbsp
  t = t.replace(/[\u200B-\u200D\uFEFF]/g, ""); // zero-width
  t = t.replace(/[\n\r]/g, " ");
  t = t.trim();
  
  return t;
}

export function sanitizeRow(row: Record<string, unknown>): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    sanitized[String(key)] = sanitizeText(value);
  }
  return sanitized;
}

export function toXLSXBytes(data: any[][]): ArrayBuffer {
  const worksheet = XLSX.utils.aoa_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Data");
  
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
}

export function toJSONLBytes(rows: Record<string, any>[]): Uint8Array {
  const jsonl = rows.map(row => JSON.stringify(row)).join('\n');
  return new TextEncoder().encode(jsonl);
}
