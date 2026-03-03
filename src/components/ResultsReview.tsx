'use client';

import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MetricCard } from '@/components/MetricCard';
import { Eye, CheckCircle, AlertTriangle, Search } from 'lucide-react';
import { ProcessingResult } from '@/types';

declare global {
  interface Window {
    __processingResult?: ProcessingResult;
  }
}

interface ResultsReviewProps {
  processingResult?: ProcessingResult;
  onContinue: () => void;
  onBack: () => void;
}

export function ResultsReview({ processingResult, onContinue, onBack }: ResultsReviewProps) {
  const [selectedTab, setSelectedTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [quickFilter, setQuickFilter] = useState<string>('');
  const [editingRow, setEditingRow] = useState<number | null>(null);
  const [editingField, setEditingField] = useState<string>('');
  const [editingValue, setEditingValue] = useState<string>('');

  const result = processingResult || window.__processingResult || {
    total_rows: 0,
    ready_rows: 0,
    review_rows: 0,
    success_rate: 0,
    issues: [],
    normalized_data: [],
    ready_data: [],
    review_data: [],
    dedup_savings: 0,
    used_fallback: false,
  };

  const issueSummary = result.issues.reduce((acc, issue) => {
    acc[issue.code] = (acc[issue.code] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const getIssueDescription = (code: string) => {
    const descriptions: Record<string, string> = {
      MISSING_FIRST_NAME: 'Missing customer first name',
      INVALID_PHONE: 'Invalid phone number format',
      MISSING_MAKE: 'Vehicle make not specified',
      INVALID_EMAIL: 'Invalid email format',
      FUEL_NOT_IN_ENUM: 'Fuel type not recognized',
      TRANSMISSION_NOT_IN_ENUM: 'Transmission type not recognized',
      INVALID_PINCODE: 'Invalid pincode format',
      LOW_CONFIDENCE: 'Low AI confidence score',
    };
    return descriptions[code] || code;
  };

  const filteredData = result.normalized_data.filter((row) => {
    // Search filter
    if (searchTerm) {
      const searchLower = searchTerm.toLowerCase();
      const matchesSearch = Object.values(row).some((value) => String(value).toLowerCase().includes(searchLower));
      if (!matchesSearch) return false;
    }

    // Quick filter
    if (quickFilter) {
      const reasons = row._reasons || [];
      return reasons.includes(quickFilter);
    }

    return true;
  });

  const quickFilters = [
    { code: 'INVALID_PHONE', label: 'Invalid Phone', count: issueSummary.INVALID_PHONE || 0 },
    { code: 'MISSING_MAKE', label: 'Missing Make', count: issueSummary.MISSING_MAKE || 0 },
    { code: 'LOW_CONFIDENCE', label: 'Low Confidence', count: issueSummary.LOW_CONFIDENCE || 0 },
    { code: 'FUEL_NOT_IN_ENUM', label: 'Invalid Fuel', count: issueSummary.FUEL_NOT_IN_ENUM || 0 },
    { code: 'TRANSMISSION_NOT_IN_ENUM', label: 'Invalid Transmission', count: issueSummary.TRANSMISSION_NOT_IN_ENUM || 0 },
    { code: 'INVALID_EMAIL', label: 'Invalid Email', count: issueSummary.INVALID_EMAIL || 0 },
    { code: 'INVALID_PINCODE', label: 'Invalid Pincode', count: issueSummary.INVALID_PINCODE || 0 },
  ].filter(filter => filter.count > 0);

  const handleEditStart = (rowIndex: number, field: string, value: string) => {
    setEditingRow(rowIndex);
    setEditingField(field);
    setEditingValue(String(value));
  };

  const handleEditSave = () => {
    if (editingRow !== null && editingField && result.normalized_data[editingRow]) {
      // Update the data
      (result.normalized_data[editingRow] as any)[editingField] = editingValue;
      
      // Re-validate the row (simplified validation)
      const row = result.normalized_data[editingRow];
      const reasons: string[] = [];
      
      // Basic validation
      if (editingField === 'Mobile Number*' && !/^\d{10}$/.test(editingValue.replace(/\D/g, ''))) {
        reasons.push('INVALID_PHONE');
      }
      if (editingField === 'Email' && editingValue && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editingValue)) {
        reasons.push('INVALID_EMAIL');
      }
      
      // Update confidence based on remaining issues
      const remainingReasons = (row._reasons || []).filter(r => r !== 'INVALID_PHONE' && r !== 'INVALID_EMAIL');
      row._reasons = [...remainingReasons, ...reasons];
      row._confidence_overall = Math.max(0, 1 - (row._reasons.length * 0.08));
      
      // Reset editing state
      setEditingRow(null);
      setEditingField('');
      setEditingValue('');
    }
  };

  const handleEditCancel = () => {
    setEditingRow(null);
    setEditingField('');
    setEditingValue('');
  };

  return (
    <Card className="border border-neutral-200 bg-white text-neutral-900 shadow-xl transition-colors dark:border-white/10 dark:bg-white/4 dark:text-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-neutral-900 dark:text-white">
          <Eye className="h-5 w-5 text-primary" />
          Step 4: Results Review
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <MetricCard title="Total Rows" value={result.total_rows.toLocaleString()} subtitle="processed" status="info" />
          <MetricCard title="Ready to Import" value={result.ready_rows.toLocaleString()} subtitle="clean records" status="success" />
          <MetricCard title="Needs Review" value={result.review_rows.toLocaleString()} subtitle="flagged" status="warning" />
          <MetricCard title="Success Rate" value={`${result.success_rate.toFixed(1)}%`} subtitle="ready / total" status={result.success_rate > 80 ? 'success' : 'warning'} />
        </div>

        {result.dedup_savings && result.dedup_savings > 0 && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 transition-colors dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
            Deduped {result.dedup_savings} duplicate row{result.dedup_savings === 1 ? '' : 's'} before normalization to save AI calls.
          </div>
        )}
        {result.used_fallback && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 transition-colors dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            Deterministic fallback was used for one or more batches due to AI errors. Review flagged rows carefully.
          </div>
        )}

        {Object.keys(issueSummary).length > 0 && (
          <div>
            <h4 className="mb-4 text-lg font-semibold text-neutral-900 dark:text-white">Issue Summary</h4>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {Object.entries(issueSummary).map(([code, count]) => (
                <div key={code} className="flex items-center justify-between rounded-xl border border-neutral-200 bg-neutral-50 p-3 transition-colors dark:border-white/10 dark:bg-black/20">
                  <div>
                    <Badge variant="outline" className="mb-1 border-neutral-300 bg-white text-neutral-700 dark:border-white/20 dark:bg-transparent dark:text-neutral-200">
                      {count} {code}
                    </Badge>
                    <p className="text-sm text-neutral-600 dark:text-neutral-200">{getIssueDescription(code)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="mb-4 flex items-center justify-between">
            <h4 className="text-lg font-semibold text-neutral-900 dark:text-white">Data Review</h4>
            <div className="flex items-center gap-3">
              {/* Quick Filters */}
              {quickFilters.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-neutral-600 dark:text-neutral-300">Quick filters:</span>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      variant={quickFilter === '' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setQuickFilter('')}
                      className="text-xs"
                    >
                      All
                    </Button>
                    {quickFilters.map(filter => (
                      <Button
                        key={filter.code}
                        variant={quickFilter === filter.code ? 'default' : 'outline'}
                        size="sm"
                        onClick={() => setQuickFilter(filter.code)}
                        className="text-xs"
                      >
                        {filter.label} ({filter.count})
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              
              {/* Search */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 transform text-neutral-400 dark:text-neutral-500" />
                <input
                  type="text"
                  placeholder="Search data..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="rounded-lg border border-neutral-300 bg-white py-2 pl-10 pr-4 text-sm text-neutral-800 focus:outline-none focus:ring-2 focus:ring-primary dark:border-white/15 dark:bg-black/40 dark:text-neutral-100"
                />
              </div>
            </div>
          </div>

          <Tabs value={selectedTab} onValueChange={setSelectedTab}>
            <TabsList className="grid w-full grid-cols-3 bg-neutral-100 dark:bg-black/30">
              <TabsTrigger
                value="all"
                className="flex items-center gap-2 text-neutral-600 transition-colors data-[state=active]:bg-[hsl(var(--primary))]/10 data-[state=active]:text-primary dark:text-neutral-200 dark:data-[state=active]:bg-[hsl(var(--primary))]/20"
              >
                <Eye className="h-4 w-4" />
                All ({result.total_rows})
              </TabsTrigger>
              <TabsTrigger
                value="ready"
                className="flex items-center gap-2 text-neutral-600 transition-colors data-[state=active]:bg-[hsl(var(--primary))]/10 data-[state=active]:text-primary dark:text-neutral-200 dark:data-[state=active]:bg-[hsl(var(--primary))]/20"
              >
                <CheckCircle className="h-4 w-4" />
                Ready ({result.ready_rows})
              </TabsTrigger>
              <TabsTrigger
                value="review"
                className="flex items-center gap-2 text-neutral-600 transition-colors data-[state=active]:bg-[hsl(var(--primary))]/10 data-[state=active]:text-primary dark:text-neutral-200 dark:data-[state=active]:bg-[hsl(var(--primary))]/20"
              >
                <AlertTriangle className="h-4 w-4" />
                Review ({result.review_rows})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="all" className="mt-4 text-neutral-700 dark:text-neutral-200">
              <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-white/10 dark:bg-white/5">
                <Table>
                  <TableHeader className="bg-neutral-100 dark:bg-white/10">
                    <TableRow className="text-neutral-600 dark:text-neutral-200">
                      <TableHead>First Name</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Make</TableHead>
                      <TableHead>Model</TableHead>
                      <TableHead>City</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredData.slice(0, 10).map((row, index) => {
                      const hasIssues = result.issues.some((issue) => issue.row_index === index);
                      const isEditing = editingRow === index;
                      return (
                        <TableRow key={index} className="border-neutral-200 text-neutral-700 dark:border-white/10 dark:text-neutral-100">
                          <TableCell className="font-medium">
                            {isEditing && editingField === 'First Name*' ? (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={editingValue}
                                  onChange={(e) => setEditingValue(e.target.value)}
                                  className="rounded border px-2 py-1 text-sm"
                                  autoFocus
                                />
                                <Button size="sm" onClick={handleEditSave}>Save</Button>
                                <Button size="sm" variant="outline" onClick={handleEditCancel}>Cancel</Button>
                              </div>
                            ) : (
                              <span 
                                className="cursor-pointer hover:bg-neutral-100 px-2 py-1 rounded"
                                onClick={() => handleEditStart(index, 'First Name*', row['First Name*'] || '')}
                              >
                                {row['First Name*']}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            {isEditing && editingField === 'Mobile Number*' ? (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={editingValue}
                                  onChange={(e) => setEditingValue(e.target.value)}
                                  className="rounded border px-2 py-1 text-sm"
                                  autoFocus
                                />
                                <Button size="sm" onClick={handleEditSave}>Save</Button>
                                <Button size="sm" variant="outline" onClick={handleEditCancel}>Cancel</Button>
                              </div>
                            ) : (
                              <span 
                                className="cursor-pointer hover:bg-neutral-100 px-2 py-1 rounded"
                                onClick={() => handleEditStart(index, 'Mobile Number*', (row as any)['Mobile Number*'] || '')}
                              >
                                {(row as any)['Mobile Number*']}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            {isEditing && editingField === 'Email' ? (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={editingValue}
                                  onChange={(e) => setEditingValue(e.target.value)}
                                  className="rounded border px-2 py-1 text-sm"
                                  autoFocus
                                />
                                <Button size="sm" onClick={handleEditSave}>Save</Button>
                                <Button size="sm" variant="outline" onClick={handleEditCancel}>Cancel</Button>
                              </div>
                            ) : (
                              <span 
                                className="cursor-pointer hover:bg-neutral-100 px-2 py-1 rounded"
                                onClick={() => handleEditStart(index, 'Email', (row as any)['Email'] || '')}
                              >
                                {(row as any)['Email']}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>{row['Make*']}</TableCell>
                          <TableCell>{row['Model']}</TableCell>
                          <TableCell>{row['City']}</TableCell>
                          <TableCell>
                            {hasIssues ? (
                              <Badge variant="destructive">Issues</Badge>
                            ) : (
                              <Badge variant="outline" className="border-emerald-300 bg-emerald-100 text-emerald-700 dark:border-emerald-400/60 dark:bg-transparent dark:text-emerald-200">
                                Ready
                              </Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>

            <TabsContent value="ready" className="mt-4 text-neutral-700 dark:text-neutral-200">
              <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-white/10 dark:bg-white/5">
                <Table>
                  <TableHeader className="bg-neutral-100 dark:bg-white/10">
                    <TableRow className="text-neutral-600 dark:text-neutral-200">
                      {Object.keys(result.ready_data[0] || {}).map((header) => (
                        <TableHead key={header}>{header}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.ready_data.slice(0, 50).map((row, rowIndex) => (
                      <TableRow key={rowIndex} className="border-neutral-200 dark:border-white/10">
                        {Object.values(row).map((cell, cellIndex) => (
                          <TableCell key={cellIndex}>{cell || '-'}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>

            <TabsContent value="review" className="mt-4 text-neutral-700 dark:text-neutral-200">
              <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-white/10 dark:bg-white/5">
                <Table>
                  <TableHeader className="bg-neutral-100 dark:bg-white/10">
                    <TableRow className="text-neutral-600 dark:text-neutral-200">
                      {Object.keys(result.review_data[0] || {}).map((header) => (
                        <TableHead key={header}>{header}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.review_data.slice(0, 50).map((row, rowIndex) => (
                      <TableRow key={rowIndex} className="border-neutral-200 dark:border-white/10">
                        {Object.values(row).map((cell, cellIndex) => (
                          <TableCell key={cellIndex}>{cell || '-'}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
          </Tabs>
        </div>

        <div className="flex justify-between">
          <Button variant="ghost" onClick={onBack} className="text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10">
            ← Back
          </Button>
          <Button onClick={onContinue} className="bg-primary text-white hover:bg-[#b20710]">
            Continue to Export →
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
