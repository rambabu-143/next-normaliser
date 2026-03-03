// Core data types for the AI Lead Normalizer

export interface PreflightResult {
  ok: boolean;
  error?: string;
  warnings?: string[];
  ext: string;
}

export interface VendorProfile {
  vendor_guess: string;
  header_row_index: number;
  columns: string[];
  field_map: Record<string, string>;
  explanation?: string;
}

export interface NormalizedRow {
  // First four must be blank in output
  "Location*": string;
  "Branch/Dealer Code*": string;
  "Employee Name*": string;
  "Contact Date (DD-MM-YYYY)*": string;
  
  // Target headers per ContactPlus
  "First Name*": string;
  "Last Name": string;
  "Mobile Number* (10 numerical)": string;
  "Email ID": string;
  "Make*": string;
  "Model": string;
  "Variant": string;
  "Fuel": string;
  "Transmission": string;
  "Color": string;
  "Year": string;
  "City": string;
  "State": string;
  "Pincode": string;
  "Notes": string;
  
  // Meta fields
  "_confidence_overall"?: number;
  "_reasons"?: string[];
}

export interface ValidationIssue {
  row_index: number;
  code: string;
  detail: string;
}

export interface ProcessingResult {
  total_rows: number;
  ready_rows: number;
  review_rows: number;
  success_rate: number;
  issues: ValidationIssue[];
  normalized_data: NormalizedRow[];
  ready_data: NormalizedRow[];
  review_data: NormalizedRow[];
  dedup_savings?: number;
  used_fallback?: boolean;
}

export interface MasterDataComparisonResult {
  original_data: NormalizedRow[];
  normalized_data: NormalizedRow[];
  comparison_stats: {
    total_rows: number;
    make_matches: number;
    model_matches: number;
    no_matches: number;
    average_confidence: number;
  };
  detailed_results: Array<{
    row_index: number;
    original_make: string;
    original_model: string;
    normalized_make: string;
    normalized_model: string;
    make_confidence: number;
    model_confidence: number;
    make_method: string;
    model_method: string;
    changes_made: string[];
    row_color: 'green' | 'yellow' | 'red'; // Color coding for UI
    llm_output_model: string; // Original LLM model for verification
  }>;
  // Optional: For emails with multiple attachments
  individual_files?: Array<{
    filename: string;
    data: MasterDataComparisonResult;
  }>;
}

export interface FileAnalysis {
  filename: string;
  file_type: string;
  row_count: number;
  column_count: number;
  columns?: string[];
  vendor_guess: string;
  header_row_index: number;
  field_map: Record<string, string>;
  preview_data: any[][];
  quality_score: number;
  used_fallback?: boolean;
  analysis_meta?: AnalysisMeta;
}

export interface AnalysisMeta {
  elapsedSeconds?: number;
  aiDurationSeconds?: number;
  usedFallback?: boolean;
  reason?: string;
  error?: string;
  [key: string]: unknown;
}

export interface ProcessingConfig {
  batch_size: number;
  max_workers: number;
  estimated_cost: number;
  estimated_time: number;
}

export interface AppState {
  current_step: number;
  file_uploaded: boolean;
  analysis_complete: boolean;
  processing_complete: boolean;
  uploaded_filename?: string;
  file_analysis?: FileAnalysis;
  processing_result?: ProcessingResult;
  processing_config?: ProcessingConfig;
}

// Schema columns in order
export const SCHEMA_COLUMNS = [
  "Location*", "Branch/Dealer Code*", "Employee Name*", "Contact Date (DD-MM-YYYY)*",
  "First Name*", "Last Name", "Mobile Number* (10 numerical)", "Email ID",
  "Make*", "Model", "Variant", "Fuel", "Transmission", "Color", "Year",
  "City", "State", "Pincode", "Notes"
] as const;

// ContactPlus Bulk Upload export columns (final XLSX format)
export const CONTACT_BULK_UPLOAD_COLUMNS = [
  "Location*",
  "Branch/Dealer Code*",
  "Employee Name*",
  "Contact Date (DD-MM-YYYY)*",
  "First Name* (40 Characters)",
  "Last Name (40 Characters)",
  "Mobile Number* (10 numerical)",
  "Alternate Mobile Number (10 numerical)",
  "Email ID",
  "Make*",
  "Model*",
  "Source*",
  "Sub Source*",
  "Enquiry Segment",
  "Customer Type",
  "Company Name (50 Characters)",
  "PIN Code (6 numerical)",
  "Customer Budget Min",
  "Customer Budget Max",
  "Retail Fianace Type",
  "Expected Plan"
] as const;

// Validation enums
export const FUEL_TYPES = ["Petrol", "Diesel", "CNG", "Electric", "Hybrid"] as const;
export const TRANSMISSION_TYPES = ["MT", "AMT", "AT", "CVT", "DCT", "DSG"] as const;

export type FuelType = typeof FUEL_TYPES[number];
export type TransmissionType = typeof TRANSMISSION_TYPES[number];

// API Response types
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface UploadResponse {
  filename: string;
  file_type: string;
  size: number;
  preview_data: any[][];
}

export interface ProfileResponse {
  vendor_guess: string;
  header_row_index: number;
  columns: string[];
  field_map: Record<string, string>;
  explanation?: string;
}

export type NormalizeResponse = ProcessingResult;
