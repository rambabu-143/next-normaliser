/**
 * React hook for consuming real-time progress streams
 */

import { useState, useEffect, useCallback, useRef } from 'react';

export interface ProgressUpdate {
  step: string;
  progress: number;
  message: string;
  estimatedTimeRemaining?: number;
  currentItem?: number;
  totalItems?: number;
  speed?: number;
  error?: string;
   result?: any;
  meta?: Record<string, unknown>;
}

export interface UseProgressStreamOptions {
  onComplete?: (data?: any) => void;
  onError?: (error: string) => void;
  onProgress?: (update: ProgressUpdate) => void;
}

export interface ProgressStreamState {
  isConnected: boolean;
  progress: number;
  message: string;
  estimatedTimeRemaining: number;
  currentItem: number;
  totalItems: number;
  speed: number;
  step: string;
  error: string | null;
  isComplete: boolean;
  result: any | null;
  meta: Record<string, unknown> | null;
}

export function useProgressStream(
  endpoint: string,
  requestData: any,
  options: UseProgressStreamOptions = {}
) {
  const [state, setState] = useState<ProgressStreamState>({
    isConnected: false,
    progress: 0,
    message: 'Initializing...',
    estimatedTimeRemaining: 0,
    currentItem: 0,
    totalItems: 0,
    speed: 0,
    step: 'initializing',
    error: null,
    isComplete: false,
    result: null,
    meta: null
  });

  const eventSourceRef = useRef<EventSource | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const startStream = useCallback(async (overrideData?: any) => {
    try {
      // Reset state
      setState(prev => ({
        ...prev,
        isConnected: false,
        progress: 0,
        message: 'Starting...',
        estimatedTimeRemaining: 0,
        currentItem: 0,
        totalItems: 0,
        speed: 0,
        step: 'starting',
        error: null,
        isComplete: false,
        result: null,
        meta: null
      }));

      // Create abort controller for cancellation
      abortControllerRef.current = new AbortController();

      // Start the stream
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(overrideData ?? requestData),
        signal: abortControllerRef.current.signal
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      if (!response.body) {
        throw new Error('No response body');
      }

      // Create event source from response stream
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      setState(prev => ({
        ...prev,
        isConnected: true,
        message: 'Connected, processing...'
      }));

      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        
        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));
              
              if (data.error) {
                setState(prev => ({
                  ...prev,
                  error: data.error,
                  isConnected: false
                }));
                options.onError?.(data.error);
                return;
              }

              const update: ProgressUpdate = {
                step: data.step,
                progress: data.progress,
                message: data.message,
                estimatedTimeRemaining: data.estimatedTimeRemaining,
                currentItem: data.currentItem,
                totalItems: data.totalItems,
                speed: data.speed,
                result: data.result,
                meta: data.meta
              };

              setState(prev => ({
                ...prev,
                progress: update.progress,
                message: update.message,
                estimatedTimeRemaining: update.estimatedTimeRemaining ?? prev.estimatedTimeRemaining,
                currentItem: update.currentItem ?? prev.currentItem,
                totalItems: update.totalItems ?? prev.totalItems,
                speed: update.speed ?? prev.speed,
                step: update.step,
                result: update.result ?? prev.result,
                meta: update.meta ?? prev.meta
              }));

              options.onProgress?.(update);

              if (update.step === 'complete') {
                setState(prev => ({
                  ...prev,
                  isComplete: true,
                  isConnected: false,
                  message: 'Complete!',
                  result: update.result ?? prev.result,
                  meta: update.meta ?? prev.meta
                }));
                options.onComplete?.(data);
                return;
              }
            } catch (parseError) {
              console.error('Error parsing progress data:', parseError);
            }
          }
        }
      }

    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        // Request was cancelled
        setState(prev => ({
          ...prev,
          isConnected: false,
          message: 'Cancelled'
        }));
        return;
      }

      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      setState(prev => ({
        ...prev,
        error: errorMessage,
        isConnected: false
      }));
      options.onError?.(errorMessage);
    }
  }, [endpoint, requestData, options]);

  const stopStream = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setState(prev => ({
      ...prev,
      isConnected: false,
      message: 'Stopped'
    }));
  }, []);

  const reset = useCallback(() => {
    stopStream();
    setState({
      isConnected: false,
      progress: 0,
      message: 'Ready',
      estimatedTimeRemaining: 0,
      currentItem: 0,
      totalItems: 0,
      speed: 0,
      step: 'ready',
      error: null,
      isComplete: false,
      result: null,
      meta: null
    });
  }, [stopStream]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopStream();
    };
  }, [stopStream]);

  return {
    ...state,
    startStream,
    stopStream,
    reset
  };
}

/**
 * Hook specifically for analysis progress
 */
export function useAnalysisProgress(
  previewData: any[][],
  options: UseProgressStreamOptions = {}
) {
  return useProgressStream(
    '/api/profile/stream',
    { preview_data: previewData },
    options
  );
}

/**
 * Hook specifically for normalization progress
 */
export function useNormalizationProgress(
  rows: any[],
  fieldMap: Record<string, string>,
  options: UseProgressStreamOptions = {}
) {
  return useProgressStream(
    '/api/normalize/stream',
    { rows, field_map: fieldMap },
    options
  );
}

/**
 * Utility function to format time remaining
 */
export function formatTimeRemaining(seconds: number): string {
  if (seconds < 60) {
    return `${Math.round(seconds)}s`;
  } else if (seconds < 3600) {
    const minutes = Math.round(seconds / 60);
    return `${minutes}m`;
  } else {
    const hours = Math.round(seconds / 3600);
    return `${hours}h`;
  }
}

/**
 * Utility function to format progress percentage
 */
export function formatProgress(progress: number): string {
  return `${Math.round(progress)}%`;
}

/**
 * Utility function to get progress color based on step
 */
export function getProgressColor(step: string): string {
  switch (step) {
    case 'analysis':
      return 'text-blue-600';
    case 'processing':
      return 'text-green-600';
    case 'export':
      return 'text-purple-600';
    case 'complete':
      return 'text-emerald-600';
    case 'error':
      return 'text-red-600';
    default:
      return 'text-gray-600';
  }
}


