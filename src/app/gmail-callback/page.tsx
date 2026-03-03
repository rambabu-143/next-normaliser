'use client'

import { useEffect } from 'react'
import { gmailOAuth } from '@/services/gmail/gmailOAuthService'

export default function GmailCallbackPage() {
  useEffect(() => {
    const handleCallback = async () => {
      console.log('=== GMAIL CALLBACK PAGE LOADED ===')
      console.log('Current URL:', window.location.href)
      console.log('URL params:', window.location.search)
      
      try {
        const success = await gmailOAuth.handleCallback()
        console.log('Callback result:', success)
        
        if (success) {
          window.location.href = '/'
        } else {
          throw new Error('Failed to connect to Gmail')
        }
      } catch (error) {
        console.error('Gmail OAuth callback error:', error)
        window.location.href = '/'
      }
    }

    handleCallback()
  }, [])

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-900 flex items-center justify-center">
      <div className="bg-white dark:bg-gray-800 p-8 rounded-lg shadow-xl text-center max-w-md">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">
          Connecting to Gmail...
        </h2>
        <p className="text-gray-600 dark:text-gray-400 mb-4">
          Please wait while we connect your Gmail account.
        </p>
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 mx-auto"></div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-4">
          You will be redirected automatically...
        </p>
      </div>
    </div>
  )
}

