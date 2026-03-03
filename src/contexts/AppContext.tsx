'use client';

import React, { createContext, useContext, useReducer, ReactNode } from 'react';
import { AppState, FileAnalysis, ProcessingResult, ProcessingConfig } from '@/types';

interface AppContextType {
  state: AppState;
  dispatch: React.Dispatch<AppAction>;
}

type AppAction =
  | { type: 'SET_STEP'; payload: number }
  | { type: 'SET_FILE_UPLOADED'; payload: boolean }
  | { type: 'SET_ANALYSIS_COMPLETE'; payload: boolean }
  | { type: 'SET_PROCESSING_COMPLETE'; payload: boolean }
  | { type: 'SET_UPLOADED_FILENAME'; payload: string }
  | { type: 'SET_FILE_ANALYSIS'; payload: FileAnalysis }
  | { type: 'SET_PROCESSING_RESULT'; payload: ProcessingResult }
  | { type: 'SET_PROCESSING_CONFIG'; payload: ProcessingConfig }
  | { type: 'RESET_STATE' };

const initialState: AppState = {
  current_step: 0,
  file_uploaded: false,
  analysis_complete: false,
  processing_complete: false,
};

function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_STEP':
      return { ...state, current_step: action.payload };
    case 'SET_FILE_UPLOADED':
      return { ...state, file_uploaded: action.payload };
    case 'SET_ANALYSIS_COMPLETE':
      return { ...state, analysis_complete: action.payload };
    case 'SET_PROCESSING_COMPLETE':
      return { ...state, processing_complete: action.payload };
    case 'SET_UPLOADED_FILENAME':
      return { ...state, uploaded_filename: action.payload };
    case 'SET_FILE_ANALYSIS':
      return { ...state, file_analysis: action.payload };
    case 'SET_PROCESSING_RESULT':
      return { ...state, processing_result: action.payload };
    case 'SET_PROCESSING_CONFIG':
      return { ...state, processing_config: action.payload };
    case 'RESET_STATE':
      return initialState;
    default:
      return state;
  }
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(appReducer, initialState);

  return (
    <AppContext.Provider value={{ state, dispatch }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
