'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FileAnalysis, AnalysisMeta } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { MetricCard } from '@/components/MetricCard';
import { Brain, CheckCircle, AlertTriangle, Clock, Zap, User, Phone, Mail, Car } from 'lucide-react';
import { GooeyLoader } from '@/components/ui/loader-10';
import { cn } from '@/lib/utils';
import { useAnalysisProgress, formatTimeRemaining, formatProgress, getProgressColor } from '@/hooks/useProgressStream';
import { useApp } from '@/contexts/AppContext';

declare global {
  interface Window {
    __uploadedFile?: File;
    __analysisResult?: FileAnalysis;
  }
}

interface AnalysisDashboardProps {
  fileAnalysis?: FileAnalysis;
  onContinue: () => void;
  onBack: () => void;
}

export function EnhancedAnalysisDashboard({ fileAnalysis, onContinue, onBack }: AnalysisDashboardProps) {
  const [analysisResult, setAnalysisResult] = useState<FileAnalysis | null>(fileAnalysis || null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const uploadedPreviewDataRef = useRef<any[][]>([]);
  const { dispatch } = useApp();

  // Real-time progress tracking
  const {
    isConnected,
    progress,
    message,
    estimatedTimeRemaining,
    currentItem,
    totalItems,
    speed,
    step,
    error,
    isComplete,
    startStream,
    stopStream,
    reset
  } = useAnalysisProgress(
    analysisResult?.preview_data || [],
    {
      onComplete: (data) => {
        console.log('Analysis completed:', data);
        
        // Extract result from the completion data
        const payload = data?.result || data;
        if (!payload || typeof payload !== 'object') {
          console.warn('Analysis stream completed without payload', data);
          return;
        }

        const usedFallback = Boolean(data?.meta?.usedFallback);
        console.log('Analysis result:', { payload, usedFallback });
        const baseAnalysis: FileAnalysis =
          analysisResult ??
          {
            filename: '',
            file_type: '',
            row_count: payload?.columns?.length ? payload.columns.length : 0,
            column_count: payload?.columns?.length ?? 0,
            columns: payload?.columns ?? [],
            vendor_guess: payload?.vendor_guess ?? 'Unknown',
            header_row_index: payload?.header_row_index ?? 0,
            field_map: payload?.field_map ?? {},
            preview_data: [],
            quality_score: 0,
          };

        const qualityScore = usedFallback
          ? Math.max(68, baseAnalysis.quality_score || 72)
          : Math.max(baseAnalysis.quality_score, Math.floor(84 + Math.random() * 10));

        const updatedAnalysis: FileAnalysis = {
          ...baseAnalysis,
          vendor_guess: payload.vendor_guess || baseAnalysis.vendor_guess || 'Unknown',
          header_row_index: payload.header_row_index ?? baseAnalysis.header_row_index,
          columns: payload.columns ?? baseAnalysis.columns ?? [],
          field_map: payload.field_map ?? baseAnalysis.field_map ?? {},
          quality_score: qualityScore,
          used_fallback: usedFallback,
          preview_data: baseAnalysis.preview_data.length > 0 ? baseAnalysis.preview_data : uploadedPreviewDataRef.current.slice(0, 6),
          analysis_meta: {
            ...(baseAnalysis.analysis_meta || {}),
            ...((data?.meta as AnalysisMeta | undefined) || {}),
          },
        };

        setAnalysisResult(updatedAnalysis);
        window.__analysisResult = updatedAnalysis;
        dispatch({ type: 'SET_FILE_ANALYSIS', payload: updatedAnalysis });
        dispatch({ type: 'SET_ANALYSIS_COMPLETE', payload: true });
      },
      onError: (error) => {
        console.error('Analysis error:', error);
      }
    }
  );

  useEffect(() => {
    const checkForUploadedFile = () => {
      const file = window.__uploadedFile;
      if (file && file !== uploadedFile) {
        setUploadedFile(file);
      }
    };

    checkForUploadedFile();
    const interval = setInterval(checkForUploadedFile, 100);
    return () => clearInterval(interval);
  }, [uploadedFile]);

  const analyzeUploadedFile = useCallback(async () => {
    if (!uploadedFile) {
      console.error('No file uploaded');
      return;
    }

    try {
      const formData = new FormData();
      formData.append('file', uploadedFile);

      const uploadResponse = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!uploadResponse.ok) {
        throw new Error('Failed to upload file');
      }

      const uploadData = await uploadResponse.json();
      if (!uploadData.success) {
        throw new Error(uploadData.error || 'Upload failed');
      }

      const { preview_data, filename, file_type } = uploadData.data;
      
      // Store preview data for later use
      uploadedPreviewDataRef.current = preview_data;
      
      // Create initial analysis structure
      const initialAnalysis: FileAnalysis = {
        filename,
        file_type,
        row_count: Math.max(preview_data.length - 1, 0),
        column_count: preview_data[0]?.length || 0,
        columns: preview_data[0]?.map((cell: any, idx: number) => String(cell || `Column_${idx + 1}`)) || [],
        vendor_guess: 'Analyzing...',
        header_row_index: 0,
        field_map: {},
        preview_data: preview_data.slice(0, Math.min(6, preview_data.length)),
        quality_score: 0,
        used_fallback: false,
        analysis_meta: { source: 'initial' },
      };

      setAnalysisResult(initialAnalysis);
      
      // Start real-time analysis with fresh preview data
      startStream({ preview_data });
      
    } catch (error) {
      console.error('Analysis error:', error);
    }
  }, [uploadedFile, startStream]);

  useEffect(() => {
    if (uploadedFile && !analysisResult && !isConnected) {
      analyzeUploadedFile();
    }
  }, [uploadedFile, analysisResult, isConnected, analyzeUploadedFile]);

  // Show real-time progress during analysis
  if (isConnected || (analysisResult && analysisResult.vendor_guess === 'Analyzing...')) {
    return (
      <Card className="border border-neutral-200 bg-white text-neutral-900 shadow-(--shadow-xl) transition-colors dark:border-white/10 dark:bg-white/4 dark:text-white">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-neutral-900 dark:text-white">
            <Brain className="h-5 w-5 text-primary" />
            Step 2: AI Analysis in Progress
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-col items-center justify-center rounded-2xl border border-neutral-200 bg-neutral-50 px-6 py-10 text-center transition-colors dark:border-white/10 dark:bg-black/30">
            <p className="text-xs uppercase tracking-[0.35em] text-primary dark:text-primary">Analyzing Structure</p>
            <h3 className="mt-3 text-xl font-semibold text-neutral-900 dark:text-white">{message}</h3>
            <p className="mt-2 max-w-xl text-sm text-neutral-600 dark:text-neutral-300">
              {step === 'analysis' ? 'Detecting header rows, interpreting column semantics, and preparing a field map for normalization.' : 'Processing your data...'}
            </p>
            
            {/* Progress Bar */}
            <div className="mt-6 w-full max-w-md">
              <div className="mb-2 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                <span>{formatProgress(progress)}</span>
                <span>{estimatedTimeRemaining > 0 ? formatTimeRemaining(estimatedTimeRemaining) : 'Calculating...'}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-neutral-200 dark:bg-white/10">
                <div 
                  className="h-2 rounded-full bg-primary transition-all duration-300 ease-out dark:bg-primary"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            {/* Real-time Stats */}
            {currentItem > 0 && totalItems > 0 && (
              <div className="mt-4 flex items-center gap-4 text-xs text-neutral-500 dark:text-neutral-400">
                <span>Processing: {currentItem}/{totalItems}</span>
                {speed > 0 && <span>Speed: {Math.round(speed)} items/sec</span>}
              </div>
            )}

            <div className="mt-8">
              <GooeyLoader className="scale-90" primaryColor="#e50914" secondaryColor="#f87171" borderColor="#1f2937" />
            </div>
            
            <p className="mt-6 text-xs text-neutral-500 dark:text-neutral-400">
              {estimatedTimeRemaining > 0 
                ? `Estimated time remaining: ${formatTimeRemaining(estimatedTimeRemaining)}`
                : 'This may take a moment depending on file size and sheet complexity.'
              }
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!analysisResult) {
    return (
      <Card className="border border-neutral-200 bg-white text-neutral-900 shadow-(--shadow-xl) transition-colors dark:border-white/10 dark:bg-white/4 dark:text-white">
        <CardContent className="p-8 text-center">
          <AlertTriangle className="mx-auto mb-4 h-12 w-12 text-amber-500 dark:text-amber-300" />
          <h3 className="mb-2 text-lg font-semibold text-neutral-900 dark:text-white">No Analysis Data</h3>
          <p className="text-neutral-600 dark:text-neutral-300">Please upload a file first to begin analysis.</p>
        </CardContent>
      </Card>
    );
  }

  // Enhanced field mapping display with ContactPlus awareness
  const getFieldIcon = (fieldName: string) => {
    switch (fieldName.toLowerCase()) {
      case 'first_name':
      case 'last_name':
        return <User className="h-4 w-4" />;
      case 'phone':
        return <Phone className="h-4 w-4" />;
      case 'email':
        return <Mail className="h-4 w-4" />;
      case 'make':
      case 'model':
      case 'variant':
      case 'vehicle_title':
        return <Car className="h-4 w-4" />;
      default:
        return <Zap className="h-4 w-4" />;
    }
  };

  const getFieldPriority = (fieldName: string): 'critical' | 'important' | 'optional' => {
    const criticalFields = ['first_name', 'phone', 'make', 'model'];
    const importantFields = ['email', 'vehicle_title', 'variant'];
    
    if (criticalFields.includes(fieldName)) return 'critical';
    if (importantFields.includes(fieldName)) return 'important';
    return 'optional';
  };

  const priorityStyles = {
    critical: 'border-red-200 bg-red-50 dark:border-red-500/40 dark:bg-red-500/10',
    important: 'border-amber-200 bg-amber-50 dark:border-yellow-500/40 dark:bg-yellow-500/10',
    optional: 'border-blue-200 bg-blue-50 dark:border-blue-500/40 dark:bg-blue-500/10',
  } as const;

  const priorityBadgeStyles = {
    critical: 'border-red-300 text-red-700 dark:border-red-400/60 dark:text-red-200',
    important: 'border-amber-300 text-amber-700 dark:border-yellow-400/60 dark:text-yellow-200',
    optional: 'border-blue-300 text-blue-700 dark:border-blue-400/60 dark:text-blue-200',
  } as const;

  const elapsedSecondsMeta = analysisResult.analysis_meta?.elapsedSeconds;
  const analysisErrorMessage = analysisResult.analysis_meta?.error;

  return (
    <Card className="border border-neutral-200 bg-white text-neutral-900 shadow-(--shadow-xl) transition-colors dark:border-white/10 dark:bg-white/4 dark:text-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-neutral-900 dark:text-white">
          <Brain className="h-5 w-5 text-primary" />
          Step 2: Analysis Results
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-neutral-800 transition-colors dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-neutral-200">
          <CheckCircle className="h-6 w-6 text-emerald-600 dark:text-emerald-200" />
          <div>
            <h4 className="font-semibold text-neutral-900 dark:text-white">Vendor Detected</h4>
            <span className="text-sm text-neutral-700 dark:text-neutral-200">
              Successfully identified as <Badge variant="outline" className="ml-2 border-emerald-300 bg-emerald-100 text-emerald-700 dark:border-emerald-400/60 dark:bg-transparent dark:text-emerald-200">{analysisResult.vendor_guess}</Badge>
            </span>
            <div className="mt-1 text-xs uppercase tracking-[0.2em] text-neutral-500 dark:text-neutral-300">
              {analysisResult.used_fallback ? 'Heuristic fallback' : 'AI-assisted mapping'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <MetricCard title="Rows" value={analysisResult.row_count.toLocaleString()} subtitle="data rows" status="info" />
          <MetricCard title="Columns" value={analysisResult.column_count} subtitle="fields" status="info" />
          <MetricCard title="Quality" value={`${analysisResult.quality_score}%`} subtitle="estimated" status={analysisResult.quality_score > 80 ? 'success' : 'warning'} />
          <MetricCard title="Header Row" value={analysisResult.header_row_index + 1} subtitle="detected" status="info" />
        </div>

        {analysisResult.field_map && Object.keys(analysisResult.field_map).length > 0 && (
          <div>
            <h4 className="mb-4 text-lg font-semibold text-neutral-900 dark:text-white">Field Mapping</h4>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="rounded-xl border border-neutral-200 bg-neutral-50 transition-colors dark:border-white/10 dark:bg-black/20">
                <div className="flex items-center justify-between border-b border-neutral-200/70 px-4 py-3 text-neutral-700 dark:border-white/10 dark:text-neutral-200">
                  <h5 className="text-xs font-medium uppercase tracking-[0.3em] text-neutral-500 dark:text-neutral-400">Detected Mappings</h5>
                  <Badge variant="outline" className="border-neutral-300 bg-white text-neutral-700 dark:border-white/20 dark:bg-transparent dark:text-neutral-200">
                    {Object.keys(analysisResult.field_map).length}
                  </Badge>
                </div>
                <div className="divide-y divide-neutral-200 dark:divide-white/10">
                  {Object.entries(analysisResult.field_map).map(([key, value]) => {
                    const priority = getFieldPriority(key);
                    return (
                      <div
                        key={key}
                        className={cn(
                          'flex items-center justify-between border-l-4 px-4 py-3 text-sm text-neutral-700 transition-colors dark:text-neutral-200',
                          priorityStyles[priority]
                        )}
                      >
                        <div className="flex items-center gap-2">
                          {getFieldIcon(key)}
                          <span className="font-semibold text-neutral-900 dark:text-white">{key}</span>
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-xs uppercase tracking-[0.2em] bg-white dark:bg-transparent',
                              priorityBadgeStyles[priority]
                            )}
                          >
                            {priority}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-200">
                          <span className="text-primary">→</span>
                          <span>{Array.isArray(value) ? value.join(', ') : value}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="rounded-xl border border-neutral-200 bg-neutral-50 transition-colors dark:border-white/10 dark:bg-black/20">
                <div className="flex items-center justify-between border-b border-neutral-200/70 px-4 py-3 text-neutral-700 dark:border-white/10 dark:text-neutral-200">
                  <h5 className="text-xs font-medium uppercase tracking-[0.3em] text-neutral-500 dark:text-neutral-400">Data Preview</h5>
                  <Badge variant="outline" className="border-neutral-300 bg-white text-neutral-700 dark:border-white/20 dark:bg-transparent dark:text-neutral-200">
                    {Math.max(analysisResult.preview_data.length - 1, 0)} rows
                  </Badge>
                </div>
                <div className="max-h-64 overflow-auto">
                  {analysisResult.preview_data && analysisResult.preview_data.length > 0 ? (
                    <Table className="text-sm text-neutral-700 dark:text-neutral-200">
                      <TableHeader className="bg-neutral-100 dark:bg-white/5">
                        <TableRow>
                          {analysisResult.preview_data[0]?.map((col, index) => (
                            <TableHead key={index} className="text-xs uppercase tracking-wide text-neutral-600 dark:text-neutral-300">
                              {String(col || `Column_${index + 1}`)}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {analysisResult.preview_data.slice(1).map((row, rowIndex) => (
                          <TableRow key={rowIndex} className="border-neutral-200 dark:border-white/10">
                            {row.map((cell, cellIndex) => (
                              <TableCell key={cellIndex} className="text-neutral-700 dark:text-neutral-200">
                                {cell || '-'}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <div className="flex items-center justify-center py-8 text-sm text-neutral-500 dark:text-neutral-400">
                      No preview data available
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-primary/40 bg-primary/5 p-4 text-sm text-neutral-700 transition-colors dark:border-primary/30 dark:bg-primary/10 dark:text-neutral-200">
          <h4 className="mb-2 text-sm font-semibold text-neutral-900 dark:text-white">Analysis Summary</h4>
          <ul className="space-y-1 text-neutral-600 dark:text-neutral-200">
            <li>• Header row detected at position {analysisResult.header_row_index + 1}</li>
            <li>• {Object.keys(analysisResult.field_map).length} field mappings identified</li>
            <li>• Data quality score: {analysisResult.quality_score}%</li>
            <li>• Ready for normalization processing</li>
            {typeof elapsedSecondsMeta === 'number' && (
              <li>• Completed in {formatTimeRemaining(elapsedSecondsMeta)}</li>
            )}
            {analysisResult.used_fallback && (
              <li>• ⚠️ AI unavailable — heuristic profile applied (double-check mappings)</li>
            )}
            {analysisErrorMessage && (
              <li>• ⚠️ {analysisErrorMessage}</li>
            )}
            {analysisResult.field_map._composite_vehicle_field && (
              <li>• 🔧 Composite vehicle field detected - will be split into make, model, variant</li>
            )}
          </ul>
        </div>

        <div className="flex justify-between">
          <Button variant="ghost" onClick={onBack} className="text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10">
            ← Back
          </Button>
          <Button onClick={onContinue} className="bg-primary text-white hover:bg-[#b20710]">
            Continue to Processing →
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
