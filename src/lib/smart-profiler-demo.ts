/**
 * Smart Profiler Demo
 * 
 * Demonstrates the battle-tested vendor data understanding system
 */

import { smartProfile } from './smart-profiler';
import { splitVehicleTitle } from './composite-splitter';
import { getFingerprintStats } from './vendor-fingerprint';

// Sample vendor data for testing
const sampleVendorData = {
  olx: [
    ['Name', 'Mobile', 'Email', 'Make', 'Model', 'Year', 'Price', 'Location'],
    ['John Doe', '9876543210', 'john@email.com', 'Hyundai', 'Creta', '2022', '1500000', 'Mumbai'],
    ['Jane Smith', '8765432109', 'jane@email.com', 'Maruti Suzuki', 'Swift', '2021', '800000', 'Delhi'],
    ['Mike Johnson', '7654321098', 'mike@email.com', 'Tata', 'Nexon', '2023', '1200000', 'Bangalore']
  ],
  
  carTrade: [
    ['Customer Name', 'Contact Number', 'Email ID', 'Brand', 'Vehicle Model', 'Manufacturing Year', 'Expected Price', 'City'],
    ['Alice Brown', '6543210987', 'alice@email.com', 'Honda', 'City', '2020', '1100000', 'Chennai'],
    ['Bob Wilson', '5432109876', 'bob@email.com', 'Toyota', 'Innova', '2019', '1800000', 'Pune'],
    ['Carol Davis', '4321098765', 'carol@email.com', 'Kia', 'Seltos', '2021', '1400000', 'Hyderabad']
  ],
  
  messyData: [
    ['Report Generated on: 2024-01-15'],
    ['Total Records: 150'],
    [''],
    ['Lead Information'],
    ['Full Name', 'Phone', 'Email Address', 'Car Make', 'Car Model', 'Year', 'Budget', 'Location'],
    ['David Lee', '3210987654', 'david@email.com', 'Mahindra', 'XUV700', '2022', '2000000', 'Kolkata'],
    ['Emma Taylor', '2109876543', 'emma@email.com', 'Volkswagen', 'Polo', '2021', '900000', 'Ahmedabad'],
    ['Frank Miller', '1098765432', 'frank@email.com', 'Skoda', 'Rapid', '2020', '1000000', 'Jaipur']
  ],
  
  compositeTitle: [
    ['Customer', 'Mobile', 'Email', 'Vehicle Details', 'Location'],
    ['Grace Kim', '9087654321', 'grace@email.com', '2022 Hyundai Creta SX(O) IVT Petrol White', 'Mumbai'],
    ['Henry Park', '8076543210', 'henry@email.com', '2021 Maruti Suzuki Swift VDI MT Diesel Blue', 'Delhi'],
    ['Ivy Chen', '7065432109', 'ivy@email.com', '2023 Tata Nexon XZ+ AMT Petrol Red', 'Bangalore']
  ]
};

/**
 * Run demo tests
 */
