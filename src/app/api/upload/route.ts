import { NextRequest, NextResponse } from 'next/server';
import { preflightFile, readCSVSafely, readExcelSafely, detectBestSheet } from '@/lib/file-processor';
import { ApiResponse, UploadResponse } from '@/types';

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const readAll = formData.get('readAll') === 'true'; // New parameter to read full file

    if (!file) {
      return NextResponse.json<ApiResponse>({
        success: false,
        error: 'No file provided'
      }, { status: 400 });
    }

    // Convert file to ArrayBuffer
    const arrayBuffer = await file.arrayBuffer();
    
    // Preflight checks
    const preflight = preflightFile(file.name, arrayBuffer);
    if (!preflight.ok) {
      const status = /too large/i.test(preflight.error || '') ? 413 : 400;
      return NextResponse.json<ApiResponse>({
        success: false,
        error: preflight.error
      }, { status });
    }

    let previewData: any[][];
    const maxRows = readAll ? undefined : 50; // Read 50 rows for better header detection (increased from 25)

    try {
      if (preflight.ext === '.csv') {
        previewData = readCSVSafely(arrayBuffer, undefined, maxRows);
      } else {
        // For Excel files, detect the best sheet
        const { sheetName } = detectBestSheet(arrayBuffer);
        previewData = readExcelSafely(arrayBuffer, undefined, maxRows, sheetName);
      }
    } catch (error) {
      return NextResponse.json<ApiResponse>({
        success: false,
        error: `Failed to read file: ${error}`
      }, { status: 400 });
    }

    if (!previewData || previewData.length === 0) {
      return NextResponse.json<ApiResponse>({
        success: false,
        error: 'File appears to be empty or could not be read'
      }, { status: 400 });
    }

    const response: UploadResponse = {
      filename: file.name,
      file_type: preflight.ext,
      size: file.size,
      preview_data: previewData
    };

    return NextResponse.json<ApiResponse<UploadResponse>>({
      success: true,
      data: response
    });

  } catch (error) {
    console.error('Upload error:', error);
    return NextResponse.json<ApiResponse>({
      success: false,
      error: 'Internal server error'
    }, { status: 500 });
  }
}
