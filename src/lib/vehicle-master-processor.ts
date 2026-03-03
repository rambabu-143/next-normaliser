// Vehicle Master Data Processor and Fuzzy Matching System
import * as XLSX from 'xlsx';
import * as path from 'path';
import { canonicalizeMakeName } from './make-aliases';

export interface VehicleMasterData {
  make: string;
  model: string;
  variant?: string;
}

export interface FuzzyMatchResult {
  original: string;
  matched: string;
  confidence: number;
  method: string;
}

export class VehicleMasterDataProcessor {
  private masterData: VehicleMasterData[] = [];
  private makeIndex: Map<string, string[]> = new Map();
  private modelIndex: Map<string, string[]> = new Map();
  private loadPromise: Promise<void> | null = null;
  private isLoaded: boolean = false;

  constructor() {
    // Start loading immediately but don't block
    this.loadPromise = this.loadMasterData();
    this.loadPromise
      .then(() => {
        this.isLoaded = true;
        console.log(`✅ Master data loading completed. Total entries: ${this.masterData.length}`);
      })
      .catch(error => {
        console.error('❌ Failed to load master data:', error);
        this.loadHardcodedData();
        this.isLoaded = true;
      });
  }

  // Ensure data is loaded before use
  private async ensureLoaded(): Promise<void> {
    if (this.isLoaded) return;
    if (this.loadPromise) {
      await this.loadPromise;
    }
  }

  private async loadMasterData(): Promise<void> {
    try {
      console.log('📊 Reading vehicle_master_data.xlsx...');
      console.log('Current working directory:', process.cwd());
      
      // Try multiple possible locations for the master data file
      const possiblePaths = [
        path.join(process.cwd(), 'vehicle_master_data.xlsx'),
        path.resolve(process.cwd(), 'vehicle_master_data.xlsx'),
        path.join(process.cwd(), 'src', 'lib', 'vehicle_master_data.xlsx'),
        // Also try from the project root if __dirname is available
        ...(typeof __dirname !== 'undefined' ? [
          path.join(__dirname, 'vehicle_master_data.xlsx'),
          path.join(__dirname, '..', 'vehicle_master_data.xlsx'),
          path.join(__dirname, '..', '..', 'vehicle_master_data.xlsx'),
        ] : []),
      ];
      
      console.log('Checking paths:', possiblePaths);
      
      let workbook: XLSX.WorkBook | null = null;
      let filePath: string | null = null;
      const fs = require('fs');
      
      for (const testPath of possiblePaths) {
        try {
          const normalizedPath = path.normalize(testPath);
          console.log(`Checking: ${normalizedPath}`);
          
          if (fs.existsSync(normalizedPath)) {
            console.log(`✅ File exists at: ${normalizedPath}`);
            filePath = normalizedPath;
            
            // Try reading with fs.readFileSync first, then parse with XLSX
            // This handles cases where the file might be locked or need special handling
            try {
              const fileBuffer = fs.readFileSync(normalizedPath);
              workbook = XLSX.read(fileBuffer, { type: 'buffer' });
              console.log(`✅ Successfully loaded master data file from: ${normalizedPath}`);
              break;
            } catch (readError: any) {
              console.log(`❌ Error reading file ${normalizedPath}:`, readError.message);
              // Try XLSX.readFile as fallback
              try {
                workbook = XLSX.readFile(normalizedPath);
                console.log(`✅ Successfully loaded master data file (via readFile) from: ${normalizedPath}`);
                break;
              } catch (readFileError: any) {
                console.log(`❌ Error with XLSX.readFile ${normalizedPath}:`, readFileError.message);
                // Continue to next path
                continue;
              }
            }
          } else {
            console.log(`❌ File not found at: ${normalizedPath}`);
          }
        } catch (e: any) {
          console.log(`❌ Error checking path ${testPath}:`, e.message);
          // Try next path
          continue;
        }
      }
      
      if (!workbook || !filePath) {
        console.error(`❌ Master data file not found in any of these locations:`);
        possiblePaths.forEach(p => console.error(`  - ${p}`));
        throw new Error(`Master data file not found. Checked: ${possiblePaths.join(', ')}`);
      }
      const sheetName = workbook.SheetNames[0]; // First sheet
      const worksheet = workbook.Sheets[sheetName];
      
      // Convert Excel data to our format
      const jsonData = XLSX.utils.sheet_to_json(worksheet);
      
      this.masterData = jsonData.map((row: any) => ({
        make: row['Make*'] || row['make'] || '',
        model: row['Model Name*'] || row['model'] || '',
        variant: row['Variant*'] || row['variant'] || ''
      })).filter(item => item.make && item.model); // Filter out empty rows
      
      this.buildIndexes();
      console.log(`✅ Loaded ${this.masterData.length} vehicle master data entries from Excel`);
      
    } catch (error) {
      console.error('❌ Error loading master data from Excel:', error);
      console.log('🔄 Falling back to hardcoded data...');
      
      // Fallback to hardcoded data
      this.loadHardcodedData();
    }
  }

