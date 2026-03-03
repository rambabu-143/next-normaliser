const BASE_MAKES = [
  // Indian Manufacturers
  'Maruti Suzuki',
  'Tata Motors',
  'Mahindra',
  'Force Motors',
  'Ashok Leyland',
  'Hindustan Motors',
  'Premier',
  'Eicher Polaris',
  'ICML',
  'Maini',
  'Sipani',
  'Mahindra-Renault',
  
  // Popular International Brands
  'Hyundai',
  'Toyota',
  'Honda',
  'Ford',
  'Volkswagen',
  'Renault',
  'Nissan',
  'Kia',
  'Skoda',
  'Jeep',
  'BMW',
  'Mercedes-Benz',
  'Audi',
  'Volvo',
  'MG',
  'Citroen',
  'Fiat',
  'Land Rover',
  'Range Rover',
  'Mitsubishi',
  'Subaru',
  'Peugeot',
  'Isuzu',
  'Datsun',
  'Opel',
  'Chevrolet',
  'GMC',
  'Chrysler',
  'Dodge',
  'Hummer',
  'Tesla',
  'BYD',
  
  // Luxury Brands
  'Aston Martin',
  'Bentley',
  'Rolls-Royce',
  'Lamborghini',
  'Ferrari',
  'Bugatti',
  'Maserati',
  'Porsche',
  'Jaguar',
  'Lexus',
  'Genesis',
  'Infiniti',
  'Acura',
  'Maybach',
  'McLaren',
  'Lotus',
  'Caterham',
  
  // Other Brands
  'MINI',
  'Smart',
  'Saab',
  'Daewoo',
  'DC',
  'Holden',
  'Humber',
  'Morris',
  'Austin',
  'Pontiac',
  'Studebaker',
  'Willys',
  'Ssangyong',
  'Cadillac',
  'Ram',
  'Haval',
  'Great Wall',
  'Changan',
  'Mahindra Electric',
  'San',
];

const ADDITIONAL_ALIASES: Record<string, string> = {
  // Tata Motors
  'tata': 'Tata Motors',
  'tata motors': 'Tata Motors',
  'tatamotors': 'Tata Motors',
  
  // Maruti Suzuki
  'maruti': 'Maruti Suzuki',
  'marutisuzuki': 'Maruti Suzuki',
  'suzuki': 'Maruti Suzuki',
  
  // Force Motors
  'force': 'Force Motors',
  'force motor': 'Force Motors',
  'force motors': 'Force Motors',
  'forcemotors': 'Force Motors',
  
  // MG / Morris Garages
  'morris garage': 'MG',
  'morris garages': 'MG',
  'morrisgarage': 'MG',
  'morrisgarages': 'MG',
  'morris': 'MG',
  'mg motor': 'MG',
  'mg motors': 'MG',
  'mg': 'MG',
  
  // Aston Martin
  'aston': 'Aston Martin',
  'aston martin': 'Aston Martin',
  'astonmartin': 'Aston Martin',
  
  // Volkswagen
  'volkswagon': 'Volkswagen',
  'vw': 'Volkswagen',
  
  // Mercedes-Benz
  'merc': 'Mercedes-Benz',
  'mercedes': 'Mercedes-Benz',
  'benz': 'Mercedes-Benz',
  'mercedes benz': 'Mercedes-Benz',
  'mercedesbenz': 'Mercedes-Benz',
  
  // BMW
  'bmw': 'BMW',
  
  // Range Rover / Land Rover
  'rr': 'Range Rover',
  'range rover': 'Range Rover',
  'rangerover': 'Range Rover',
  'land rover range': 'Range Rover',
  'land rover': 'Land Rover',
  'landrover': 'Land Rover',
  'lr': 'Land Rover',
  
  // Great Wall
  'greatwall': 'Great Wall',
  'great wall': 'Great Wall',
  
  // Mahindra Electric
  'mahindra electric mobility': 'Mahindra Electric',
  'mahindra electric': 'Mahindra Electric',
  
  // MINI
  'mini': 'MINI',
  'mini cooper': 'MINI',
  
  // Rolls-Royce
  'rolls royce': 'Rolls-Royce',
  'rollsroyce': 'Rolls-Royce',
  // Note: 'rr' alias is used for Range Rover (more common in Indian market)
  
  // SsangYong
  'ssangyong': 'Ssangyong',
  'ssang yong': 'Ssangyong',
  
  // Eicher Polaris
  'eicher': 'Eicher Polaris',
  'polaris': 'Eicher Polaris',
  'eicher polaris': 'Eicher Polaris',
  
  // Mahindra-Renault
  'mahindra renault': 'Mahindra-Renault',
  'mahindrerenault': 'Mahindra-Renault',
  
  // Hindustan Motors
  'hm': 'Hindustan Motors',
  'hindustan motors': 'Hindustan Motors',
  'hindustanmotors': 'Hindustan Motors',
  
  // Ashok Leyland
  'ashok leyland': 'Ashok Leyland',
  'ashokleyland': 'Ashok Leyland',
  'al': 'Ashok Leyland',
  
  // Premier
  'premier': 'Premier',
  
  // ICML
  'icml': 'ICML',
  
  // Maini
  'maini': 'Maini',
  
  // Sipani
  'sipani': 'Sipani',
  
  // San
  'san': 'San',
};