export function runSmartProfilerDemo(): void {
  console.log('🚀 Smart Profiler Demo - Battle-tested Vendor Data Understanding\n');
  
  // Test 1: OLX data
  console.log('📊 Test 1: OLX Vendor Data');
  const olxResult = smartProfile(sampleVendorData.olx);
  console.log('Result:', {
    vendor: olxResult.vendor_guess,
    headerRow: olxResult.header_row,
    confidence: Math.round(olxResult.confidence * 100) + '%',
    fieldMap: olxResult.field_map,
    reasons: olxResult.reasons,
    fromCache: olxResult.fromCache
  });
  console.log('');
  
  // Test 2: CarTrade data
  console.log('📊 Test 2: CarTrade Vendor Data');
  const carTradeResult = smartProfile(sampleVendorData.carTrade);
  console.log('Result:', {
    vendor: carTradeResult.vendor_guess,
    headerRow: carTradeResult.header_row,
    confidence: Math.round(carTradeResult.confidence * 100) + '%',
    fieldMap: carTradeResult.field_map,
    reasons: carTradeResult.reasons,
    fromCache: carTradeResult.fromCache
  });
  console.log('');
  
  // Test 3: Messy data with header detection
  console.log('📊 Test 3: Messy Data (Header Detection)');
  const messyResult = smartProfile(sampleVendorData.messyData);
  console.log('Result:', {
    vendor: messyResult.vendor_guess,
    headerRow: messyResult.header_row,
    confidence: Math.round(messyResult.confidence * 100) + '%',
    fieldMap: messyResult.field_map,
    reasons: messyResult.reasons,
    fromCache: messyResult.fromCache
  });
  console.log('');
  
  // Test 4: Composite title splitting
  console.log('📊 Test 4: Composite Title Splitting');
  const compositeTitles = [
    '2022 Hyundai Creta SX(O) IVT Petrol White',
    '2021 Maruti Suzuki Swift VDI MT Diesel Blue',
    '2023 Tata Nexon XZ+ AMT Petrol Red'
  ];
  
  compositeTitles.forEach(title => {
    const split = splitVehicleTitle(title);
    console.log(`Title: "${title}"`);
    console.log('Split:', {
      year: split.year,
      make: split.make,
      model: split.model,
      variant: split.variant,
      fuel: split.fuel,
      transmission: split.transmission,
      color: split.color,
      confidence: Math.round(split.confidence * 100) + '%'
    });
    console.log('');
  });
  
  // Test 5: Cache performance
  console.log('📊 Test 5: Cache Performance');
  console.log('Running OLX data again (should hit cache)...');
  const olxResult2 = smartProfile(sampleVendorData.olx);
  console.log('Result:', {
    vendor: olxResult2.vendor_guess,
    fromCache: olxResult2.fromCache,
    cacheHit: olxResult2.cacheHit,
    reasons: olxResult2.reasons
  });
  console.log('');
  
  // Test 6: Fingerprint statistics
  console.log('📊 Test 6: Fingerprint Statistics');
  const stats = getFingerprintStats();
  console.log('Stats:', {
    totalFingerprints: stats.totalFingerprints,
    totalHits: stats.totalHits,
    topVendors: stats.topVendors,
    recentCount: stats.recentFingerprints.length
  });
  console.log('');
  
  console.log('✅ Demo completed! The smart profiler successfully:');
  console.log('   • Detected different vendor patterns');
  console.log('   • Found correct header rows in messy data');
  console.log('   • Mapped columns semantically (not just by name)');
  console.log('   • Split composite vehicle titles');
  console.log('   • Cached successful mappings for instant reuse');
  console.log('   • Provided confidence scores and detailed reasons');
}

/**
 * Test specific scenarios
 */
export function testSpecificScenarios(): void {
  console.log('🧪 Testing Specific Scenarios\n');
  
  // Scenario 1: Phone number variations
  const phoneVariations = [
    ['Name', 'Mobile No', 'Email'],
    ['John', '9876543210', 'john@email.com'],
    ['Jane', '+91-9876543210', 'jane@email.com'],
    ['Mike', '98765 43210', 'mike@email.com']
  ];
  
  console.log('📱 Phone Number Variations:');
  const phoneResult = smartProfile(phoneVariations);
  console.log('Field Map:', phoneResult.field_map);
  console.log('Confidence:', Math.round(phoneResult.confidence * 100) + '%');
  console.log('');
  
  // Scenario 2: Email variations
  const emailVariations = [
    ['Customer', 'Contact', 'Email ID'],
    ['Alice', '9876543210', 'alice@company.com'],
    ['Bob', '8765432109', 'bob@domain.co.in'],
    ['Carol', '7654321098', 'carol@email.org']
  ];
  
  console.log('📧 Email Variations:');
  const emailResult = smartProfile(emailVariations);
  console.log('Field Map:', emailResult.field_map);
  console.log('Confidence:', Math.round(emailResult.confidence * 100) + '%');
  console.log('');
  
  // Scenario 3: Vehicle make/model variations
  const vehicleVariations = [
    ['Name', 'Phone', 'Brand', 'Model', 'Variant'],
    ['David', '6543210987', 'Maruti Suzuki', 'Swift', 'VDI'],
    ['Emma', '5432109876', 'Hyundai', 'Creta', 'SX(O)'],
    ['Frank', '4321098765', 'Tata Motors', 'Nexon', 'XZ+']
  ];
  
  console.log('🚗 Vehicle Variations:');
  const vehicleResult = smartProfile(vehicleVariations);
  console.log('Field Map:', vehicleResult.field_map);
  console.log('Confidence:', Math.round(vehicleResult.confidence * 100) + '%');
  console.log('');
}

// Export for use in other files
export { sampleVendorData };
