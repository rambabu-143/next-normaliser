'use client';

import React, { useCallback, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Upload, File, AlertCircle, CheckCircle } from 'lucide-react';
import { cn, formatFileSize } from '@/lib/utils';

interface UploadZoneProps {
  onFileSelect: (file: File) => void;
  className?: string;
}

export function UploadZone({ onFileSelect, className }: UploadZoneProps) {
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const onDrop = useCallback(
    (acceptedFiles: File[], rejectedFiles: any[]) => {
      if (rejectedFiles.length > 0) {
        const rejection = rejectedFiles[0];
        if (rejection.errors[0]?.code === 'file-too-large') {
          setErrorMessage('File is too large. Maximum size is 50MB.');
        } else if (rejection.errors[0]?.code === 'file-invalid-type') {
          setErrorMessage('Invalid file type. Please upload .xlsx or .csv files.');
        } else {
          setErrorMessage('File upload failed. Please try again.');
        }
        setUploadStatus('error');
        return;
      }

      if (acceptedFiles.length > 0) {
        const file = acceptedFiles[0];
        setSelectedFile(file);
        setUploadStatus('success');
        setErrorMessage('');
        onFileSelect(file);
      }
    },
    [onFileSelect]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'text/csv': ['.csv'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      'application/vnd.ms-excel': ['.xls'],
    },
    maxSize: 50 * 1024 * 1024,
    multiple: false,
  });

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setUploadStatus('success');
      setErrorMessage('');
      onFileSelect(file);
    }
  };

  return (
    <div className={cn('w-full', className)}>
      <Card className="border-2 border-dashed border-neutral-300 bg-white transition-colors duration-200 hover:border-[hsl(var(--primary))]/60 dark:border-white/15 dark:bg-white/4">
        <CardContent className="p-8">
          <div
            {...getRootProps()}
            className={cn('cursor-pointer text-center transition-all duration-200', isDragActive && 'scale-105')}
          >
            <input {...getInputProps()} />

            {uploadStatus === 'idle' && (
              <>
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[hsl(var(--primary))]/15 dark:bg-[hsl(var(--primary))]/20">
                  <Upload className="h-8 w-8 text-[hsl(var(--primary" />
                </div>
                <h3 className="mb-2 text-lg font-semibold text-neutral-900 dark:text-white">
                  {isDragActive ? 'Drop your file here' : 'Drag & Drop your file here'}
                </h3>
                <p className="mb-2 text-sm text-neutral-600 dark:text-neutral-300">
                  or click to browse • Supports XLSX, XLS, CSV
                </p>
                <p className="mb-4 text-xs font-medium text-amber-600 dark:text-amber-400">
                  Important: upload workbooks that have only one worksheet/tab. Multi-sheet Excel files are not supported yet.
                </p>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  Max file size: 50MB • Recommended: &lt; 10,000 rows for best performance
                </div>
              </>
            )}

            {uploadStatus === 'success' && selectedFile && (
              <>
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 dark:bg-emerald-500/20">
                  <CheckCircle className="h-8 w-8 text-emerald-500 dark:text-emerald-300" />
                </div>
                <h3 className="mb-2 text-lg font-semibold text-neutral-900 dark:text-white">
                  File uploaded successfully!
                </h3>
                <div className="mb-4 flex items-center justify-center gap-2 text-sm text-neutral-700 dark:text-neutral-200">
                  <File className="h-4 w-4 text-neutral-500 dark:text-neutral-300" />
                  <span className="font-medium">{selectedFile.name}</span>
                  <span className="text-neutral-500 dark:text-neutral-400">({formatFileSize(selectedFile.size)})</span>
                </div>
                <Button
                  variant="outline"
                  onClick={() => {
                    setSelectedFile(null);
                    setUploadStatus('idle');
                    setErrorMessage('');
                  }}
                  className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
                >
                  Upload Different File
                </Button>
              </>
            )}

            {uploadStatus === 'error' && (
              <>
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-500/15 dark:bg-red-500/20">
                  <AlertCircle className="h-8 w-8 text-red-600 dark:text-red-400" />
                </div>
                <h3 className="mb-2 text-lg font-semibold text-red-600 dark:text-red-300">Upload failed</h3>
                <p className="mb-4 text-sm text-red-500 dark:text-red-300">{errorMessage}</p>
                <Button
                  variant="outline"
                  onClick={() => {
                    setUploadStatus('idle');
                    setErrorMessage('');
                  }}
                  className="border-red-300 text-red-600 hover:bg-red-50 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
                >
                  Try Again
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="mt-4 text-center">
        <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFileInput} className="hidden" id="file-input" />
        <label
          htmlFor="file-input"
          className="cursor-pointer text-xs text-neutral-600 underline hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
        >
          Or click here to select a file
        </label>
      </div>
    </div>
  );
}