  private loadHardcodedData(): void {
    try {
      // Fallback hardcoded data
      this.masterData = [
        // Mercedes-Benz models
        { make: 'Mercedes-Benz', model: 'GLA' },
        { make: 'Mercedes-Benz', model: 'GLC' },
        { make: 'Mercedes-Benz', model: 'E-Class' },
        { make: 'Mercedes-Benz', model: 'A-Class' },
        { make: 'Mercedes-Benz', model: 'C-Class' },
        { make: 'Mercedes-Benz', model: 'S-Class' },
        
        // Range Rover models (CORRECTED - these are separate models, not variants)
        { make: 'Range Rover', model: 'Range Rover' },
        { make: 'Range Rover', model: 'Range Rover Sport' },
        { make: 'Range Rover', model: 'Range Rover Evoque' },
        { make: 'Range Rover', model: 'Range Rover Velar' },
        
        // MG models
        { make: 'MG', model: 'Hector' },
        { make: 'MG', model: 'Astor' },
        { make: 'MG', model: 'ZS' },
        { make: 'MG', model: 'Comet EV' },
        
        // Skoda models
        { make: 'Skoda', model: 'Slavia' },
        { make: 'Skoda', model: 'Kodiaq' },
        { make: 'Skoda', model: 'Octavia' },
        { make: 'Skoda', model: 'Superb' },
        
        // Volkswagen models
        { make: 'Volkswagen', model: 'Virtus' },
        { make: 'Volkswagen', model: 'Polo' },
        { make: 'Volkswagen', model: 'Vento' },
        { make: 'Volkswagen', model: 'Tiguan' },
        
        // BMW models
        { make: 'BMW', model: 'X5' },
        { make: 'BMW', model: 'X3' },
        { make: 'BMW', model: 'X7' },
        { make: 'BMW', model: '3 Series' },
        { make: 'BMW', model: '5 Series' },
        
        // Toyota models
        { make: 'Toyota', model: 'Innova' },
        { make: 'Toyota', model: 'Innova Crysta' },
        { make: 'Toyota', model: 'Fortuner' },
        { make: 'Toyota', model: 'Camry' },
        { make: 'Toyota', model: 'Corolla' },
        { make: 'Toyota', model: 'Vellfire' },
        
        // Hyundai models
        { make: 'Hyundai', model: 'Creta' },
        { make: 'Hyundai', model: 'Creta Electric' },
        { make: 'Hyundai', model: 'Verna' },
        { make: 'Hyundai', model: 'Aura' },
        { make: 'Hyundai', model: 'Seltos' },
        { make: 'Hyundai', model: 'Venue' },
        { make: 'Hyundai', model: 'i20' },
        { make: 'Hyundai', model: 'i10' },
        
        // Audi models
        { make: 'Audi', model: 'A6' },
        { make: 'Audi', model: 'A4' },
        { make: 'Audi', model: 'A3' },
        { make: 'Audi', model: 'Q7' },
        { make: 'Audi', model: 'Q5' },
        { make: 'Audi', model: 'Q3' },
        
        // Mini models
        { make: 'Mini', model: 'Cooper' },
        { make: 'Mini', model: 'Cooper SE' },
        { make: 'Mini', model: 'Countryman' },
        
        // Volvo models
        { make: 'Volvo', model: 'XC90' },
        { make: 'Volvo', model: 'XC60' },
        { make: 'Volvo', model: 'XC40' },
        { make: 'Volvo', model: 'S90' },
        
        // Kia models
        { make: 'Kia', model: 'Seltos' },
        { make: 'Kia', model: 'Sonet' },
        { make: 'Kia', model: 'Carens' },
        { make: 'Kia', model: 'Carnival' },
      ];

      this.buildIndexes();
      console.log(`✅ Loaded ${this.masterData.length} vehicle master data entries`);
    } catch (error) {
      console.error('❌ Error loading master data:', error);
    }
  }

