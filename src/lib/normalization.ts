import { NormalizedRow, SCHEMA_COLUMNS, FUEL_TYPES, TRANSMISSION_TYPES } from '@/types';
import { validatePhone, validateEmail, validatePincode, validatePersonalField, clampEnum } from './validation';
import { canonicalizeMakeName, matchMakeInText } from './make-aliases';

export function deterministicNormalize(
  fieldMap: Record<string, string>,
  batch: Record<string, any>[]
): NormalizedRow[] {
  const fuelAllowed = FUEL_TYPES;
  const transAllowed = TRANSMISSION_TYPES;

  const out: NormalizedRow[] = [];

  for (const row of batch) {
    const o: any = {};

    // Map canonical -> target with validation
    o["First Name*"] = validatePersonalField(getVal(row, fieldMap, "first_name"), "first_name");
    o["Last Name"] = validatePersonalField(getVal(row, fieldMap, "last_name"), "last_name");
    o["Mobile Number* (10 numerical)"] = validatePhone(getVal(row, fieldMap, "phone"));
    o["Email ID"] = validateEmail(getVal(row, fieldMap, "email"));
    
    // Get make and model values
    let rawMake = getVal(row, fieldMap, "make");
    let rawModel = getVal(row, fieldMap, "model");
    
    // Fix incorrectly split makes (e.g., "Volks" + "Wagen" → "Volkswagen")
    // Also handles cases like "Volks" + "Wagen Beetle" → "Volkswagen" + "Beetle"
    // Only fix if both make and model are present (to avoid breaking normal cases)
    if (rawMake && rawModel) {
      const combinedWithSpace = `${rawMake} ${rawModel}`.trim();
      const combinedWithoutSpace = `${rawMake}${rawModel}`.trim();
      
      // Try matching with space first (more common case)
      let detectedMake = matchMakeInText(combinedWithSpace);
      let combinedText = combinedWithSpace;
      
      // If no match with space, try without space
      if (!detectedMake || detectedMake.start !== 0) {
        detectedMake = matchMakeInText(combinedWithoutSpace);
        combinedText = combinedWithoutSpace;
      }
      
      // Also try with hyphen (handles "Volks-Wagen" case)
      if (!detectedMake || detectedMake.start !== 0) {
        const combinedWithHyphen = `${rawMake}-${rawModel}`.trim();
        detectedMake = matchMakeInText(combinedWithHyphen);
        if (detectedMake && detectedMake.start === 0) {
          combinedText = combinedWithHyphen;
        }
      }
      
      if (detectedMake && detectedMake.start === 0) {
        // Found a complete make name in the combined string
        const canonicalMake = canonicalizeMakeName(detectedMake.canonical);
        const remainingText = combinedText.substring(detectedMake.end).trim();
        
        // Check if the detected make extends beyond the original make
        // This indicates part of the model was actually part of the make name
        const originalMakeLength = rawMake.length;
        const detectedEnd = detectedMake.end;
        
        // If detected make extends beyond original make, part of model was part of make name
        if (detectedEnd > originalMakeLength) {
          // The remainingText already contains what's after the full make name in combined string
          // For "Volks Wagen Beetle" → remainingText = "Beetle" (after "Volkswagen")
          if (remainingText && remainingText.length > 0 && remainingText.length < 50) {
            // There's remaining text after the make name (e.g., "Beetle" in "Wagen Beetle")
            rawMake = canonicalMake;
            rawModel = remainingText; // Keep the remaining part as model
          } else {
            // All of model was part of make name (e.g., just "Wagen")
            rawMake = canonicalMake;
            rawModel = ""; // Will be filled from title/notes if available
          }
        } else if (remainingText && remainingText.length > 0 && remainingText.length < 50) {
          // Remaining text after the make looks like a valid model
          // This handles cases like "Volkswagen Virtus" where model is separate
          rawMake = canonicalMake;
          rawModel = remainingText;
        } else {
          // No remaining text, just fix the make
          rawMake = canonicalMake;
          // Keep original model if it doesn't look like part of make name
          // (This preserves normal cases where make and model are already correct)
        }
      }
      // If no match found, keep original make and model (normal case)
    }
    
    o["Make*"] = canonicalizeMakeName(rawMake);
    o["Model"] = rawModel;
    o["Variant"] = getVal(row, fieldMap, "variant");
    o["Fuel"] = clampEnum(getVal(row, fieldMap, "fuel"), fuelAllowed);
    o["Transmission"] = clampEnum(getVal(row, fieldMap, "transmission"), transAllowed);
    o["Color"] = getVal(row, fieldMap, "color");
    o["Year"] = getVal(row, fieldMap, "year");
    o["City"] = getVal(row, fieldMap, "city");
    o["State"] = getVal(row, fieldMap, "state");
    o["Pincode"] = validatePincode(getVal(row, fieldMap, "pincode"));
    const notes = getVal(row, fieldMap, "notes") || getVal(row, fieldMap, "vehicle_title");
    o["Notes"] = notes;

    // If key fields are missing, try extracting from title/notes
    if ((!o["Make*"]?.trim() || !o["Model"]?.trim()) && notes) {
      const extracted = extractFromTitle(notes);
      if (!o["Make*"]?.trim() && extracted.make) {
        o["Make*"] = canonicalizeMakeName(extracted.make);
      }
      if (!o["Model"]?.trim() && extracted.model) {
        o["Model"] = extracted.model;
      }
      if (!o["Variant"]?.trim() && extracted.variant) {
        o["Variant"] = extracted.variant;
      }
      if (!o["Fuel"]?.trim() && extracted.fuel) {
        o["Fuel"] = clampEnum(extracted.fuel, fuelAllowed);
      }
      if (!o["Transmission"]?.trim() && extracted.transmission) {
        o["Transmission"] = clampEnum(extracted.transmission, transAllowed);
      }
      if (!o["Color"]?.trim() && extracted.color) {
        o["Color"] = extracted.color;
      }
      if (!o["Year"]?.trim() && extracted.year) {
        o["Year"] = String(extracted.year);
      }
    }

    // Ensure canonical make label (handles Tata -> Tata Motors, etc.)
    o["Make*"] = canonicalizeMakeName(o["Make*"]);

    // Special case: If make is Land Rover or Range Rover but model is missing, extract model from notes
    if (o["Make*"]?.trim() && !o["Model"]?.trim() && notes) {
      const make = o["Make*"].trim();
      if (make === "Land Rover" || make === "Range Rover") {
        console.log(`🔍 DEBUG (Deterministic): Found ${make} make but missing model, attempting extraction from: "${notes}"`);
        const extracted = extractFromTitle(notes);
        if (extracted.model) {
          o["Model"] = extracted.model;
          console.log(`✅ DEBUG (Deterministic): Successfully extracted ${make} model: "${extracted.model}"`);
        } else {
          console.log(`❌ DEBUG (Deterministic): Failed to extract ${make} model from notes: "${notes}"`);
        }
      }
    }

    // Meta
    const reasons: string[] = [];
    if (!o["First Name*"]?.trim()) {
      reasons.push("MISSING_FIRST_NAME");
    }
    if (!o["Make*"]?.trim()) {
      reasons.push("MISSING_MAKE");
    }
    if (!o["Mobile Number* (10 numerical)"]?.trim()) {
      reasons.push("INVALID_PHONE");
    }

    o["_confidence_overall"] = reasons.length === 0 ? 0.9 : 0.6;
    o["_reasons"] = reasons;

    // Ensure all schema columns are present
    for (const col of SCHEMA_COLUMNS) {
      if (!(col in o)) {
        o[col] = "";
      }
    }

    out.push(o as NormalizedRow);
  }

  return out;
}

