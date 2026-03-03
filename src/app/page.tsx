'use client';

import React, { useState } from 'react';

// Extend window interface for global properties
declare global {
  interface Window {
    __uploadedFile?: File;
  }
}
import { ProgressStepper } from '@/components/ProgressStepper';
import { UploadZone } from '@/components/UploadZone';
import { EnhancedAnalysisDashboard } from '@/components/EnhancedAnalysisDashboard';
import { ProcessingPanel } from '@/components/ProcessingPanel';
import { ResultsReview } from '@/components/ResultsReview';
import { ExportPanel } from '@/components/ExportPanel';
import { useApp } from '@/contexts/AppContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Car, Upload, Brain, Mail as MailIcon } from 'lucide-react';
import { BasicFlow } from '@/components/BasicFlow';
import { EmailToExcelFlow } from '@/components/EmailToExcelFlow';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';

export default function HomePage() {
  const { state, dispatch } = useApp();
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'basic' | 'advanced' | 'email'>('basic');
  const [showPwd, setShowPwd] = useState(false);
  const [pwd, setPwd] = useState('');
  const ADV_PASSWORD = process.env.NEXT_PUBLIC_ADV_MODE_PASSWORD || 'cy3pro-adv';

  const handleFileSelect = (file: File) => {
    setUploadedFile(file);
    // Store file globally for analysis component to access
    window.__uploadedFile = file;
    dispatch({ type: 'SET_UPLOADED_FILENAME', payload: file.name });
    dispatch({ type: 'SET_FILE_UPLOADED', payload: true });
  };

  const requestAdvanced = () => {
    setShowPwd(true);
  };

  const confirmAdvanced = () => {
    if (pwd === ADV_PASSWORD) {
      setMode('advanced');
      setShowPwd(false);
      setPwd('');
    } else {
      alert('Incorrect password');
    }
  };

  const handleNext = () => {
    if (state.current_step < 4) {
      dispatch({ type: 'SET_STEP', payload: state.current_step + 1 });
    }
  };

  const handleBack = () => {
    if (state.current_step > 0) {
      dispatch({ type: 'SET_STEP', payload: state.current_step - 1 });
    }
  };

  const handleStartOver = () => {
    dispatch({ type: 'RESET_STATE' });
    setUploadedFile(null);
  };

  return (
    <div className="min-h-screen bg-linear-to-b from-[#f5f5f5] via-white to-white text-neutral-900 transition-colors dark:from-[#0f0f0f] dark:via-[#141414] dark:to-black dark:text-white">
      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <section className="relative overflow-hidden rounded-3xl border border-neutral-200 bg-white p-10 shadow-(--shadow-xl) transition-colors dark:border-white/10 dark:bg-linear-to-br dark:from-black/90 dark:via-[#161616]/95 dark:to-[#101010]">
          <div className="absolute -right-24 top-1/2 h-64 w-64 -translate-y-1/2 rounded-full bg-[hsl(var(--primary))]/20 blur-3xl dark:bg-[hsl(var(--primary))]/10" />
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[hsl(var(--primary))]/40 bg-[hsl(var(--primary))]/10 px-4 py-2 text-xs font-medium uppercase tracking-[0.35em] text-primary">
            <Brain className="h-4 w-4" />
            Powered by AI
          </div>
          <h2 className="text-3xl font-semibold text-neutral-900 sm:text-4xl dark:text-white">
            Transform messy vendor data into ContactPlus-ready rows
          </h2>
          <p className="mt-4 max-w-3xl text-sm text-neutral-600 sm:text-base dark:text-neutral-300">
            Upload a vendor export, let the AI profile and clean the columns, and download results with confidence cues.
            Netflix-inspired experience, Streamlit-grade accuracy.
          </p>
          <div className="mt-6 flex items-center gap-3 flex-wrap">
            <Badge variant="outline" className="border-neutral-300 text-neutral-700 dark:border-white/20 dark:text-white">
              Mode: {mode === 'basic' ? 'Basic' : mode === 'advanced' ? 'Advanced' : 'Email to Excel'}
            </Badge>
            <div className="flex gap-2">
              {mode !== 'basic' && (
                <Button variant="outline" onClick={() => setMode('basic')} className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10">
                  Basic Mode
                </Button>
              )}
              {mode !== 'advanced' && (
                <Button variant="outline" onClick={requestAdvanced} className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10">
                  Advanced Mode
                </Button>
              )}
              {mode !== 'email' && (
                <Button variant="outline" onClick={() => setMode('email')} className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10">
                  <MailIcon className="h-4 w-4 mr-2" />
                  Email to Excel
                </Button>
              )}
            </div>
          </div>
        </section>

        {mode === 'basic' ? (
          <div className="mx-auto mt-10 max-w-4xl">
            <BasicFlow />
          </div>
        ) : mode === 'email' ? (
          <div className="mx-auto mt-10 max-w-4xl">
            <EmailToExcelFlow />
          </div>
        ) : (
          <>
            <div className="mt-10">
              <ProgressStepper currentStep={state.current_step} />
            </div>
            <div className="mx-auto mt-10 max-w-4xl space-y-10">
              {state.current_step === 0 && (
                <Card className="border border-neutral-200 bg-white text-neutral-900 shadow-lg transition-colors dark:border-white/10 dark:bg-white/4 dark:text-white">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-white">
                      <Upload className="h-5 w-5 text-primary" />
                      Step 1: Upload Your File
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <p className="text-sm text-neutral-700 dark:text-neutral-300">
                      Drop in a CSV/XLSX vendor export. We read ~20 rows to understand the layout, no data leaves your browser unless you continue.
                    </p>
                    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-white/10 dark:bg-white/4">
                      <h4 className="mb-2 text-sm font-semibold text-neutral-800 dark:text-white/90">Before uploading</h4>
                      <ul className="space-y-1 text-xs text-neutral-600 dark:text-neutral-300">
                        <li>• Keep header rows visible (no hidden rows/filters)</li>
                        <li>• Remove passwords or macros</li>
                        <li>• Optional: start with a 20-row sample to preview the mapping fast</li>
                      </ul>
                    </div>
                    <UploadZone onFileSelect={handleFileSelect} />
                    {uploadedFile && (
                      <div className="flex justify-end">
                        <Button onClick={handleNext} className="bg-primary text-white hover:bg-[#b20710]">Continue to Analysis →</Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
              {state.current_step === 1 && (
                <EnhancedAnalysisDashboard fileAnalysis={state.file_analysis} onContinue={handleNext} onBack={handleBack} />
              )}
              {state.current_step === 2 && (
                <ProcessingPanel processingConfig={state.processing_config} onContinue={handleNext} onBack={handleBack} />
              )}
              {state.current_step === 3 && (
                <ResultsReview processingResult={state.processing_result} onContinue={handleNext} onBack={handleBack} />
              )}
              {state.current_step === 4 && (
                <ExportPanel processingResult={state.processing_result} onStartOver={handleStartOver} onBack={handleBack} />
              )}
            </div>
          </>
        )}
      </main>

      <Dialog open={showPwd} onOpenChange={setShowPwd}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enter Advanced Mode Password</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <input
              type="password"
              value={pwd}
              onChange={(e) => setPwd(e.target.value)}
              className="w-full rounded-md border border-neutral-300 bg-white p-2 text-sm dark:border-white/10 dark:bg-white/5"
              placeholder="Password"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPwd(false)} className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10">Cancel</Button>
            <Button onClick={confirmAdvanced} className="bg-primary text-white hover:bg-[#b20710]">Unlock Advanced</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Footer */}
      <footer className="mt-16 border-t border-white/10 bg-black/70 py-8">
        <div className="mx-auto max-w-7xl px-4 text-center text-xs text-neutral-400 sm:px-6 lg:px-8">
          <p>Built by CYEPRO in collaboration with Nexus • Powered by AI</p>
          <p className="mt-2">Support: wearecyepro@gmail.com</p>
        </div>
      </footer>
    </div>
  );
}