  private buildIndexes(): void {
    // Build make index (case-insensitive)
    const makes = [...new Set(this.masterData.map(item => item.make.toLowerCase()))];
    makes.forEach(make => {
      const models = this.masterData
        .filter(item => item.make.toLowerCase() === make)
        .map(item => item.model);
      this.makeIndex.set(make, models);
    });

    // Build model index (case-insensitive)
    const models = [...new Set(this.masterData.map(item => item.model.toLowerCase()))];
    models.forEach(model => {
      const makes = this.masterData
        .filter(item => item.model.toLowerCase() === model)
        .map(item => item.make);
      this.modelIndex.set(model, makes);
    });
  }

  // String similarity using Levenshtein distance
  private calculateSimilarity(str1: string, str2: string): number {
    const longer = str1.length > str2.length ? str1 : str2;
    const shorter = str1.length > str2.length ? str2 : str1;
    
    if (longer.length === 0) return 1.0;
    
    const distance = this.levenshteinDistance(longer, shorter);
    return (longer.length - distance) / longer.length;
  }

  private levenshteinDistance(str1: string, str2: string): number {
    const matrix = Array(str2.length + 1).fill(null).map(() => Array(str1.length + 1).fill(null));
    
    for (let i = 0; i <= str1.length; i++) matrix[0][i] = i;
    for (let j = 0; j <= str2.length; j++) matrix[j][0] = j;
    
    for (let j = 1; j <= str2.length; j++) {
      for (let i = 1; i <= str1.length; i++) {
        const indicator = str1[i - 1] === str2[j - 1] ? 0 : 1;
        matrix[j][i] = Math.min(
          matrix[j][i - 1] + 1,     // deletion
          matrix[j - 1][i] + 1,     // insertion
          matrix[j - 1][i - 1] + indicator // substitution
        );
      }
    }
    
    return matrix[str2.length][str1.length];
  }

  // Find closest make match (OPTIMIZED: Keep LLM make unchanged)
  public async findClosestMake(inputMake: string): Promise<FuzzyMatchResult> {
    await this.ensureLoaded();
    return this.findClosestMakeSync(inputMake);
  }

  private static readonly MAKE_SIMILARITY_THRESHOLD = 0.8;

