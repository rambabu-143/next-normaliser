'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { UploadZone } from './UploadZone';
import * as XLSX from 'xlsx';

interface ExtractedLead {
  Name: string;
  'Mobile Number': string;
}

export function EmailToExcelFlow() {
  const [file, setFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extractedLeads, setExtractedLeads] = useState<ExtractedLead[]>([]);
  const [showSuccess, setShowSuccess] = useState(false);

  async function processFile() {
    if (!file) return;
    
    setIsProcessing(true);
    setError(null);
    setExtractedLeads([]);
    setShowSuccess(false);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/extract-email-data', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || 'Failed to extract data');
      }

      const result = await response.json();
      
      if (!result.success) {
        throw new Error(result.error || 'Extraction failed');
      }

      const leads = result.data.extracted_leads || [];
      setExtractedLeads(leads);
      
      if (leads.length > 0) {
        setShowSuccess(true);
        setTimeout(() => setShowSuccess(false), 5000);
      } else {
        setError('No leads found in the file. Please check the file format.');
      }
    } catch (err: any) {
      console.error('Extraction error:', err);
      setError(err.message || 'Failed to extract leads from file');
    } finally {
      setIsProcessing(false);
    }
  }

  function downloadExcel() {
    if (extractedLeads.length === 0) {
      alert('No data to download');
      return;
    }

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(extractedLeads);
    XLSX.utils.book_append_sheet(wb, ws, 'Extracted Leads');

    const filename = `extracted_leads_${new Date().toISOString().split('T')[0]}.xlsx`;
    XLSX.writeFile(wb, filename);
  }

  return (
    <div className="w-full max-w-4xl mx-auto p-6 space-y-6">
      <div className="text-center space-y-2">
        <h1 className="text-3xl font-bold">Email to Excel Automation</h1>
        <p className="text-neutral-600 dark:text-neutral-400">
          Upload CSV or Excel files to extract Name and Mobile Number using AI
        </p>
      </div>

      <Card className="p-6">
        <div className="space-y-4">
          <UploadZone
            onFileSelect={(selectedFile) => {
              setFile(selectedFile);
              setError(null);
              setExtractedLeads([]);
              setShowSuccess(false);
            }}
          />

          {file && (
            <div className="flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-900 rounded-lg">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">{file.name}</span>
                <span className="text-xs text-neutral-500">
                  ({(file.size / 1024).toFixed(2)} KB)
                </span>
              </div>
              <Button
                onClick={() => {
                  setFile(null);
                  setExtractedLeads([]);
                  setError(null);
                }}
                variant="ghost"
                size="sm"
              >
                Remove
              </Button>
            </div>
          )}

          {error && (
            <div className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
              <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
            </div>
          )}

          {showSuccess && (
            <div className="p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg animate-in fade-in duration-500">
              <p className="text-sm text-green-800 dark:text-green-200">
                ✅ Successfully extracted {extractedLeads.length} lead(s)!
              </p>
            </div>
          )}

          <Button
            onClick={processFile}
            disabled={!file || isProcessing}
            className="w-full"
            size="lg"
          >
            {isProcessing ? (
              <>
                <span className="animate-spin mr-2">⏳</span>
                Processing with AI...
              </>
            ) : (
              <>
                <span className="mr-2">🤖</span>
                Extract Name & Mobile Number
              </>
            )}
          </Button>
        </div>
      </Card>

      {extractedLeads.length > 0 && (
        <Card className="p-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">
                Extracted Leads ({extractedLeads.length})
              </h2>
              <Button onClick={downloadExcel} variant="outline">
                📥 Download Excel
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-700">
                    <th className="text-left p-2 font-medium">Name</th>
                    <th className="text-left p-2 font-medium">Mobile Number</th>
                  </tr>
                </thead>
                <tbody>
                  {extractedLeads.slice(0, 10).map((lead, idx) => (
                    <tr
                      key={idx}
                      className="border-b border-neutral-100 dark:border-neutral-800"
                    >
                      <td className="p-2">{lead.Name || '-'}</td>
                      <td className="p-2">{lead['Mobile Number'] || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {extractedLeads.length > 10 && (
                <p className="text-sm text-neutral-500 mt-2 text-center">
                  Showing first 10 of {extractedLeads.length} leads. Download Excel to see all.
                </p>
              )}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

