/**
 * Progress Tracker - Real-time progress tracking with time estimates
 * 
 * Provides accurate progress tracking and completion time estimates
 * for analysis, processing, and export operations
 */

export interface ProgressUpdate {
  step: string;
  progress: number; // 0-100
  message: string;
  estimatedTimeRemaining?: number; // seconds
  currentItem?: number;
  totalItems?: number;
  speed?: number; // items per second
  result?: any; // Optional result data
  meta?: Record<string, unknown>; // Optional metadata
}

export interface ProgressConfig {
  step: string;
  totalItems: number;
  startTime: number;
  estimatedDuration?: number; // seconds
  updateInterval?: number; // milliseconds
}

export class ProgressTracker {
  private config: ProgressConfig;
  private currentProgress = 0;
  private lastUpdateTime = 0;
  private speedHistory: number[] = [];
  private onUpdate?: (update: ProgressUpdate) => void;

  constructor(config: ProgressConfig, onUpdate?: (update: ProgressUpdate) => void) {
    this.config = config;
    this.onUpdate = onUpdate;
    this.lastUpdateTime = config.startTime;
  }

  /**
   * Update progress with current item count
   */
  updateProgress(currentItem: number, message?: string): void {
    const now = Date.now();
    const elapsed = (now - this.config.startTime) / 1000;
    
    // Calculate progress percentage
    this.currentProgress = Math.min(100, (currentItem / this.config.totalItems) * 100);
    
    // Calculate current speed
    const currentSpeed = currentItem / elapsed;
    this.speedHistory.push(currentSpeed);
    
    // Keep only last 10 speed measurements for smoothing
    if (this.speedHistory.length > 10) {
      this.speedHistory.shift();
    }
    
    // Calculate average speed
    const avgSpeed = this.speedHistory.reduce((sum, speed) => sum + speed, 0) / this.speedHistory.length;
    
    // Estimate time remaining
    const remainingItems = this.config.totalItems - currentItem;
    const estimatedTimeRemaining = avgSpeed > 0 ? remainingItems / avgSpeed : 0;
    
    // Create progress update
    const update: ProgressUpdate = {
      step: this.config.step,
      progress: this.currentProgress,
      message: message || this.getDefaultMessage(currentItem),
      estimatedTimeRemaining,
      currentItem,
      totalItems: this.config.totalItems,
      speed: avgSpeed
    };
    
    // Call update callback
    if (this.onUpdate) {
      this.onUpdate(update);
    }
    
    this.lastUpdateTime = now;
  }

  /**
   * Complete the progress tracking
   */
  complete(message?: string): void {
    const update: ProgressUpdate = {
      step: this.config.step,
      progress: 100,
      message: message || 'Completed',
      estimatedTimeRemaining: 0,
      currentItem: this.config.totalItems,
      totalItems: this.config.totalItems,
      speed: 0
    };
    
    if (this.onUpdate) {
      this.onUpdate(update);
    }
  }

  /**
   * Get default message based on progress
   */
  private getDefaultMessage(currentItem: number): string {
    const percentage = Math.round((currentItem / this.config.totalItems) * 100);
    
    if (percentage < 25) {
      return 'Starting analysis...';
    } else if (percentage < 50) {
      return 'Processing data...';
    } else if (percentage < 75) {
      return 'Analyzing patterns...';
    } else if (percentage < 90) {
      return 'Finalizing results...';
    } else {
      return 'Almost done...';
    }
  }
}

/**
 * Progress estimation utilities
 */
export class ProgressEstimator {
  /**
   * Estimate analysis time based on data size
   */
  static estimateAnalysisTime(rowCount: number, columnCount: number): number {
    // Base time for analysis (seconds)
    const baseTime = 2;
    
    // Time per row (decreasing returns)
    const rowTime = Math.log(rowCount + 1) * 0.1;
    
    // Time per column (linear)
    const columnTime = columnCount * 0.05;
    
    // Complexity factor for large datasets
    const complexityFactor = rowCount > 1000 ? 1.5 : 1;
    
    return Math.max(baseTime, (baseTime + rowTime + columnTime) * complexityFactor);
  }