const aliasMap = new Map<string, string>();
for (const make of BASE_MAKES) {
  aliasMap.set(make.toLowerCase(), make);
}
for (const [alias, canonical] of Object.entries(ADDITIONAL_ALIASES)) {
  aliasMap.set(alias.toLowerCase(), canonical);
}

type AliasEntry = { pattern: string; canonical: string };
const aliasEntries: AliasEntry[] = Array.from(aliasMap.entries())
  .map(([pattern, canonical]) => ({ pattern, canonical }))
  .sort((a, b) => b.pattern.length - a.pattern.length);

function isBoundaryChar(ch: string | undefined): boolean {
  if (!ch) return true;
  return !/[a-z0-9]/i.test(ch);
}

function matchesWithBoundaries(text: string, index: number, length: number): boolean {
  const before = index === 0 ? ' ' : text[index - 1];
  const afterIndex = index + length;
  const after = afterIndex >= text.length ? ' ' : text[afterIndex];
  return isBoundaryChar(before) && isBoundaryChar(after);
}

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

export function getKnownMakes(): string[] {
  return Array.from(new Set([...BASE_MAKES, ...aliasEntries.map(entry => entry.canonical)]))
    .sort((a, b) => a.localeCompare(b));
}

export function matchMakeInText(text: string | null | undefined): { canonical: string; start: number; end: number; pattern: string } | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  
  // First pass: Try strict boundary matching (preferred for accuracy)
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
  
  // Second pass: Try matching at start of string without strict boundaries
  // This handles concatenated strings like "TataMotorsTiago" or "VolkswagenVirtus"
  for (const entry of aliasEntries) {
    if (lower.startsWith(entry.pattern)) {
      // Check if there's a valid continuation (model name)
      const afterMatch = text.substring(entry.pattern.length);
      // If the next character is uppercase, space, or end of string, it's likely a valid match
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
    
    // Also try matching the normalized version (spaces removed) at start
    const normalizedPattern = entry.pattern.replace(/\s+/g, '');
    if (normalizedPattern.length > 0 && lower.startsWith(normalizedPattern)) {
      const afterMatch = text.substring(normalizedPattern.length);
      if (afterMatch.length === 0 || 
          /^[A-Z]/.test(afterMatch) || 
          /^\s/.test(afterMatch) ||
          /^[^a-z0-9]/.test(afterMatch)) {
        return {
          canonical: entry.canonical,
          start: 0,
          end: normalizedPattern.length,
          pattern: normalizedPattern,
        };
      }
    }
  }
  
  return null;
}
