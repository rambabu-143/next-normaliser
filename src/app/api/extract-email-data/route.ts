import { NextRequest, NextResponse } from 'next/server';
import { normalizeAttachmentData } from '@/services/gmail/attachmentParser';
import * as XLSX from 'xlsx';
import { ApiResponse } from '@/types';

export interface EmailExtractionResponse {
  extracted_leads: Array<{
    Name: string;
    'Mobile Number': string;
  }>;
  total_count: number;
  excel_file?: string; // Base64 encoded Excel file
}

/**
 * POST /api/extract-email-data
 * 
 * Extract Name and Mobile Number from email attachments (CSV/Excel)
 * Uses LLM to intelligently understand data structure before extraction
 */
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json<ApiResponse>({
        success: false,
        error: 'No file provided'
      }, { status: 400 });
    }

    // Read file content
    const arrayBuffer = await file.arrayBuffer();
    const base64Content = Buffer.from(arrayBuffer).toString('base64');

    // Normalize attachment using the same pipeline as Basic/Advanced flow
    const normalizationResult = await normalizeAttachmentData({
      name: file.name,
      type: file.type,
      content: base64Content
    });

    if (!normalizationResult.success || !normalizationResult.data) {
      return NextResponse.json<ApiResponse>({
        success: false,
        error: normalizationResult.error || 'Failed to normalize attachment data'
      }, { status: 500 });
    }

    const normalizedRows: Array<Record<string, unknown>> = normalizationResult.data.normalized_data
      ? (normalizationResult.data.normalized_data as unknown as Array<Record<string, unknown>>)
      : [];
    const extractedLeads = normalizedRows.map((row) => {
      const first = String(row['First Name* (40 Characters)'] || row['First Name*'] || '').trim();
      const last = String(row['Last Name (40 Characters)'] || row['Last Name'] || '').trim();
      const name = [first, last].filter(Boolean).join(' ').trim();
      const mobile = String(
        row['Mobile Number* (10 numerical)'] ||
        row['Mobile Number*'] ||
        ''
      ).trim();

      return {
        Name: name || first || last || '',
        'Mobile Number': mobile
      };
    }).filter((lead) => lead.Name || lead['Mobile Number']);

    if (extractedLeads.length === 0) {
      return NextResponse.json<ApiResponse<EmailExtractionResponse>>({
        success: true,
        data: {
          extracted_leads: [],
          total_count: 0
        },
        message: 'No leads extracted from file'
      });
    }

    // Create Excel file from extracted leads
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(extractedLeads);
    XLSX.utils.book_append_sheet(wb, ws, 'Extracted Leads');
    
    // Convert to base64 for response
    const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' });
    const excelBase64 = excelBuffer.toString('base64');

    const response: EmailExtractionResponse = {
      extracted_leads: extractedLeads,
      total_count: extractedLeads.length,
      excel_file: excelBase64
    };

    return NextResponse.json<ApiResponse<EmailExtractionResponse>>({
      success: true,
      data: response,
      message: `Successfully extracted ${extractedLeads.length} leads`
    });

  } catch (error: any) {
    console.error('Email extraction error:', error);
    return NextResponse.json<ApiResponse>({
      success: false,
      error: error.message || 'Failed to extract data from file'
    }, { status: 500 });
  }
}