function getVal(row: Record<string, any>, fieldMap: Record<string, string>, key: string): string {
  const col = fieldMap[key];
  if (!col) {
    return "";
  }
  const value = row[col];
  return value === null || value === undefined ? "" : String(value);
}

export function extractFromTitle(title: string): Record<string, any> {
  if (!title) {
    return {};
  }

  const text = String(title);
  const low = text.toLowerCase();

  // Year
  let year: number | null = null;
  const yearMatch = low.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
  if (yearMatch) {
    try {
      const y = parseInt(yearMatch[1]);
      if (y >= 1990 && y <= 2100) {
        year = y;
      }
    } catch (error) {
      year = null;
    }
  }

  // Fuel
  let fuel: string | null = null;
  for (const f of ["petrol", "diesel", "cng", "electric", "hybrid"]) {
    if (low.includes(f)) {
      fuel = f.charAt(0).toUpperCase() + f.slice(1);
      break;
    }
  }

  // Transmission
  const transMap: Record<string, string> = {
    "amt": "AMT", "at": "AT", "cvt": "CVT", "dct": "DCT", 
    "dsg": "DSG", "mt": "MT", "ivt": "CVT"
  };
  let transmission: string | null = null;
  for (const [k, v] of Object.entries(transMap)) {
    if (new RegExp(`\\b${k}\\b`).test(low)) {
      transmission = v;
      break;
    }
  }

  // Color
  const colors = [
    "white", "black", "red", "blue", "silver", "grey", "gray", 
    "green", "yellow", "orange", "brown", "gold", "beige", "maroon"
  ];
  let color: string | null = null;
  for (const c of colors) {
    if (new RegExp(`\\b${c}\\b`).test(low)) {
      color = c.charAt(0).toUpperCase() + c.slice(1);
      break;
    }
  }

  // Make detection
  let make: string | null = null;
  let makeFound: string | null = null;
  let makeEndPosition: number = -1; // Track where the make ends in the original text
  
  // Check for Land Rover specific patterns first
  if (low.includes('range rover')) {
    make = 'Range Rover';
    makeFound = 'range rover';
    makeEndPosition = low.indexOf('range rover') + 'range rover'.length;
  } else if (low.includes('land rover range')) {
    // Special case: "Land Rover Range" should be treated as "Range Rover"
    make = 'Range Rover';
    makeFound = 'land rover range';
    makeEndPosition = low.indexOf('land rover range') + 'land rover range'.length;
  } else if (low.includes('land rover')) {
    make = 'Land Rover';
    makeFound = 'land rover';
    makeEndPosition = low.indexOf('land rover') + 'land rover'.length;
  } else {
    // Check other makes using alias patterns
    const detected = matchMakeInText(text);
    if (detected) {
      make = detected.canonical;
      makeFound = detected.pattern;
      makeEndPosition = detected.end; // Use the end position from match
    }
  }

  // Derive model and variant by removing known parts
  let model: string | null = null;
  let variant: string | null = null;
  let cleaned = text;

  // Remove year
  if (year) {
    cleaned = cleaned.replace(new RegExp(`\\b${year}\\b`), " ");
  }

  // Remove fuel words
  if (fuel) {
    cleaned = cleaned.replace(new RegExp(fuel, "gi"), " ");
  }

  // Remove transmission keywords
  for (const k of Object.keys(transMap)) {
    cleaned = cleaned.replace(new RegExp(`\\b${k}\\b`, "gi"), " ");
  }

  // Remove color
  if (color) {
    cleaned = cleaned.replace(new RegExp(color, "gi"), " ");
  }

  // Tokenize and try to find model tokens after make
  const tokens = cleaned.split(/[^A-Za-z0-9+()\/.-]+/).filter(t => t);
  
  if (make && makeFound) {
    try {
      // Special handling for Land Rover and Range Rover
      if (make === 'Range Rover') {
        // Extract Range Rover models
        const rangeRoverModels = ['sport', 'evoque', 'velar', 'sv', 'autobiography'];
        for (const modelName of rangeRoverModels) {
          if (low.includes(modelName)) {
            model = `Range Rover ${modelName.charAt(0).toUpperCase() + modelName.slice(1)}`;
            break;
          }
        }
        if (!model) {
          model = 'Range Rover';
        }
      } else if (make === 'Land Rover') {
        // Extract Land Rover models
        const landRoverModels = ['discovery sport', 'discovery', 'defender', 'freelander', 'lr2', 'lr3', 'lr4'];
        for (const modelName of landRoverModels) {
          if (low.includes(modelName)) {
            // Handle multi-word models properly
            if (modelName.includes(' ')) {
              model = modelName.split(' ').map(word => 
                word.charAt(0).toUpperCase() + word.slice(1)
              ).join(' ');
            } else {
              model = modelName.charAt(0).toUpperCase() + modelName.slice(1);
            }
            break;
          }
        }
      } else {
        // Standard model extraction for other makes
        // Use the end position from matchMakeInText directly (it's relative to original text)
        if (makeFound && makeEndPosition >= 0 && makeEndPosition < text.length) {
          // Extract everything after the make in the original text
          const afterMake = text.substring(makeEndPosition).trim();
          if (afterMake) {
            // Remove fuel/transmission/color/year from the remaining text
            let modelText = afterMake;
            if (fuel) {
              modelText = modelText.replace(new RegExp(fuel, "gi"), " ").trim();
            }
            for (const k of Object.keys(transMap)) {
              modelText = modelText.replace(new RegExp(`\\b${k}\\b`, "gi"), " ").trim();
            }
            if (color) {
              modelText = modelText.replace(new RegExp(color, "gi"), " ").trim();
            }
            if (year) {
              modelText = modelText.replace(new RegExp(`\\b${year}\\b`), " ").trim();
            }
            
            // Tokenize and extract model
            const afterTokens = modelText.split(/[^A-Za-z0-9+()\/.-]+/).filter(t => t);
            if (afterTokens.length > 0) {
              model = afterTokens[0];
              if (afterTokens.length > 1 && afterTokens[1].length <= 6) {
                model = `${model} ${afterTokens[1]}`.trim();
              }
              variant = afterTokens.slice(model.split(' ').length).join(' ').trim() || null;
            }
          }
        } else if (makeFound) {
          // Fallback: try finding make in cleaned text
          const cleanedLower = cleaned.toLowerCase();
          const makeIndex = cleanedLower.indexOf(makeFound);
          if (makeIndex !== -1) {
            const afterRaw = cleaned.substring(makeIndex + makeFound.length).trim();
            if (afterRaw) {
              const afterTokens = afterRaw.split(/[^A-Za-z0-9+()\/.-]+/).filter(t => t);
              if (afterTokens.length > 0) {
                model = afterTokens[0];
                if (afterTokens.length > 1 && afterTokens[1].length <= 6) {
                  model = `${model} ${afterTokens[1]}`.trim();
                }
                variant = afterTokens.slice(model.split(' ').length).join(' ').trim() || null;
              }
            }
          }
        }
        if (!model) {
          const mi = tokens.findIndex(t => 
            makeFound && (t.toLowerCase() === makeFound || t.toLowerCase().includes(makeFound))
          );
          if (mi !== -1) {
            const after = tokens.slice(mi + 1);
            if (after.length > 0) {
              model = after[0];
              if (after.length > 1 && after[1].length <= 6) {
                model = `${model} ${after[1]}`.trim();
              }
              variant = after.slice(model.split(' ').length).join(' ').trim() || null;
            }
          }
        }
      }
    } catch (error) {
      // Ignore errors
    }
  }

  // Additional Land Rover model extraction (for cases where make is already identified)
  if (make === 'Land Rover' && !model) {
    const landRoverModels = ['discovery sport', 'discovery', 'defender', 'freelander', 'lr2', 'lr3', 'lr4'];
    for (const modelName of landRoverModels) {
      if (low.includes(modelName)) {
        // Handle multi-word models properly
        if (modelName.includes(' ')) {
          model = modelName.split(' ').map(word => 
            word.charAt(0).toUpperCase() + word.slice(1)
          ).join(' ');
        } else {
          model = modelName.charAt(0).toUpperCase() + modelName.slice(1);
        }
        break;
      }
    }
  }

  // Additional Range Rover model extraction (for cases where make is already identified)
  if (make === 'Range Rover' && !model) {
    const rangeRoverModels = ['sport', 'evoque', 'velar', 'sv', 'autobiography'];
    for (const modelName of rangeRoverModels) {
      if (low.includes(modelName)) {
        model = `Range Rover ${modelName.charAt(0).toUpperCase() + modelName.slice(1)}`;
        break;
      }
    }
    if (!model) {
      model = 'Range Rover';
    }
  }

  // Fallback: if no make detected, assume first token(s) are make/model
  if (!make && tokens.length > 0) {
    make = tokens[0].charAt(0).toUpperCase() + tokens[0].slice(1);
    if (tokens.length > 1) {
      model = tokens[1];
      if (tokens.length > 2) {
        variant = tokens.slice(2).join(' ') || null;
      }
    }
  }

  const out: Record<string, any> = {};
  const canonicalMake = canonicalizeMakeName(make);
  if (canonicalMake) out.make = canonicalMake;
  if (model) out.model = model;
  if (variant) out.variant = variant;
  if (fuel) out.fuel = fuel;
  if (transmission) out.transmission = transmission;
  if (color) out.color = color;
  if (year) out.year = year;

  return out;
}

