'use client';

import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MetricCard } from '@/components/MetricCard';
import { Download, FileSpreadsheet, FileText, CheckCircle, AlertTriangle, RefreshCw, Database, ArrowRight } from 'lucide-react';
import { ProcessingResult, SCHEMA_COLUMNS, CONTACT_BULK_UPLOAD_COLUMNS, MasterDataComparisonResult } from '@/types';
import { downloadFile, normalizeMakeModel } from '@/lib/utils';

declare global {
  interface Window {
    __processingResult?: ProcessingResult;
  }
}

interface ExportPanelProps {
  processingResult?: ProcessingResult;
  onStartOver: () => void;
  onBack: () => void;
}

export function ExportPanel({ processingResult, onStartOver, onBack }: ExportPanelProps) {
  const [isExporting, setIsExporting] = useState(false);
  const [exportedFiles, setExportedFiles] = useState<string[]>([]);
  const [isComparing, setIsComparing] = useState(false);
  const [comparisonResult, setComparisonResult] = useState<MasterDataComparisonResult | null>(null);
  const [showComparisonResults, setShowComparisonResults] = useState(false);

  const toContactBulkRow = (row: any) => {
    const get = (k: string) => (row && row[k] != null ? String(row[k]) : "").trim();
    const clamp = (s: string, n: number) => (s ? s.slice(0, n) : "");
    // Try to infer vendor from analysis metadata if present
    const vendor = (window as any)?.__analysisResult?.vendor_guess || '';
    const subSourceFromVendor = vendor ? String(vendor).trim() : '';
    const out: any = {};
    out["Location*"] = get("Location*");
    out["Branch/Dealer Code*"] = get("Branch/Dealer Code*");
    out["Employee Name*"] = get("Employee Name*");
    out["Contact Date (DD-MM-YYYY)*"] = get("Contact Date (DD-MM-YYYY)*");
    out["First Name* (40 Characters)"] = clamp(get("First Name*"), 40);
    out["Last Name (40 Characters)"] = clamp(get("Last Name"), 40);
    out["Mobile Number* (10 numerical)"] = get("Mobile Number* (10 numerical)");
    out["Alternate Mobile Number (10 numerical)"] = "";
    out["Email ID"] = get("Email ID");
    out["Make*"] = get("Make*");
    out["Model*"] = get("Model");
    out["Source*"] = "Online";
    out["Sub Source*"] = subSourceFromVendor;
    out["Enquiry Segment"] = "";
    out["Customer Type"] = "";
    out["Company Name (50 Characters)"] = clamp(get("Company Name (50 Characters)"), 50);
    out["PIN Code (6 numerical)"] = get("Pincode");
    out["Customer Budget Min"] = "";
    out["Customer Budget Max"] = "";
    out["Retail Fianace Type"] = "";
    out["Expected Plan"] = "";
    return out;
  };

  const result = processingResult || window.__processingResult || {
    total_rows: 0,
    ready_rows: 0,
    review_rows: 0,
    success_rate: 0,
    issues: [],
    normalized_data: [],
    ready_data: [],
    review_data: [],
    dedup_savings: 0,
    used_fallback: false,
  };

  async function resolveCanonicalForRows(rows: any[]): Promise<Record<string, { make_name?: string; model_name?: string }>> {
    if (!rows || rows.length === 0) return {};
    
    // OPTIMIZATION: Use already-computed comparison results if available
    // This prevents duplicate API calls during export
    if (comparisonResult && comparisonResult.normalized_data && comparisonResult.normalized_data.length > 0) {
      console.log('✅ Using cached comparison results (avoiding duplicate API call)');
      
      // Transform cached comparison results to match expected format
      const mapping: Record<string, { make_name?: string; model_name?: string }> = {};
      const normalizedData = comparisonResult.normalized_data as any[];
      
      for (const row of normalizedData) {
        const nm = normalizeMakeModel(row['Make*'] || row['Make'] || '');
        const nmo = normalizeMakeModel(row['Model'] || row['Model*'] || '');
        const key = `${nm}|${nmo}`;
        
        if (key && !mapping[key]) {
          mapping[key] = {
            make_name: row['Make*'] || row['Make'] || undefined,
            model_name: row['Model'] || row['Model*'] || undefined,
          };
        }
      }
      
      return mapping;
    }
    
    // Fallback: Only call API if comparison results not available
    console.warn('⚠️ Comparison results not cached, calling API (this should be rare)');
    try {
      const resp = await fetch('/api/compare-master-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ normalized_data: rows }),
      });
      
      if (!resp.ok) {
        console.warn('Master data comparison failed, using original values');
        return {};
      }
      
      const json = await resp.json();
      if (!json.success || !json.data?.normalized_data) {
        console.warn('Master data comparison returned no data, using original values');
        return {};
      }
      
      // Transform response to match expected format: { "key": { make_name, model_name } }
      const mapping: Record<string, { make_name?: string; model_name?: string }> = {};
      const normalizedData = json.data.normalized_data as any[];
      
      for (const row of normalizedData) {
        const nm = normalizeMakeModel(row['Make*'] || row['Make'] || '');
        const nmo = normalizeMakeModel(row['Model'] || row['Model*'] || '');
        const key = `${nm}|${nmo}`;
        
        if (key && !mapping[key]) {
          mapping[key] = {
            make_name: row['Make*'] || row['Make'] || undefined,
            model_name: row['Model'] || row['Model*'] || undefined,
          };
        }
      }
      
      return mapping;
    } catch (error) {
      console.error('Error in resolveCanonicalForRows:', error);
      return {}; // Return empty map on error - code will use original values
    }
  }

  const handleMasterDataComparison = async () => {
    setIsComparing(true);
    try {
      const response = await fetch('/api/compare-master-data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          normalized_data: result.normalized_data
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to compare with master data');
      }

      const data = await response.json();
      if (data.success) {
        setComparisonResult(data.data);
        setShowComparisonResults(true);
        console.log('Master data comparison completed:', data.data.comparison_stats);
      } else {
        throw new Error(data.error || 'Comparison failed');
      }
    } catch (error) {
      console.error('Master data comparison error:', error);
      alert('Failed to compare with master data: ' + (error as Error).message);
    } finally {
      setIsComparing(false);
    }
  };

  const handleExportXLSX = async (type: 'ready' | 'review' | 'all' | 'comprehensive') => {
    setIsExporting(true);

    try {
      const wb = XLSX.utils.book_new();
      
      // Use comparison result data if available, otherwise use original data
      const sourceData = comparisonResult ? comparisonResult.normalized_data : result.normalized_data;

      if (type === 'comprehensive') {
        // Multi-sheet export with summary and issues
        // Use comparison result data if available (already normalized), otherwise use original data
        const baseData = comparisonResult ? comparisonResult.normalized_data : result.normalized_data;
        const readyData = result.ready_data?.length ? result.ready_data : baseData.filter((_, index) => !result.issues.some((issue) => issue.row_index === index));
        const reviewData = result.review_data?.length ? result.review_data : baseData.filter((_, index) => result.issues.some((issue) => issue.row_index === index));

        // OPTIMIZATION: If using comparison result data, it's already normalized - no need for resolveCanonicalForRows
        // The comparison result already has correct make/model from master data matching
        const readyWithNorm = (readyData as any[]).map((r: any) => {
          // Data from comparison result is already normalized, use it directly
          const out: any = {
            ...r,
            // Make and Model are already correct from comparison result
            'Make*': r['Make*'] || r['Make'] || '',
            'Model': r['Model'] || r['Model*'] || '',
          };
          delete out._confidence_overall;
          delete out._reasons;
          delete out.normalized_make;
          delete out.normalized_model;
          return out;
        });
        const reviewWithNorm = (reviewData as any[]).map((r: any) => {
          // Data from comparison result is already normalized, use it directly
          const out: any = {
            ...r,
            // Make and Model are already correct from comparison result
            'Make*': r['Make*'] || r['Make'] || '',
            'Model': r['Model'] || r['Model*'] || '',
          };
          delete out._confidence_overall;
          delete out._reasons;
          delete out.normalized_make;
          delete out.normalized_model;
          return out;
        });
        
        // Summary sheet
        const summaryData = [
          { Metric: 'Total Rows', Value: result.total_rows },
          { Metric: 'Ready Rows', Value: result.ready_rows },
          { Metric: 'Review Rows', Value: result.review_rows },
          { Metric: 'Success Rate (%)', Value: result.success_rate.toFixed(1) },
          { Metric: 'Dedup Savings', Value: result.dedup_savings },
          { Metric: 'Used Fallback', Value: result.used_fallback ? 'Yes' : 'No' }
        ];
        
        // Issues summary
        const issueSummary = result.issues.reduce((acc, issue) => {
          acc[issue.code] = (acc[issue.code] || 0) + 1;
          return acc;
        }, {} as Record<string, number>);
        
        const issuesData = Object.entries(issueSummary).map(([code, count]) => ({
          Issue_Code: code,
          Count: count,
          Description: getIssueDescription(code)
        }));

        // Create sheets
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryData), 'Summary');
        // Reconstruct rows to include ONLY ContactPlus headers in correct order
        const toContactBulkRow = (row: any) => {
          const get = (k: string) => (row && row[k] != null ? String(row[k]) : "").trim();
          const clamp = (s: string, n: number) => (s ? s.slice(0, n) : "");
          const out: any = {};
          out["Location*"] = get("Location*");
          out["Branch/Dealer Code*"] = get("Branch/Dealer Code*");
          out["Employee Name*"] = get("Employee Name*");
          out["Contact Date (DD-MM-YYYY)*"] = get("Contact Date (DD-MM-YYYY)*");
          out["First Name* (40 Characters)"] = clamp(get("First Name*"), 40);
          out["Last Name (40 Characters)"] = clamp(get("Last Name"), 40);
          out["Mobile Number* (10 numerical)"] = get("Mobile Number* (10 numerical)");
          out["Alternate Mobile Number (10 numerical)"] = "";
          out["Email ID"] = get("Email ID");
          out["Make*"] = get("Make*");
          out["Model*"] = get("Model");
          out["Source*"] = "";
          out["Sub Source*"] = "";
          out["Enquiry Segment*"] = "";
          out["Customer Type*"] = "";
          out["Company Name (50 Characters)"] = clamp(get("Company Name (50 Characters)"), 50);
          out["PIN Code (6 numerical)"] = get("Pincode");
          out["Customer Budget Min"] = "";
          out["Customer Budget Max"] = "";
          out["Retail Fianace Type"] = "";
          out["Expected Plan"] = "";
          return out;
        };
        const readyFiltered = (readyWithNorm as any[]).map(toContactBulkRow);
        const reviewFiltered = (reviewWithNorm as any[]).map(toContactBulkRow);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(readyFiltered, { header: [...CONTACT_BULK_UPLOAD_COLUMNS] as unknown as string[] }), 'Ready_Rows');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(reviewFiltered, { header: [...CONTACT_BULK_UPLOAD_COLUMNS] as unknown as string[] }), 'Review_Rows');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(issuesData), '_Issues');
        
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        downloadFile(blob, 'comprehensive_report.xlsx');
        setExportedFiles((prev) => [...prev, 'comprehensive_report.xlsx']);
      } else {
        // Single sheet export
        let exportData:
          | ProcessingResult['normalized_data']
          | ProcessingResult['ready_data']
          | ProcessingResult['review_data'] = [];
        let filename: string;

        switch (type) {
          case 'ready':
            exportData = result.ready_data?.length ? result.ready_data : result.normalized_data.filter((_, index) => !result.issues.some((issue) => issue.row_index === index));
            filename = 'ready_to_import.xlsx';
            break;
          case 'review':
            exportData = result.review_data?.length ? result.review_data : result.normalized_data.filter((_, index) => result.issues.some((issue) => issue.row_index === index));
            filename = 'needs_review.xlsx';
            break;
          default:
            exportData = result.normalized_data;
            filename = 'all_normalized_data.xlsx';
        }

        if (!exportData || exportData.length === 0) {
          alert('No data available for export');
          setIsExporting(false);
          return;
        }

        // OPTIMIZATION: If using comparison result data, it's already normalized - no need for resolveCanonicalForRows
        // The comparison result already has correct make/model from master data matching
        const exportWithNorm = (exportData as any[]).map((r: any) => {
          // Data from comparison result is already normalized, use it directly
          const out: any = {
            ...r,
            // Make and Model are already correct from comparison result
            'Make*': r['Make*'] || r['Make'] || '',
            'Model': r['Model'] || r['Model*'] || '',
          };
          delete out._confidence_overall;
          delete out._reasons;
          delete out.normalized_make;
          delete out.normalized_model;
          return out;
        });
        // Reconstruct rows to include ONLY ContactPlus headers in correct order
        const exportFiltered = (exportWithNorm as any[]).map(toContactBulkRow);
        const ws = XLSX.utils.json_to_sheet(exportFiltered, { header: [...CONTACT_BULK_UPLOAD_COLUMNS] as unknown as string[] });
        XLSX.utils.book_append_sheet(wb, ws, 'Data');
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

        downloadFile(blob, filename);
        setExportedFiles((prev) => [...prev, filename]);
      }
    } catch (error) {
      console.error('Export error:', error);
      alert('Failed to export file');
    } finally {
      setIsExporting(false);
    }
  };

  const getIssueDescription = (code: string) => {
    const descriptions: Record<string, string> = {
      MISSING_FIRST_NAME: 'Missing customer first name',
      INVALID_PHONE: 'Invalid phone number format',
      MISSING_MAKE: 'Vehicle make not specified',
      INVALID_EMAIL: 'Invalid email format',
      FUEL_NOT_IN_ENUM: 'Fuel type not recognized',
      TRANSMISSION_NOT_IN_ENUM: 'Transmission type not recognized',
      INVALID_PINCODE: 'Invalid pincode format',
      LOW_CONFIDENCE: 'Low AI confidence score',
    };
    return descriptions[code] || code;
  };

  

  return (
    <Card className="border border-neutral-200 bg-white text-neutral-900 shadow-lg transition-colors dark:border-white/10 dark:bg-white/4 dark:text-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-neutral-900 dark:text-white">
          <Download className="h-5 w-5 text-primary" />
          Step 5: Export Results
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <MetricCard title="Ready Records" value={result.ready_rows.toLocaleString()} subtitle="for import" status="success" />
          <MetricCard title="Review Records" value={result.review_rows.toLocaleString()} subtitle="need attention" status="warning" />
          <MetricCard title="Total Records" value={result.total_rows.toLocaleString()} subtitle="processed" status="info" />
          <MetricCard title="Success Rate" value={`${result.success_rate.toFixed(1)}%`} subtitle="quality" status={result.success_rate > 80 ? 'success' : 'warning'} />
        </div>

        {result.dedup_savings && result.dedup_savings > 0 && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
            You saved {result.dedup_savings} duplicate AI calls thanks to deduplication.
          </div>
        )}
        {result.used_fallback && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            Deterministic fallback handled some batches. Review flagged rows carefully before import.
          </div>
        )}

        <div className="space-y-6">
          <h4 className="text-lg font-semibold text-neutral-900 dark:text-white">Download Options</h4>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-500/40 dark:bg-emerald-500/10">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle className="h-5 w-5 text-emerald-600 dark:text-emerald-300" />
                <h5 className="font-semibold text-emerald-900 dark:text-emerald-200">Ready to Import</h5>
                <Badge variant="outline" className="bg-emerald-100 text-emerald-700 dark:bg-transparent dark:text-emerald-200">
                  {result.ready_rows} records
                </Badge>
              </div>
            </div>
            <p className="mb-4 text-sm text-emerald-700 dark:text-emerald-200">
              Clean records that have passed all validation checks and are ready for ContactPlus import.
            </p>
            <Button
              onClick={() => handleExportXLSX('ready')}
              disabled={isExporting || result.ready_rows === 0}
              className="bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400"
            >
              <FileSpreadsheet className="mr-2 h-4 w-4" />
              Download XLSX
            </Button>
          </div>

          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-500/10">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-200" />
                <h5 className="font-semibold text-amber-900 dark:text-amber-100">Needs Review</h5>
                <Badge variant="outline" className="bg-amber-100 text-amber-700 dark:bg-transparent dark:text-amber-200">
                  {result.review_rows} records
                </Badge>
              </div>
            </div>
            <p className="mb-4 text-sm text-amber-700 dark:text-amber-200">
              Records with validation issues that need manual review before import.
            </p>
            <Button
              onClick={() => handleExportXLSX('review')}
              disabled={isExporting || result.review_rows === 0}
              variant="outline"
              className="border-amber-300 text-amber-700 hover:bg-amber-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
            >
              <FileSpreadsheet className="mr-2 h-4 w-4" />
              Download XLSX (with issues)
            </Button>
          </div>

          {/* Master Data Comparison Section */}
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-500/40 dark:bg-blue-500/10">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="h-5 w-5 text-blue-600 dark:text-blue-300" />
                <h5 className="font-semibold text-blue-900 dark:text-blue-200">Master Data Normalization</h5>
                <Badge variant="outline" className="bg-blue-100 text-blue-700 dark:bg-transparent dark:text-blue-200">
                  Optional
                </Badge>
              </div>
            </div>
            <p className="mb-4 text-sm text-blue-700 dark:text-blue-200">
              Compare your data with our vehicle master database to get consistent make/model names and separate variants.
            </p>
            <div className="flex gap-2">
              <Button
                onClick={handleMasterDataComparison}
                disabled={isComparing}
                className="bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                {isComparing ? (
                  <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Database className="mr-2 h-4 w-4" />
                )}
                Compare with Master Data
              </Button>
              {comparisonResult && (
                <Button
                  onClick={() => handleExportXLSX('all')}
                  disabled={isExporting}
                  variant="outline"
                  className="border-blue-300 text-blue-700 hover:bg-blue-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
                >
                  <ArrowRight className="mr-2 h-4 w-4" />
                  Download After Comparison
                </Button>
              )}
            </div>
            
            {comparisonResult && (
              <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 dark:border-green-500/40 dark:bg-green-500/10">
                <div className="flex items-center gap-2 mb-2">
                  <CheckCircle className="h-4 w-4 text-green-600 dark:text-green-300" />
                  <span className="text-sm font-semibold text-green-900 dark:text-green-200">
                    Comparison Complete
                  </span>
                </div>
                <div className="text-xs text-green-700 dark:text-green-200">
                  <p>• {comparisonResult.comparison_stats.make_matches} make names normalized</p>
                  <p>• {comparisonResult.comparison_stats.model_matches} model names normalized</p>
                  <p>• {comparisonResult.comparison_stats.no_matches} records unchanged</p>
                  <p>• Average confidence: {(comparisonResult.comparison_stats.average_confidence * 100).toFixed(1)}%</p>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-white/10 dark:bg-black/20">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-neutral-600 dark:text-neutral-200" />
                <h5 className="font-semibold text-neutral-900 dark:text-white">Additional Exports</h5>
              </div>
            </div>
            <p className="mb-4 text-sm text-neutral-600 dark:text-neutral-300">
              Download comprehensive XLSX reports for audit and analysis.
            </p>
            
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => handleExportXLSX('comprehensive')}
                disabled={isExporting}
                variant="outline"
                className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
              >
                <FileSpreadsheet className="mr-2 h-4 w-4" />
                Comprehensive Report
              </Button>
              
              <Button
                onClick={() => handleExportXLSX('all')}
                disabled={isExporting}
                variant="outline"
                className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
              >
                <FileSpreadsheet className="mr-2 h-4 w-4" />
                All Data (XLSX)
              </Button>
              
              <Button onClick={onStartOver} variant="ghost" className="text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10">
                <RefreshCw className="mr-2 h-4 w-4" />
                Start Over
              </Button>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-600 dark:border-white/10 dark:bg-black/20 dark:text-neutral-300">
          <h4 className="mb-2 text-sm font-semibold text-neutral-900 dark:text-white">Exported Files</h4>
          {exportedFiles.length === 0 ? (
            <p>No files exported yet.</p>
          ) : (
            <ul className="list-disc space-y-1 pl-5">
              {exportedFiles.map((file, index) => (
                <li key={index}>{file}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-between">
          <Button variant="ghost" onClick={onBack} className="text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10">
            ← Back
          </Button>
          <Button onClick={onStartOver} className="bg-primary text-white hover:bg-[#b20710]">
            Start Over →
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
