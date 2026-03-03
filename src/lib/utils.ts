import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function downloadFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadJSONL(data: any[], filename: string) {
  const jsonlContent = data.map(item => JSON.stringify(item)).join('\n');
  const blob = new Blob([jsonlContent], { type: 'application/jsonl' });
  downloadFile(blob, filename);
}

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 Bytes'
  
  const k = 1024
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

export function formatNumber(num: number): string {
  return new Intl.NumberFormat().format(num)
}

export function formatPercentage(num: number): string {
  return `${num.toFixed(1)}%`
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export function debounce<T extends (...args: any[]) => any>(
  func: T,
  wait: number
): (...args: Parameters<T>) => void {
  let timeout: NodeJS.Timeout
  return (...args: Parameters<T>) => {
    clearTimeout(timeout)
    timeout = setTimeout(() => func(...args), wait)
  }
}

export function generateId(): string {
  return Math.random().toString(36).substr(2, 9)
}

export function adfXmlToRows(xml: string): Record<string, string>[] {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'text/xml');
    const prospects = Array.from(doc.getElementsByTagName('prospect'));
    const rows: Record<string, string>[] = [];
    for (const p of prospects) {
      const get = (tag: string) => (p.getElementsByTagName(tag)[0]?.textContent || '').trim();
      const row: Record<string, string> = {
        'Name': `${get('first_name')} ${get('last_name')}`.trim(),
        'Phone Number': get('phone'),
        'Email Id': get('email'),
        'Inventory Title': `${get('year')} ${get('make')} ${get('model')}`.trim(),
        'City': get('city'),
        'Project Name ': get('provider'),
      };
      rows.push(row);
    }
    return rows;
  } catch {
    return [];
  }
}

// Make/Model normalizer to match Python logic:
// - Lowercase, trim, remove accents, keep only [a-z0-9]
// - Return empty string if input is empty or becomes empty after normalization
export function normalizeMakeModel(value: unknown): string {
  if (value === null || value === undefined) return ''
  const s = String(value).trim().toLowerCase()
  if (!s) return ''
  // Remove accents using Unicode normalization; replace non a-z0-9 with ''
  const ascii = s.normalize('NFKD').replace(/\p{Diacritic}+/gu, '')
  const alnum = ascii.replace(/[^a-z0-9]+/g, '')
  return alnum
}

