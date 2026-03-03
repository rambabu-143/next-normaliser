'use client';

import React, { useEffect, useMemo, useState } from 'react';

declare global {
  interface Window {
    __uploadedFile?: File;
    __analysisResult?: FileAnalysis;
    __processingResult?: ProcessingResult;
  }
}

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { MetricCard } from '@/components/MetricCard';
import { Settings, CheckCircle, AlertCircle } from 'lucide-react';
import { ProcessingConfig, ProcessingResult, FileAnalysis, SCHEMA_COLUMNS } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { sanitizeText } from '@/lib/file-processor';
import { GooeyLoader } from '@/components/ui/loader-10';

const createUniqueHeaders = (rawHeaders: string[]): string[] => {
  const seen = new Map<string, number>();
  return rawHeaders.map((header, idx) => {
    const base = header?.trim() || `Column_${idx + 1}`;
    const lower = base.toLowerCase();
    const count = seen.get(lower) ?? 0;
    seen.set(lower, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
};

interface ProcessingPanelProps {
  processingConfig?: ProcessingConfig;
  onContinue: () => void;
  onBack: () => void;
}

export function ProcessingPanel({ processingConfig, onContinue, onBack }: ProcessingPanelProps) {
  const { dispatch } = useApp();
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStatus, setProcessingStatus] = useState<string>('');
  const [processingError, setProcessingError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ProcessingResult | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [lastRunSeconds, setLastRunSeconds] = useState<number | null>(null);

  const config = useMemo(
    () =>
      processingConfig || {
        batch_size: 50,
        max_workers: 4,
        estimated_time: 45,
        estimated_cost: 0,
      },
    [processingConfig]
  );

  useEffect(() => {
    dispatch({ type: 'SET_PROCESSING_CONFIG', payload: config });
  }, [config, dispatch]);

  useEffect(() => {
    if (!isProcessing) return;
    const timer = window.setInterval(() => setElapsedSeconds((prev) => prev + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isProcessing]);

  const handleStartProcessing = async () => {
    setProcessingError(null);
    setSummary(null);
    setElapsedSeconds(0);
    setIsProcessing(true);
    setProcessingStatus('Preparing dataset');

    try {
      const uploadedFile = window.__uploadedFile;
      const analysisResult = window.__analysisResult;

      if (!uploadedFile || !analysisResult) {
        throw new Error('Missing uploaded file or analysis data. Please re-run the previous step.');
      }

      setProcessingStatus('Reading full dataset');

      const formData = new FormData();
      formData.append('file', uploadedFile);
      formData.append('readAll', 'true');

      const fullUploadResponse = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!fullUploadResponse.ok) {
        throw new Error('Failed to read full file for processing');
      }

      const fullUploadData = await fullUploadResponse.json();
      if (!fullUploadData.success) {
        throw new Error(fullUploadData.error || 'Upload failed');
      }

      const { preview_data } = fullUploadData.data;
      const { header_row_index = 0 } = analysisResult;
      const headerRow = preview_data[header_row_index] || [];
      const columns = analysisResult.columns && analysisResult.columns.length
        ? analysisResult.columns
        : createUniqueHeaders(headerRow.map((col: unknown, idx: number) => String(col ?? `Column_${idx + 1}`)));

      const rawRows = preview_data.slice(header_row_index + 1).map((row: unknown[]) => {
        const record: Record<string, string> = {};
        columns.forEach((col, colIdx) => {
          record[col] = sanitizeText(row?.[colIdx]);
        });
        return record;
      });

      if (rawRows.length === 0) {
        throw new Error('No data rows detected after the header row.');
      }

      // Use field_map to get actual vendor column names for deduplication
      const fieldMap = analysisResult.field_map;
      const phoneCol = fieldMap.phone || 'phone';
      const emailCol = fieldMap.email || 'email';
      const makeCol = fieldMap.make || 'make';
      const modelCol = fieldMap.model || 'model';

      const keyFor = (r: Record<string, string>) => {
        const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
        return [norm(r[phoneCol] || ''), norm(r[emailCol] || ''), norm(r[makeCol] || ''), norm(r[modelCol] || '')].join('|');
      };

      const dedupMap = new Map<string, Record<string, string>>();
      rawRows.forEach((row: Record<string, string>) => {
        const key = keyFor(row);
        if (!dedupMap.has(key)) dedupMap.set(key, row);
      });
      const dedupedRows = Array.from(dedupMap.values());
      const dedupSavings = rawRows.length - dedupedRows.length;

      setProcessingStatus(`Normalizing ${dedupedRows.length.toLocaleString()} rows with AI`);

      const normalizeResponse = await fetch('/api/normalize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          rows: dedupedRows,
          field_map: analysisResult.field_map,
          target_headers: SCHEMA_COLUMNS,
        }),
      });

      if (!normalizeResponse.ok) {
        const errorText = await normalizeResponse.text();
        throw new Error(`Failed to normalize data: ${normalizeResponse.status} ${errorText}`);
      }

      const normalizeData = await normalizeResponse.json();
      if (!normalizeData.success) {
        throw new Error(normalizeData.error || 'Normalization failed');
      }

      const result: ProcessingResult = normalizeData.data;
      window.__processingResult = result;
      dispatch({ type: 'SET_PROCESSING_RESULT', payload: result });
      dispatch({ type: 'SET_PROCESSING_COMPLETE', payload: true });

      const enhanced: ProcessingResult = {
        ...result,
        dedup_savings: result.dedup_savings ?? dedupSavings,
      };

      setSummary(enhanced);
      setProcessingStatus('Processing complete');
      setLastRunSeconds(elapsedSeconds);
    } catch (error) {
      console.error('Processing error:', error);
      setProcessingError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Card className="border border-neutral-200 bg-white text-neutral-900 shadow-lg transition-colors dark:border-white/10 dark:bg-white/4 dark:text-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-neutral-900 dark:text-white">
          <Settings className="h-5 w-5 text-primary" />
          Step 3: Data Processing
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-8">
        {!summary && !isProcessing && (
          <div className="rounded-3xl border border-neutral-200 bg-neutral-50 p-6 transition-colors dark:border-white/10 dark:bg-black/25">
            <h4 className="text-sm uppercase tracking-[0.35em] text-neutral-500 dark:text-neutral-400">Configuration</h4>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <MetricCard title="Batch size" value={config.batch_size} subtitle="rows per batch" status="info" />
              <MetricCard title="Parallel workers" value={config.max_workers} subtitle="concurrent calls" status="info" />
              <MetricCard title="Est. time" value={`${config.estimated_time}s`} subtitle="based on row count" status="info" />
            </div>
            <div className="mt-6 space-y-2 text-sm text-neutral-600 dark:text-neutral-300">
              <p>• AI maps each row to the ContactPlus format.</p>
              <p>• Validation rules enforce phone, email, and pincode integrity.</p>
              <p>• Confidence scores and reason codes drive the review queue.</p>
            </div>
            <div className="mt-6 flex justify-between">
              <Button variant="ghost" onClick={onBack} className="text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10">
                ← Back
              </Button>
              <Button onClick={handleStartProcessing} className="bg-primary text-white hover:bg-[#b20710]">
                Start Processing →
              </Button>
            </div>
          </div>
        )}

        {isProcessing && (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-neutral-200 bg-neutral-50 px-8 py-12 text-center transition-colors dark:border-white/10 dark:bg-black/25">
            <GooeyLoader className="scale-90" primaryColor="#e50914" secondaryColor="#f87171" borderColor="#1f2937" />
            <p className="mt-6 text-sm uppercase tracking-[0.35em] text-primary">Processing</p>
            <h3 className="mt-2 text-xl font-semibold text-neutral-900 dark:text-white">{processingStatus}</h3>
            <p className="mt-2 max-w-xl text-sm text-neutral-600 dark:text-neutral-300">
              We’re batching rows, normalizing with AI, and applying validation checks. Elapsed time: {elapsedSeconds}s
            </p>
          </div>
        )}

        {processingError && !isProcessing && (
          <div className="rounded-3xl border border-red-200 bg-red-50 px-6 py-5 text-sm text-red-600 transition-colors dark:border-red-500/50 dark:bg-red-500/10 dark:text-red-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5" />
              <span>{processingError}</span>
            </div>
            <Button
              variant="ghost"
              onClick={handleStartProcessing}
              className="mt-4 text-red-600 hover:bg-red-100 dark:text-red-200 dark:hover:bg-red-500/20"
            >
              Retry Processing
            </Button>
          </div>
        )}

        {summary && !isProcessing && !processingError && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-6 text-center transition-colors dark:border-emerald-500/40 dark:bg-emerald-500/10">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 dark:bg-emerald-500/30">
                <CheckCircle className="h-7 w-7 text-emerald-600 dark:text-emerald-200" />
              </div>
              <h3 className="mt-4 text-xl font-semibold text-neutral-900 dark:text-white">Processing complete</h3>
              <p className="mt-2 text-sm text-neutral-700 dark:text-neutral-200">
                {summary.total_rows.toLocaleString()} rows normalized, confidence scores applied, and review queue prepared in {(lastRunSeconds ?? elapsedSeconds)}s.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <MetricCard title="Total rows" value={summary.total_rows.toLocaleString()} subtitle="processed" status="success" />
              <MetricCard title="Ready to import" value={summary.ready_rows.toLocaleString()} subtitle="clean records" status="success" />
              <MetricCard title="Needs review" value={summary.review_rows.toLocaleString()} subtitle="flagged for QA" status="warning" />
              <MetricCard title="Success rate" value={`${summary.success_rate.toFixed(1)}%`} subtitle="ready / total" status={summary.success_rate > 80 ? 'success' : 'warning'} />
              <MetricCard title="Duplicates skipped" value={summary.dedup_savings?.toLocaleString() ?? '0'} subtitle="pre-filtered" status="info" />
              <MetricCard title="Fallback used" value={summary.used_fallback ? 'Yes' : 'No'} subtitle="deterministic mapping" status={summary.used_fallback ? 'warning' : 'success'} />
            </div>

            <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-6 text-sm text-neutral-700 transition-colors dark:border-white/10 dark:bg-black/20 dark:text-neutral-200">
              <h4 className="mb-2 text-sm font-semibold text-neutral-900 dark:text-white">What we just did</h4>
              <ul className="space-y-1">
                <li>• Deduplicated rows by phone/email before hitting the model.</li>
                <li>• Normalized fields to the ContactPlus schema and enforced validation rules.</li>
                <li>• Captured confidence scores and reason codes for the review queue.</li>
                <li>• Segmented ready vs. review rows for the next step.</li>
              </ul>
            </div>

            <div className="flex justify-between">
              <Button variant="ghost" onClick={onBack} className="text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10">
                ← Back
              </Button>
              <Button onClick={onContinue} className="bg-primary text-white hover:bg-[#b20710]">
                Continue to Review →
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