  private findClosestMakeSync(inputMake: string): FuzzyMatchResult {
    if (!inputMake || inputMake.trim() === '') {
      return { original: inputMake, matched: '', confidence: 0, method: 'empty' };
    }

    const canonicalInputMake = canonicalizeMakeName(inputMake);
    // Normalize input make for comparison
    const normalizedInput = this.normalizeModelForComparison(canonicalInputMake);
    
    // Check if this make exists in master data (exact match after normalization)
    const existingMake = this.masterData.find(item => 
      this.normalizeModelForComparison(item.make) === normalizedInput
    );

    if (existingMake) {
      // Return original case from master data
      return { 
        original: inputMake, 
        matched: existingMake.make, 
        confidence: 1.0, 
        method: 'exact_normalized' 
      };
    }

    // If no exact match, compute similarity against all master makes
    let bestMatch: string | null = null;
    let bestScore = 0;

    for (const item of this.masterData) {
      const normalizedMaster = this.normalizeModelForComparison(item.make);
      if (!normalizedMaster) continue;
      const score = this.calculateSimilarity(normalizedInput, normalizedMaster);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = item.make;
      }
    }

    if (bestMatch && bestScore >= VehicleMasterDataProcessor.MAKE_SIMILARITY_THRESHOLD) {
      return {
        original: inputMake,
        matched: bestMatch,
        confidence: bestScore,
        method: 'fuzzy_match'
      };
    }

