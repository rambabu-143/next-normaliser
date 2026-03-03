// Gmail Leads Extraction Types

export enum Role {
  USER = 'USER',
  ADMIN = 'ADMIN',
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
  role: Role;
  gmailConnected: boolean;
  tokenStatus: 'OK' | 'Needs re-auth';
  lastSync: string;
}

export interface AllowedSender {
  id: string;
  user_id: string;
  label: string;
  email: string;
  created_at: string;
  updated_at: string;
}

export enum ExtractionStatus {
  PENDING = 'Pending',
  PARSED = 'Parsed',
  ERROR = 'Error',
  REVIEW = 'Review',
}

export interface Attachment {
  id?: string;
  name: string;
  type: string; // MIME type
  size?: number;
  content?: string; // Base64 encoded content
}

export interface Email {
  id: string;
  userId: string;
  from: string;
  subject: string;
  body: string;
  receivedAt: string;
  attachments?: Attachment[];
  isRead?: boolean; // Track if email has been read (normalized)
}

export interface TargetFormat {
  contact: {
    first_name: string;
    last_name: string;
    phone: string;
    email: string;
    city: string;
    state: string;
  };
  vehicle: {
    make: string;
    model: string;
    variant: string;
    fuel: string;
    transmission: string;
    color: string;
    year: number;
  };
  budget: {
    budget_min: number;
    budget_max: number;
  };
  meta: {
    lead_source: string;
    notes: string;
    confidence: number;
    extracted_at: string;
    source_message_id: string;
  };
}

export interface Lead {
  id: string;
  userId: string;
  emailId: string;
  status: ExtractionStatus;
  data: TargetFormat | null;
}

