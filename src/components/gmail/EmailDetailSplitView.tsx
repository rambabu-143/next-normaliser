'use client'

import React, { useState, useEffect } from 'react';
import { Email, Lead, Attachment } from '@/types/gmail';
import { normalizeAttachmentData, NormalizedAttachmentResult } from '@/services/gmail/attachmentParser';
import { MasterDataComparisonResult } from '@/types';
import { PaperclipIcon, DownloadIcon, FileCsvIcon, FileTextIcon, XIcon } from '@/components/gmail/Icons';
import Modal from '@/components/gmail/shared/Modal';
import * as XLSX from 'xlsx';

interface EmailDetailSplitViewProps {
  email: Email;
  lead: Lead | null;
  onClose: () => void;
  onUpdateLead: (updatedLead: Lead) => void;
}

const EmailDetailSplitView: React.FC<EmailDetailSplitViewProps> = ({ email, lead, onClose, onUpdateLead }) => {
  const [normalizedData, setNormalizedData] = useState<MasterDataComparisonResult | null>(null);
  const [individualFilesData, setIndividualFilesData] = useState<Map<string, MasterDataComparisonResult>>(new Map());
  const [isNormalizing, setIsNormalizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedView, setSelectedView] = useState<string>('all'); // 'all' or attachment name
  const [previewAttachment, setPreviewAttachment] = useState<Attachment | null>(null);

  // Get valid attachments (Excel/CSV)
  const validAttachments = email.attachments?.filter(
    att => att.content && (
      att.name.endsWith('.xlsx') || 
      att.name.endsWith('.xls') || 
      att.name.endsWith('.csv') ||
      att.type.includes('spreadsheet') ||
      att.type.includes('csv')
    )
  ) || [];

  useEffect(() => {
    // Auto-normalize when email is selected
    if (validAttachments.length > 0) {
      handleNormalizeAll();
    }
  }, [email.id]);

  const handleNormalizeAll = async () => {
    if (validAttachments.length === 0) return;

    setIsNormalizing(true);
    setError(null);

    try {
      // Process ALL valid attachments
      const allResults: NormalizedAttachmentResult[] = [];
      const allNormalizedData: any[] = [];
      const individualDataMap = new Map<string, MasterDataComparisonResult>();
      let totalRows = 0;
      let totalMakeMatches = 0;
      let totalModelMatches = 0;
      let totalConfidence = 0;
      let processedCount = 0;

      for (const attachment of validAttachments) {
        try {
          console.log(`📎 Processing attachment: ${attachment.name}`);
          const result = await normalizeAttachmentData(attachment);
          
          if (result.success && result.data) {
            allResults.push(result);
            allNormalizedData.push(...(result.data.normalized_data || []));
            
            // Store individual file data
            individualDataMap.set(attachment.name, result.data);
            
            totalRows += result.data.comparison_stats?.total_rows || 0;
            totalMakeMatches += result.data.comparison_stats?.make_matches || 0;
            totalModelMatches += result.data.comparison_stats?.model_matches || 0;
            totalConfidence += result.data.comparison_stats?.average_confidence || 0;
            processedCount++;
            console.log(`✅ Processed ${attachment.name}: ${result.data.normalized_data?.length || 0} rows`);
          } else {
            console.warn(`⚠️ Failed to normalize ${attachment.name}: ${result.error}`);
          }
        } catch (error) {
          console.error(`❌ Error processing attachment ${attachment.name}:`, error);
        }
      }

      if (processedCount === 0) {
        throw new Error('No attachments could be normalized');
      }

      // Create combined result
      const combinedResult: MasterDataComparisonResult = {
        original_data: [],
        normalized_data: allNormalizedData,
        comparison_stats: {
          total_rows: totalRows,
          make_matches: totalMakeMatches,
          model_matches: totalModelMatches,
          no_matches: 0,
          average_confidence: processedCount > 0 ? totalConfidence / processedCount : 0,
        },
        detailed_results: [],
        individual_files: allResults.map((r, idx) => ({
          filename: validAttachments[idx].name,
          data: r.data!,
        })),
      };

      setNormalizedData(combinedResult);
      setIndividualFilesData(individualDataMap);
      console.log('✅ Normalization completed for all attachments:', combinedResult.comparison_stats);
    } catch (err) {
      console.error('Error normalizing attachments:', err);
      setError(err instanceof Error ? err.message : 'Unknown error occurred');
    } finally {
      setIsNormalizing(false);
    }
  };

  const handleDownloadAttachment = async (attachment: Attachment) => {
    if (!attachment.content) {
      console.error('No content available for download');
      return;
    }

    try {
      // Robust base64 decoding (same as preview and normalization)
      let base64Content = attachment.content.trim();
      
      // Remove data URI prefix if present
      if (base64Content.includes(',')) {
        base64Content = base64Content.split(',')[1];
      }
      
      // Remove ALL whitespace (including newlines, tabs, etc.)
      base64Content = base64Content.replace(/\s+/g, '');
      
      // Handle URL-safe base64 (replace - with + and _ with /)
      base64Content = base64Content.replace(/-/g, '+').replace(/_/g, '/');
      
      // Pad base64 string if needed (must be multiple of 4)
      while (base64Content.length % 4 !== 0) {
        base64Content += '=';
      }
      
      // Validate base64 characters
      if (!/^[A-Za-z0-9+/=]+$/.test(base64Content)) {
        throw new Error('Invalid base64 characters detected');
      }

      // Decode base64
      const binaryString = atob(base64Content);
      
      // Create blob based on file type
      let blob: Blob;
      const fileName = attachment.name.toLowerCase();
      const fileType = attachment.type.toLowerCase();
      
      if (fileName.endsWith('.csv') || fileType.includes('csv') || fileType.includes('text')) {
        // CSV files - create as text
        blob = new Blob([binaryString], { type: 'text/csv' });
      } else if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || fileType.includes('spreadsheet')) {
        // Excel files - create as binary
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        blob = new Blob([bytes], { 
          type: fileName.endsWith('.xlsx') 
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'application/vnd.ms-excel'
        });
      } else if (fileType.includes('image')) {
        // Image files - create as image
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: attachment.type || 'image/png' });
      } else {
        // Other files - create as binary
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: attachment.type || 'application/octet-stream' });
      }

      // Trigger download
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      
      console.log(`✅ Downloaded attachment: ${attachment.name}`);
    } catch (error) {
      console.error('Error downloading attachment:', error);
      alert(`Failed to download ${attachment.name}. Please try again or contact support.`);
    }
  };

  const handlePreviewAttachment = (attachment: Attachment) => {
    setPreviewAttachment(attachment);
  };

  const handleExportJSON = () => {
    const dataToExport = selectedView === 'all' 
      ? normalizedData?.normalized_data || []
      : individualFilesData.get(selectedView)?.normalized_data || [];
    
    if (dataToExport.length === 0) return;
    
    const jsonStr = JSON.stringify(dataToExport, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = selectedView === 'all' 
      ? `normalized_data_all_${email.id}.json`
      : `normalized_data_${selectedView.replace(/[^a-zA-Z0-9]/g, '_')}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Get current display data based on selection
  const getCurrentDisplayData = (): MasterDataComparisonResult | null => {
    if (selectedView === 'all') {
      return normalizedData;
    } else {
      return individualFilesData.get(selectedView) || null;
    }
  };

  const currentData = getCurrentDisplayData();

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-2xl w-full max-w-7xl h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Email Details</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <XIcon className="w-6 h-6" />
          </button>
        </div>

        {/* Split View */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Side - Email View */}
          <div className="w-1/2 border-r border-gray-200 dark:border-gray-700 overflow-y-auto p-6">
            <div className="space-y-4">
              {/* From */}
              <div>
                <label className="text-sm font-medium text-gray-500 dark:text-gray-400">From</label>
                <p className="text-base text-gray-900 dark:text-white">{email.from}</p>
              </div>

              {/* Subject */}
              <div>
                <label className="text-sm font-medium text-gray-500 dark:text-gray-400">Subject</label>
                <p className="text-base text-gray-900 dark:text-white">{email.subject}</p>
              </div>

              {/* Date */}
              <div>
                <label className="text-sm font-medium text-gray-500 dark:text-gray-400">Received At</label>
                <p className="text-base text-gray-900 dark:text-white">
                  {new Date(email.receivedAt).toLocaleString()}
                </p>
              </div>

              {/* Body */}
              <div>
                <label className="text-sm font-medium text-gray-500 dark:text-gray-400">Body</label>
                <div 
                  className="text-base text-gray-900 dark:text-white mt-2 p-4 bg-gray-50 dark:bg-gray-900 rounded-lg max-h-64 overflow-y-auto"
                  dangerouslySetInnerHTML={{ __html: email.body }}
                />
              </div>

              {/* Attachments */}
              {email.attachments && email.attachments.length > 0 && (
                <div>
                  <label className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-2 block">
                    Attachments ({email.attachments.length})
                  </label>
                  <div className="space-y-2">
                    {email.attachments.map((attachment, index) => {
                      const isValid = validAttachments.some(a => a.name === attachment.name);
                      return (
                        <div
                          key={index}
                          className={`flex items-center justify-between p-3 rounded-lg ${
                            isValid 
                              ? 'bg-gray-50 dark:bg-gray-900 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer' 
                              : 'bg-gray-100 dark:bg-gray-800 opacity-60'
                          } ${
                            selectedView === attachment.name 
                              ? 'ring-2 ring-primary border-primary' 
                              : ''
                          }`}
                          onClick={() => isValid && setSelectedView(attachment.name)}
                        >
                          <div className="flex items-center space-x-3">
                            {attachment.type.includes('csv') ? (
                              <FileCsvIcon className="w-5 h-5 text-green-500" />
                            ) : attachment.type.includes('spreadsheet') ? (
                              <FileCsvIcon className="w-5 h-5 text-green-500" />
                            ) : (
                              <FileTextIcon className="w-5 h-5 text-blue-500" />
                            )}
                            <div>
                              <p className={`text-sm font-medium ${isValid ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'}`}>
                                {attachment.name}
                                {!isValid && <span className="ml-2 text-xs">(Not processed)</span>}
                              </p>
                              {attachment.size && (
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                  {(attachment.size / 1024).toFixed(2)} KB
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center space-x-2">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePreviewAttachment(attachment);
                              }}
                              className="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 text-sm"
                            >
                              Preview
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDownloadAttachment(attachment);
                              }}
                              className="text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-300"
                            >
                              <DownloadIcon className="w-5 h-5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Side - Normalized JSON */}
          <div className="w-1/2 overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                Normalized Data
                {currentData && (
                  <span className="ml-2 text-sm font-normal text-gray-500 dark:text-gray-400">
                    ({currentData.normalized_data?.length || 0} rows)
                  </span>
                )}
              </h3>
              <div className="flex space-x-2">
                {currentData && (
                  <button
                    onClick={handleExportJSON}
                    className="px-3 py-1 bg-blue-600 text-white rounded-md hover:bg-blue-700 text-sm"
                  >
                    Export JSON
                  </button>
                )}
                {validAttachments.length > 0 && (
                  <button
                    onClick={handleNormalizeAll}
                    disabled={isNormalizing}
                    className="px-3 py-1 bg-primary text-white rounded-md hover:bg-primary/90 text-sm disabled:opacity-50"
                  >
                    {isNormalizing ? 'Normalizing...' : 'Re-normalize'}
                  </button>
                )}
              </div>
            </div>

            {/* File Selection Tabs */}
            {normalizedData && validAttachments.length > 1 && (
              <div className="mb-4 flex flex-wrap gap-2 border-b border-gray-200 dark:border-gray-700 pb-2">
                <button
                  onClick={() => setSelectedView('all')}
                  className={`px-3 py-1 text-sm rounded-md transition-colors ${
                    selectedView === 'all'
                      ? 'bg-primary text-white'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                  }`}
                >
                  All Files ({normalizedData.normalized_data?.length || 0} rows)
                </button>
                {validAttachments.map((attachment) => {
                  const fileData = individualFilesData.get(attachment.name);
                  return (
                    <button
                      key={attachment.name}
                      onClick={() => setSelectedView(attachment.name)}
                      className={`px-3 py-1 text-sm rounded-md transition-colors truncate max-w-[200px] ${
                        selectedView === attachment.name
                          ? 'bg-primary text-white'
                          : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                      }`}
                      title={attachment.name}
                    >
                      {attachment.name} ({fileData?.normalized_data?.length || 0} rows)
                    </button>
                  );
                })}
              </div>
            )}

            {error && (
              <div className="mb-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
                <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
              </div>
            )}

            {isNormalizing ? (
              <div className="flex flex-col items-center justify-center py-12">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mb-4"></div>
                <p className="text-gray-500 dark:text-gray-400">Normalizing attachment data...</p>
                <p className="text-sm text-gray-400 dark:text-gray-500 mt-2">
                  Processing {validAttachments.length} file(s)...
                </p>
              </div>
            ) : currentData ? (
              <div className="space-y-4">
                {/* Comparison Stats */}
                {currentData.comparison_stats && (
                  <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                    <h4 className="text-sm font-semibold text-blue-900 dark:text-blue-200 mb-2">
                      {selectedView === 'all' ? 'Combined Stats' : `Stats for ${selectedView}`}
                    </h4>
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <span className="text-blue-700 dark:text-blue-300">Total Rows:</span>
                        <span className="ml-2 text-blue-900 dark:text-blue-100 font-medium">
                          {currentData.comparison_stats.total_rows}
                        </span>
                      </div>
                      <div>
                        <span className="text-blue-700 dark:text-blue-300">Make Matches:</span>
                        <span className="ml-2 text-blue-900 dark:text-blue-100 font-medium">
                          {currentData.comparison_stats.make_matches}
                        </span>
                      </div>
                      <div>
                        <span className="text-blue-700 dark:text-blue-300">Model Matches:</span>
                        <span className="ml-2 text-blue-900 dark:text-blue-100 font-medium">
                          {currentData.comparison_stats.model_matches}
                        </span>
                      </div>
                      <div>
                        <span className="text-blue-700 dark:text-blue-300">Avg Confidence:</span>
                        <span className="ml-2 text-blue-900 dark:text-blue-100 font-medium">
                          {(currentData.comparison_stats.average_confidence * 100).toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* JSON View */}
                <div className="bg-gray-900 rounded-lg p-4 overflow-x-auto">
                  <pre className="text-green-400 text-xs">
                    {JSON.stringify(currentData.normalized_data || [], null, 2)}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="text-center py-12">
                <PaperclipIcon className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <p className="text-gray-500 dark:text-gray-400">
                  {validAttachments.length > 0
                    ? 'Click "Re-normalize" to normalize attachment data'
                    : 'No valid attachments found in this email'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Attachment Preview Modal */}
      {previewAttachment && (
        <Modal
          isOpen={!!previewAttachment}
          onClose={() => setPreviewAttachment(null)}
          title={previewAttachment.name}
        >
          <AttachmentPreview attachment={previewAttachment} />
        </Modal>
      )}
    </div>
  );
};

// Attachment Preview Component
const AttachmentPreview: React.FC<{ attachment: Attachment }> = ({ attachment }) => {
  const [previewContent, setPreviewContent] = useState<React.ReactNode>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewType, setPreviewType] = useState<'text' | 'table' | 'image'>('text');

  useEffect(() => {
    if (!attachment.content) {
      setError('No content available');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    setPreviewContent(null);

    const loadPreview = async () => {
      try {
        const fileName = attachment.name.toLowerCase();
        const fileType = attachment.type.toLowerCase();

        // Robust base64 decoding (same as attachmentParser)
        let base64Content = attachment.content!.trim();
        
        // Remove data URI prefix if present
        if (base64Content.includes(',')) {
          base64Content = base64Content.split(',')[1];
        }
        
        // Remove ALL whitespace (including newlines, tabs, etc.)
        base64Content = base64Content.replace(/\s+/g, '');
        
        // Handle URL-safe base64 (replace - with + and _ with /)
        base64Content = base64Content.replace(/-/g, '+').replace(/_/g, '/');
        
        // Pad base64 string if needed (must be multiple of 4)
        while (base64Content.length % 4 !== 0) {
          base64Content += '=';
        }
        
        // Validate base64 characters
        if (!/^[A-Za-z0-9+/=]+$/.test(base64Content)) {
          throw new Error('Invalid base64 characters detected');
        }

        // Handle Excel files
        if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || fileType.includes('spreadsheet')) {
          try {
            // Decode base64 to binary
            const binaryString = atob(base64Content);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }

            // Parse Excel file
            const workbook = XLSX.read(bytes, { 
              type: 'array',
              cellDates: true,
              cellNF: false,
              cellStyles: false,
              dense: false,
            });

            if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
              setError('Excel file has no sheets');
              return;
            }

            // Get first sheet
            const firstSheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[firstSheetName];

            if (!worksheet) {
              setError('Excel file has no data');
              return;
            }

            // Convert to JSON array (2D array)
            const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' }) as any[][];

            if (jsonData.length === 0) {
              setError('Excel file is empty');
              return;
            }

            // Limit rows for preview (first 100 rows)
            const previewRows = jsonData.slice(0, 100);
            const hasMoreRows = jsonData.length > 100;

            // Render as table
            setPreviewType('table');
            setPreviewContent(
              <div className="overflow-auto max-h-96">
                {workbook.SheetNames.length > 1 && (
                  <div className="mb-2 text-sm text-gray-600 dark:text-gray-400">
                    Sheet: {firstSheetName} ({workbook.SheetNames.length} total)
                  </div>
                )}
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700 border border-gray-300 dark:border-gray-600">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    {previewRows[0] && (
                      <tr>
                        {previewRows[0].map((cell: any, colIndex: number) => (
                          <th
                            key={colIndex}
                            className="px-4 py-2 text-left text-xs font-medium text-gray-700 dark:text-gray-300 uppercase border-r border-gray-300 dark:border-gray-600"
                          >
                            {String(cell || `Column ${colIndex + 1}`)}
                          </th>
                        ))}
                      </tr>
                    )}
                  </thead>
                  <tbody className="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
                    {previewRows.slice(1).map((row: any[], rowIndex: number) => (
                      <tr key={rowIndex} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                        {row.map((cell: any, colIndex: number) => (
                          <td
                            key={colIndex}
                            className="px-4 py-2 text-sm text-gray-900 dark:text-white border-r border-gray-200 dark:border-gray-700 whitespace-nowrap"
                          >
                            {String(cell || '')}
                          </td>
                        ))}
                        {/* Fill empty cells if row is shorter than header */}
                        {previewRows[0] && row.length < previewRows[0].length && 
                          Array.from({ length: previewRows[0].length - row.length }).map((_, colIndex) => (
                            <td
                              key={`empty-${colIndex}`}
                              className="px-4 py-2 text-sm text-gray-400 dark:text-gray-500 border-r border-gray-200 dark:border-gray-700"
                            >
                              {' '}
                            </td>
                          ))
                        }
                      </tr>
                    ))}
                  </tbody>
                </table>
                {hasMoreRows && (
                  <div className="mt-2 text-sm text-gray-500 dark:text-gray-400 text-center">
                    Showing first 100 rows of {jsonData.length} total rows
                  </div>
                )}
              </div>
            );
          } catch (excelError) {
            console.error('Error parsing Excel file:', excelError);
            throw new Error(`Failed to parse Excel file: ${excelError instanceof Error ? excelError.message : 'Unknown error'}`);
          }
        }
        // Handle CSV files
        else if (fileName.endsWith('.csv') || fileType.includes('csv') || fileType.includes('text')) {
          try {
            const decodedContent = atob(base64Content);
            
            // Parse CSV using PapaParse-like logic (simple parsing)
            const lines = decodedContent.split('\n').filter(line => line.trim());
            const rows = lines.map(line => {
              const result: string[] = [];
              let current = '';
              let inQuotes = false;
              
              for (let i = 0; i < line.length; i++) {
                const char = line[i];
                if (char === '"') {
                  inQuotes = !inQuotes;
                } else if (char === ',' && !inQuotes) {
                  result.push(current.trim());
                  current = '';
                } else {
                  current += char;
                }
              }
              result.push(current.trim());
              return result;
            });

            if (rows.length === 0) {
              setError('CSV file is empty');
              return;
            }

            // Limit rows for preview (first 100 rows)
            const previewRows = rows.slice(0, 100);
            const hasMoreRows = rows.length > 100;

            // Render as table
            setPreviewType('table');
            setPreviewContent(
              <div className="overflow-auto max-h-96">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700 border border-gray-300 dark:border-gray-600">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    {previewRows[0] && (
                      <tr>
                        {previewRows[0].map((cell: string, colIndex: number) => (
                          <th
                            key={colIndex}
                            className="px-4 py-2 text-left text-xs font-medium text-gray-700 dark:text-gray-300 uppercase border-r border-gray-300 dark:border-gray-600"
                          >
                            {cell || `Column ${colIndex + 1}`}
                          </th>
                        ))}
                      </tr>
                    )}
                  </thead>
                  <tbody className="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
                    {previewRows.slice(1).map((row: string[], rowIndex: number) => (
                      <tr key={rowIndex} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                        {row.map((cell: string, colIndex: number) => (
                          <td
                            key={colIndex}
                            className="px-4 py-2 text-sm text-gray-900 dark:text-white border-r border-gray-200 dark:border-gray-700 whitespace-nowrap"
                          >
                            {cell || ''}
                          </td>
                        ))}
                        {/* Fill empty cells if row is shorter than header */}
                        {previewRows[0] && row.length < previewRows[0].length && 
                          Array.from({ length: previewRows[0].length - row.length }).map((_, colIndex) => (
                            <td
                              key={`empty-${colIndex}`}
                              className="px-4 py-2 text-sm text-gray-400 dark:text-gray-500 border-r border-gray-200 dark:border-gray-700"
                            >
                              {' '}
                            </td>
                          ))
                        }
                      </tr>
                    ))}
                  </tbody>
                </table>
                {hasMoreRows && (
                  <div className="mt-2 text-sm text-gray-500 dark:text-gray-400 text-center">
                    Showing first 100 rows of {rows.length} total rows
                  </div>
                )}
              </div>
            );
          } catch (csvError) {
            console.error('Error parsing CSV file:', csvError);
            // Fallback to text preview
            const decodedContent = atob(base64Content);
            const preview = decodedContent.substring(0, 10000);
            setPreviewType('text');
            setPreviewContent(
              <pre className="text-sm whitespace-pre-wrap font-mono">
                {preview}
                {decodedContent.length > 10000 && '\n\n... (truncated, file is too large for preview)'}
              </pre>
            );
          }
        }
        // Handle image files
        else if (fileType.includes('image') || fileName.match(/\.(jpg|jpeg|png|gif|webp|svg)$/i)) {
          setPreviewType('image');
          setPreviewContent(
            <div className="text-center">
              <img 
                src={`data:${attachment.type};base64,${attachment.content}`}
                alt={attachment.name}
                className="max-w-full h-auto rounded-md shadow-lg mx-auto"
                style={{ maxHeight: '500px' }}
              />
            </div>
          );
        }
        // Default: show as text
        else {
          const decodedContent = atob(base64Content);
          const preview = decodedContent.substring(0, 10000);
          setPreviewType('text');
          setPreviewContent(
            <pre className="text-sm whitespace-pre-wrap font-mono">
              {preview}
              {decodedContent.length > 10000 && '\n\n... (truncated, file is too large for preview)'}
            </pre>
          );
        }
      } catch (error) {
        console.error('Error decoding attachment preview:', error);
        setError(error instanceof Error ? error.message : 'Error loading preview');
        setPreviewContent(null);
      } finally {
        setIsLoading(false);
      }
    };

    loadPreview();
  }, [attachment]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        <span className="ml-3 text-gray-600 dark:text-gray-400">Loading preview...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
        <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
          File: {attachment.name}
        </p>
      </div>
    );
  }

  return (
    <div className="max-h-96 overflow-auto">
      {previewContent}
    </div>
  );
};

export default EmailDetailSplitView;