export function canonicalToTarget(item: Record<string, any>): NormalizedRow {
  const sval = (x: any): string => x === null || x === undefined ? "" : String(x);

  const o: any = {};
  o["First Name*"] = sval(item.first_name || "");
  o["Last Name"] = sval(item.last_name || "");
  o["Mobile Number* (10 numerical)"] = validatePhone(sval(item.phone || ""));
  o["Email ID"] = sval(item.email || "");
  o["Make*"] = sval(item.make || "");
  o["Model"] = sval(item.model || "");
  o["Variant"] = sval(item.variant || "");
  
  const fuel = sval(item.fuel || "");
  o["Fuel"] = FUEL_TYPES.includes(fuel as any) ? fuel : (fuel ? "" : "");
  
  const trans = sval(item.transmission || "");
  o["Transmission"] = TRANSMISSION_TYPES.includes(trans as any) ? trans : (trans ? "" : "");
  
  o["Color"] = sval(item.color || "");
  o["Year"] = sval(item.year || "");
  o["City"] = sval(item.city || "");
  o["State"] = sval(item.state || "");
  o["Pincode"] = validatePincode(sval(item.pincode || ""));
  const notes = sval(item.notes || "") || sval(item.vehicle_title || "");
  o["Notes"] = notes;

  // Preserve meta
  if (item._confidence_overall !== undefined) {
    o["_confidence_overall"] = item._confidence_overall;
  }
  if (item._reasons && Array.isArray(item._reasons)) {
    o["_reasons"] = item._reasons;
  }

  // Ensure all schema columns are present
  for (const col of SCHEMA_COLUMNS) {
    if (!(col in o)) {
      o[col] = "";
    }
  }

  return o as NormalizedRow;
}