  /**
   * Estimate processing time based on data size and batch size
   */
  static estimateProcessingTime(rowCount: number, batchSize: number, hasAI: boolean): number {
    // Base processing time
    const baseTime = 1;
    
    // Time per batch
    const batchCount = Math.ceil(rowCount / batchSize);
    const timePerBatch = hasAI ? 3 : 0.5; // AI takes longer
    
    // Parallel processing factor (assumes 4-8 workers)
    const parallelFactor = 0.3;
    
    return baseTime + (batchCount * timePerBatch * parallelFactor);
  }

  /**
   * Estimate export time based on data size
   */
  static estimateExportTime(rowCount: number, format: 'xlsx' | 'csv' | 'jsonl'): number {
    const baseTime = 0.5;
    
    // Time per row varies by format
    const timePerRow = {
      xlsx: 0.001, // Excel is slower
      csv: 0.0005, // CSV is faster
      jsonl: 0.0003 // JSONL is fastest
    };
    
    return baseTime + (rowCount * timePerRow[format]);
  }

  /**
   * Format time duration for display
   */
  static formatTime(seconds: number): string {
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
   * Get progress message based on step and progress
   */
  static getProgressMessage(step: string, progress: number, currentItem?: number, totalItems?: number): string {
    const percentage = Math.round(progress);
    
    switch (step) {
      case 'analysis':
        if (percentage < 20) return 'Detecting file structure...';
        if (percentage < 40) return 'Analyzing column patterns...';
        if (percentage < 60) return 'Mapping field relationships...';
        if (percentage < 80) return 'Validating data quality...';
        if (percentage < 95) return 'Generating field map...';
        return 'Analysis complete!';
        
      case 'processing':
        if (currentItem && totalItems) {
          return `Processing row ${currentItem} of ${totalItems}...`;
        }
        if (percentage < 30) return 'Preparing data batches...';
        if (percentage < 60) return 'Normalizing data...';
        if (percentage < 90) return 'Validating results...';
        return 'Processing complete!';
        
      case 'export':
        if (percentage < 30) return 'Preparing export data...';
        if (percentage < 70) return 'Generating file...';
        if (percentage < 95) return 'Finalizing export...';
        return 'Export complete!';
        
      default:
        return `Processing... ${percentage}%`;
    }
  }
}

/**
 * Real-time progress streaming for API endpoints
 */
export class ProgressStream {
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  private encoder = new TextEncoder();

  constructor() {}

  /**
   * Create a readable stream for progress updates
   */
  createStream(): ReadableStream<Uint8Array> {
    return new ReadableStream({
      start: (controller) => {
        this.controller = controller;
      },
      cancel: () => {
        this.controller = null;
      }
    });
  }

  /**
   * Send progress update
   */
  sendUpdate(update: ProgressUpdate): void {
    if (this.controller) {
      const data = `data: ${JSON.stringify(update)}\n\n`;
      this.controller.enqueue(this.encoder.encode(data));
    }
  }

  /**
   * Complete the stream
   */
  complete(): void {
    if (this.controller) {
      this.controller.close();
      this.controller = null;
    }
  }

  /**
   * Send error
   */
  sendError(error: string): void {
    if (this.controller) {
      const data = `data: ${JSON.stringify({ error })}\n\n`;
      this.controller.enqueue(this.encoder.encode(data));
      this.controller.close();
      this.controller = null;
    }
  }
}

/**
 * Progress tracking for different operations
 */
export class OperationProgress {
  private trackers: Map<string, ProgressTracker> = new Map();

  /**
   * Start tracking an operation
   */
  startOperation(
    operationId: string,
    step: string,
    totalItems: number,
    onUpdate?: (update: ProgressUpdate) => void
  ): ProgressTracker {
    const config: ProgressConfig = {
      step,
      totalItems,
      startTime: Date.now(),
      estimatedDuration: ProgressEstimator.estimateAnalysisTime(totalItems, 10)
    };

    const tracker = new ProgressTracker(config, onUpdate);
    this.trackers.set(operationId, tracker);
    return tracker;
  }

  /**
   * Get tracker for operation
   */
  getTracker(operationId: string): ProgressTracker | undefined {
    return this.trackers.get(operationId);
  }

  /**
   * Complete operation
   */
  completeOperation(operationId: string, message?: string): void {
    const tracker = this.trackers.get(operationId);
    if (tracker) {
      tracker.complete(message);
      this.trackers.delete(operationId);
    }
  }

  /**
   * Get all active operations
   */
  getActiveOperations(): string[] {
    return Array.from(this.trackers.keys());
  }
}

// Global progress manager
export const globalProgress = new OperationProgress();
