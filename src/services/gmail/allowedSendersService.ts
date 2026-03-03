'use client'

import { supabase } from './supabaseClient';

export interface AllowedSender {
  id: string;
  user_id: string;
  label: string;
  email: string;
  created_at: string;
  updated_at: string;
}

class AllowedSendersService {
  async getAllowedSenders(): Promise<AllowedSender[]> {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        console.log('No authenticated user for allowed senders');
        return [];
      }

      const { data, error } = await supabase
        .from('allowed_senders')
        .select('*')
        .eq('user_id', user.id)
        .order('label', { ascending: true });

      if (error) {
        console.error('Error fetching allowed senders:', error);
        return [];
      }

      return data || [];
    } catch (error) {
      console.error('Error in getAllowedSenders:', error);
      return [];
    }
  }

  async addAllowedSender(label: string, email: string): Promise<boolean> {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        console.error('No authenticated user for adding allowed sender');
        return false;
      }

      const normalizedEmail = email.toLowerCase().trim();

      const { error } = await supabase
        .from('allowed_senders')
        .insert({
          user_id: user.id,
          label: label.trim(),
          email: normalizedEmail
        });

      if (error) {
        console.error('Error adding allowed sender:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error in addAllowedSender:', error);
      return false;
    }
  }

  async removeAllowedSender(id: string): Promise<boolean> {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        console.error('No authenticated user for removing allowed sender');
        return false;
      }

      const { error } = await supabase
        .from('allowed_senders')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id);

      if (error) {
        console.error('Error removing allowed sender:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error in removeAllowedSender:', error);
      return false;
    }
  }

  async updateAllowedSender(id: string, label: string, email: string): Promise<boolean> {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        console.error('No authenticated user for updating allowed sender');
        return false;
      }

      const normalizedEmail = email.toLowerCase().trim();

      const { error } = await supabase
        .from('allowed_senders')
        .update({
          label: label.trim(),
          email: normalizedEmail
        })
        .eq('id', id)
        .eq('user_id', user.id);

      if (error) {
        console.error('Error updating allowed sender:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error in updateAllowedSender:', error);
      return false;
    }
  }

  async isEmailAllowed(email: string): Promise<boolean> {
    try {
      const allowedSenders = await this.getAllowedSenders();
      const normalizedEmail = email.toLowerCase().trim();
      
      return allowedSenders.some(sender => 
        sender.email.toLowerCase() === normalizedEmail
      );
    } catch (error) {
      console.error('Error checking if email is allowed:', error);
      return false;
    }
  }

  async getGmailSearchQuery(): Promise<string> {
    try {
      const allowedSenders = await this.getAllowedSenders();
      
      if (allowedSenders.length === 0) {
        return '';
      }

      const fromQueries = allowedSenders.map(sender => `from:${sender.email}`);
      return `(${fromQueries.join(' OR ')})`;
    } catch (error) {
      console.error('Error building Gmail search query:', error);
      return '';
    }
  }
}

export const allowedSendersService = new AllowedSendersService();