    // If similarity too low, keep canonicalized input
    return { 
      original: inputMake, 
      matched: canonicalInputMake,
      confidence: 1.0, 
      method: canonicalInputMake !== inputMake ? 'canonicalized_alias' : 'keep_original'
    };
  }

  // Find closest model match (OPTIMIZED: Filter by make first, then compare models)
  public async findBestModelMatch(inputModel: string, make: string): Promise<FuzzyMatchResult> {
    await this.ensureLoaded();
    return this.findBestModelMatchSync(inputModel, make);
  }

  private findBestModelMatchSync(inputModel: string, make: string): FuzzyMatchResult {
    if (!inputModel || inputModel.trim() === '') {
      return { original: inputModel, matched: '', confidence: 0, method: 'empty' };
    }

    // Normalize input for comparison
    const canonicalMake = canonicalizeMakeName(make);
    const normalizedInputModel = this.normalizeModelForComparison(inputModel);
    const normalizedMake = this.normalizeModelForComparison(canonicalMake);
    
    // STEP 1: Filter master data by make first (EFFICIENT!)
    const makeModels = this.masterData.filter(item => 
      this.normalizeModelForComparison(item.make) === normalizedMake
    );
    
    if (makeModels.length === 0) {
      return { 
        original: inputModel, 
        matched: inputModel, 
        confidence: 0, 
        method: 'no_make_models' 
      };
    }

    // STEP 2: Extract unique models for this make
    const uniqueModels = [...new Set(makeModels.map(item => item.model))];

    // Priority 1: Exact match (after normalization)
    for (const model of uniqueModels) {
      const normalizedModel = this.normalizeModelForComparison(model);
      if (normalizedModel === normalizedInputModel) {
        return { 
          original: inputModel, 
          matched: model, 
          confidence: 1.0, 
          method: 'exact_normalized' 
        };
      }
    }

    // Priority 2: Starts with match (LLM model starts with master model)
    // Sort by length (longest first) to prioritize more specific matches
    const sortedModels = uniqueModels.sort((a, b) => b.length - a.length);
    
    for (const model of sortedModels) {
      const normalizedModel = this.normalizeModelForComparison(model);
      if (normalizedInputModel.startsWith(normalizedModel)) {
        return { 
          original: inputModel, 
          matched: model, 
          confidence: 1.0, // High confidence: LLM model starts with master model means it's the same base model
          method: 'starts_with' 
        };
      }
    }

    // Priority 3: Contains match (LLM model contains master model)
    let bestContainsMatch = '';
    let bestContainsLength = 0;
    
    for (const model of uniqueModels) {
      const normalizedModel = this.normalizeModelForComparison(model);
      if (normalizedInputModel.includes(normalizedModel) && normalizedModel.length > bestContainsLength) {
        bestContainsMatch = model;
        bestContainsLength = normalizedModel.length;
      }
    }
    
    if (bestContainsMatch) {
      return { 
        original: inputModel, 
        matched: bestContainsMatch, 
        confidence: 0.8, 
        method: 'contains' 
      };
    }

    // Priority 4: Consecutive character matching (fallback)
    let bestMatch = '';
    let maxConsecutiveMatches = 0;
    let bestConfidence = 0;

    for (const model of uniqueModels) {
      const consecutiveMatches = this.getConsecutiveMatchLength(inputModel, model);
      const confidence = consecutiveMatches / Math.max(normalizedInputModel.length, this.normalizeModelForComparison(model).length);
      
      if (consecutiveMatches > maxConsecutiveMatches) {
        maxConsecutiveMatches = consecutiveMatches;
        bestMatch = model;
        bestConfidence = confidence;
      }
    }

    if (bestMatch && maxConsecutiveMatches > 0) {
      return { 
        original: inputModel, 
        matched: bestMatch, 
        confidence: bestConfidence, 
        method: 'consecutive_match' 
      };
    }

    return { 
      original: inputModel, 
      matched: inputModel, 
      confidence: 0, 
      method: 'no_match' 
    };
  }

  // Normalize model names for comparison (remove spaces, special chars, lowercase)
  private normalizeModelForComparison(model: string): string {
    return model
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '') // Remove spaces, special characters
      .trim();
  }

  // Calculate consecutive character match length from start
  private getConsecutiveMatchLength(str1: string, str2: string): number {
    const clean1 = this.normalizeModelForComparison(str1);
    const clean2 = this.normalizeModelForComparison(str2);
    
    let consecutiveMatches = 0;
    const minLength = Math.min(clean1.length, clean2.length);
    
    for (let i = 0; i < minLength; i++) {
      if (clean1[i] === clean2[i]) {
        consecutiveMatches++;
      } else {
        break; // Stop at first non-matching character
      }
    }
    
    return consecutiveMatches;
  }

  // Calculate total character match score (counts all matching characters)
  private getCharacterMatchLength(str1: string, str2: string): number {
    // Remove spaces and special characters for comparison
    const clean1 = str1.replace(/[^a-z0-9]/g, '').toLowerCase();
    const clean2 = str2.replace(/[^a-z0-9]/g, '').toLowerCase();
    
    let totalMatches = 0;
    
    // Count all matching characters (not just consecutive)
    for (let i = 0; i < clean1.length; i++) {
      if (clean2.includes(clean1[i])) {
        totalMatches++;
      }
    }
    
    // Also count consecutive matches for better accuracy
    let consecutiveMatches = 0;
    const minLength = Math.min(clean1.length, clean2.length);
    
    for (let i = 0; i < minLength; i++) {
      if (clean1[i] === clean2[i]) {
        consecutiveMatches++;
      } else {
        break;
      }
    }
    
    // Weight consecutive matches higher (they indicate better similarity)
    return totalMatches + (consecutiveMatches * 0.5);
  }

  // Find closest model match (legacy method for backward compatibility)
  public findClosestModel(inputModel: string, make: string): FuzzyMatchResult {
    if (!inputModel || inputModel.trim() === '') {
      return { original: inputModel, matched: '', confidence: 0, method: 'empty' };
    }

    const normalizedInput = inputModel.trim();
    const models = this.makeIndex.get(make) || [];
    
    if (models.length === 0) {
      return { 
        original: inputModel, 
        matched: inputModel, 
        confidence: 0, 
        method: 'no_make_models' 
      };
    }

    // Exact match first
    const exactMatch = models.find(model => 
      model.toLowerCase() === normalizedInput.toLowerCase()
    );
    if (exactMatch) {
      return { 
        original: inputModel, 
        matched: exactMatch, 
        confidence: 1.0, 
        method: 'exact' 
      };
    }

    // Partial match (contains)
    const partialMatch = models.find(model => 
      model.toLowerCase().includes(normalizedInput.toLowerCase()) ||
      normalizedInput.toLowerCase().includes(model.toLowerCase())
    );
    if (partialMatch) {
      return { 
        original: inputModel, 
        matched: partialMatch, 
        confidence: 0.8, 
        method: 'partial' 
      };
    }

    // Fuzzy match
    let bestMatch = '';
    let bestConfidence = 0;
    
    models.forEach(model => {
      const similarity = this.calculateSimilarity(normalizedInput.toLowerCase(), model.toLowerCase());
      if (similarity > bestConfidence && similarity > 0.6) {
        bestConfidence = similarity;
        bestMatch = model;
      }
    });

    if (bestMatch) {
      return { 
        original: inputModel, 
        matched: bestMatch, 
        confidence: bestConfidence, 
        method: 'fuzzy' 
      };
    }

    return { 
      original: inputModel, 
      matched: inputModel, 
      confidence: 0, 
      method: 'no_match' 
    };
  }

  // Normalize a row using master data
  public async normalizeRow(row: any): Promise<any> {
    await this.ensureLoaded();
    return this.normalizeRowSync(row);
  }

  // Find Make from Model when Make is missing
  private findMakeFromModelSync(model: string): string | null {
    if (!model || model.trim() === '') {
      return null;
    }
    
    const normalizedModel = this.normalizeModelForComparison(model);
    
    // Search master data for this model and get the most common make
    const makeCounts = new Map<string, number>();
    
    for (const item of this.masterData) {
      const normalizedMasterModel = this.normalizeModelForComparison(item.model);
      
      // Check if model matches (exact, starts with, or contains)
      if (normalizedMasterModel === normalizedModel ||
          normalizedModel.startsWith(normalizedMasterModel) ||
          normalizedMasterModel.startsWith(normalizedModel)) {
        const count = makeCounts.get(item.make) || 0;
        makeCounts.set(item.make, count + 1);
      }
    }
    
    // Return the make with highest count (most common)
    if (makeCounts.size > 0) {
      let bestMake = '';
      let maxCount = 0;
      for (const [make, count] of makeCounts.entries()) {
        if (count > maxCount) {
          maxCount = count;
          bestMake = make;
        }
      }
      return bestMake;
    }
    
    return null;
  }

  private normalizeRowSync(row: any): any {
    const result = { ...row };
    
    // Normalize Make
    const makeField = row['Make*'] || row['Make'];
    if (makeField) {
      const makeMatch = this.findClosestMakeSync(makeField);
      if (makeMatch.confidence > 0.6) {
        if (row['Make*']) result['Make*'] = makeMatch.matched;
        if (row['Make']) result['Make'] = makeMatch.matched;
        if (!result['Make']) result['Make'] = makeMatch.matched;
        
        result._reasons = result._reasons || [];
        result._reasons.push(`MASTER_DATA_MAKE_${makeMatch.method.toUpperCase()}`);
        
        console.log(`✅ Make normalized: "${makeField}" → "${makeMatch.matched}" (${makeMatch.method}, ${makeMatch.confidence.toFixed(2)})`);
      }
    } else {
      // If Make is missing, try to find it from Model
      const modelField = row['Model*'] || row['Model'];
      if (modelField) {
        const foundMake = this.findMakeFromModelSync(modelField);
        if (foundMake) {
          result['Make*'] = foundMake;
          result['Make'] = foundMake;
          result._reasons = result._reasons || [];
          result._reasons.push('MASTER_DATA_MAKE_FROM_MODEL');
          console.log(`✅ Make found from Model: "${modelField}" → Make="${foundMake}"`);
        }
      }
    }

    // Normalize Model (use the normalized make)
    const normalizedMake = result['Make*'] || result['Make'];
    const modelField = row['Model*'] || row['Model'];
    if (modelField && normalizedMake) {
      // Use character-by-character matching for best model match
      const modelMatch = this.findBestModelMatchSync(modelField, normalizedMake);
      
      // ALWAYS replace with best match (even if confidence is low)
      if (modelMatch.matched) {
        if (row['Model*']) result['Model*'] = modelMatch.matched;
        if (row['Model']) result['Model'] = modelMatch.matched;
        if (!result['Model']) result['Model'] = modelMatch.matched;
        
        result._reasons = result._reasons || [];
        result._reasons.push(`MASTER_DATA_MODEL_${modelMatch.method.toUpperCase()}`);
        
        if (modelMatch.matched !== modelField) {
          console.log(`✅ Model character-matched: "${modelField}" → "${modelMatch.matched}" (${modelMatch.method}, ${modelMatch.confidence.toFixed(2)})`);
        } else {
          console.log(`ℹ️ Model unchanged: "${modelField}" (exact match)`);
        }
      } else {
        // Fallback: if no match found, try to find any model for this make
        const models = this.makeIndex.get(normalizedMake) || [];
        if (models.length > 0) {
          // Use the first available model as fallback
          const fallbackModel = models[0];
          if (row['Model*']) result['Model*'] = fallbackModel;
          if (row['Model']) result['Model'] = fallbackModel;
          if (!result['Model']) result['Model'] = fallbackModel;
          
          result._reasons = result._reasons || [];
          result._reasons.push('MASTER_DATA_MODEL_FALLBACK');
          
          console.log(`⚠️ Model fallback: "${modelField}" → "${fallbackModel}" (no match found)`);
        } else {
          console.log(`❌ No models available for make: "${normalizedMake}"`);
        }
      }
    }

    return result;
  }

  // Separate model from variant using regex patterns
  private separateModelVariant(modelString: string): { baseModel: string; variant: string } {
    const model = modelString.trim();
    
    // Common separation patterns
    const patterns = [
      // Numbers at the end (most common)
      { regex: /^(.+?)\s+(\d+(?:\.\d+)?)$/, type: 'numeric' },
      // Single letters at the end
      { regex: /^(.+?)\s+([A-Z])$/, type: 'letter' },
      // Common trim levels
      { regex: /^(.+?)\s+(Sharp|Premium|Base|Standard|Deluxe|Luxury|Sport|Comfort|Executive|Dynamic|Ambition|Style|Trend|Highline|Comfortline|Trendline|Elegance|GT|Turbo|Crysta|VX|ZX|SX|LX|EX|DX|CX|BX|AX|RS|AMG|M|S|SE|LE|XL|XXL)$/i, type: 'trim' },
      // Engine variants
      { regex: /^(.+?)\s+(xDrive|TDI|TSI|CRDi|mHawk|Revotorq|K15B|D13A|D16A|IVT|CVT|AMT|DCT|DSG|Hybrid|Electric|Petrol|Diesel|CNG)$/i, type: 'engine' },
      // Body types
      { regex: /^(.+?)\s+(Plus|Pro|Max|Mini|Coupe|Sedan|Hatchback|SUV|MUV|LUV|Convertible|Wagon|Truck|Van|Pickup)$/i, type: 'body' },
      // Generic word separation
      { regex: /^(.+?)\s+([A-Za-z]+)$/, type: 'generic' }
    ];

    for (const pattern of patterns) {
      const match = model.match(pattern.regex);
      if (match && match[1] && match[2]) {
        const baseModel = match[1].trim();
        const variant = match[2].trim();
        
        if (baseModel.length >= 2 && baseModel !== variant && variant.length > 0) {
          console.log(`🔍 Separated "${model}" → base: "${baseModel}", variant: "${variant}" (${pattern.type})`);
          return { baseModel, variant };
        }
      }
    }

    return { baseModel: model, variant: '' };
  }

  // Get all available makes
  public getAllMakes(): string[] {
    return Array.from(this.makeIndex.keys());
  }

  // Get all models for a make
  public getModelsForMake(make: string): string[] {
    return this.makeIndex.get(make) || [];
  }
}

// Singleton instance
export const vehicleMasterProcessor = new VehicleMasterDataProcessor();
