/**
 * Test Matrix for CYEPRO AI Lead Normalizer
 * 
 * This file contains test scenarios that must pass to ensure the system works correctly
 * across different vendor formats and edge cases.
 */

export interface TestScenario {
  name: string;
  description: string;
  input: any[][];
  expectedVendorGuess: string;
  expectedFieldMap: Record<string, string | null>;
  expectedHeaderRowIndex: number;
  expectedNormalizedOutput?: any[];
}

export const TEST_SCENARIOS: TestScenario[] = [
  {
    name: "OLX Title-Only Format",
    description: "OLX format with composite vehicle title that needs slotting",
    input: [
      ["Name", "Phone", "Vehicle Title"],
      ["John Doe", "9876543210", "2021 Hyundai Creta SX(O) IVT Petrol White"],
      ["Jane Smith", "9876543211", "2022 Maruti Swift VDI Petrol"]
    ],
    expectedVendorGuess: "OLX",
    expectedHeaderRowIndex: 0,
    expectedFieldMap: {
      "first_name": "Name",
      "phone": "Phone", 
      "vehicle_title": "Vehicle Title",
      "make": null,
      "model": null,
      "variant": null,
      "fuel": null,
      "transmission": null,
      "color": null,
      "year": null
    },
    expectedNormalizedOutput: [
      {
        "First Name*": "John",
        "Last Name": "Doe",
        "Mobile Number*": "9876543210",
        "Make*": "Hyundai",
        "Model": "Creta",
        "Variant": "SX(O)",
        "Transmission": "CVT",
        "Fuel": "Petrol",
        "Color": "White",
        "Year": "2021",
        "_confidence_overall": 0.92,
        "_reasons": []
      }
    ]
  },

  {
    name: "CarTrade Split Fields",
    description: "CarTrade format with separate make/model fields and phone with +91",
    input: [
      ["Customer Name", "Contact", "Make", "Model", "Year"],
      ["John Doe", "+91-9876543210", "Hyundai", "Creta", "2021"],
      ["Jane Smith", "9876543211", "Maruti Suzuki", "Swift", "2022"]
    ],
    expectedVendorGuess: "CarTrade",
    expectedHeaderRowIndex: 0,
    expectedFieldMap: {
      "first_name": "Customer Name",
      "phone": "Contact",
      "make": "Make",
      "model": "Model", 
      "year": "Year",
      "vehicle_title": null
    },
    expectedNormalizedOutput: [
      {
        "First Name*": "John",
        "Last Name": "Doe",
        "Mobile Number*": "9876543210",
        "Make*": "Hyundai",
        "Model": "Creta",
        "Year": "2021",
        "_confidence_overall": 0.96,
        "_reasons": []
      }
    ]
  },

  {
    name: "Header Offset Detection",
    description: "File with junk rows before actual header",
    input: [
      ["Company Report", "", ""],
      ["Generated on 2024-01-01", "", ""],
      ["Name", "Phone", "Vehicle"],
      ["John Doe", "9876543210", "2021 Hyundai Creta"],
      ["Jane Smith", "9876543211", "2022 Maruti Swift"]
    ],
    expectedVendorGuess: "Generic",
    expectedHeaderRowIndex: 2,
    expectedFieldMap: {
      "first_name": "Name",
      "phone": "Phone",
      "vehicle_title": "Vehicle",
      "make": null,
      "model": null
    }
  },

  {
    name: "Two Phone Columns",
    description: "File with multiple phone-like columns, should choose the one with valid 10-digit majority",
    input: [
      ["Name", "Primary Phone", "Secondary Phone", "Contact"],
      ["John Doe", "9876543210", "1234567890", "john@email.com"],
      ["Jane Smith", "9876543211", "0987654321", "jane@email.com"]
    ],
    expectedVendorGuess: "Generic",
    expectedHeaderRowIndex: 0,
    expectedFieldMap: {
      "first_name": "Name",
      "phone": "Primary Phone", // Should choose the one with better data
      "email": "Contact",
      "secondary_phone": null // Should leave ambiguous one unmapped
    }
  },

  {
    name: "Ambiguous Model/Variant",
    description: "Should not guess when model/variant is ambiguous, leave empty with reason",
    input: [
      ["Name", "Phone", "Vehicle Info"],
      ["John Doe", "9876543210", "Hyundai Creta/Swift"],
      ["Jane Smith", "9876543211", "Maruti"]
    ],
    expectedVendorGuess: "Generic",
    expectedHeaderRowIndex: 0,
    expectedFieldMap: {
      "first_name": "Name",
      "phone": "Phone",
      "vehicle_title": "Vehicle Info",
      "make": null,
      "model": null,
      "variant": null
    },
    expectedNormalizedOutput: [
      {
        "First Name*": "John",
        "Last Name": "Doe", 
        "Mobile Number*": "9876543210",
        "Make*": "Hyundai",
        "Model": "",
        "Variant": "",
        "_confidence_overall": 0.76,
        "_reasons": ["AMBIGUOUS_TITLE"]
      }
    ]
  },

  {
    name: "Emails in Info Column",
    description: "Detect emails from content analysis, not just header names",
    input: [
      ["Name", "Phone", "Info"],
      ["John Doe", "9876543210", "john.doe@email.com"],
      ["Jane Smith", "9876543211", "jane.smith@company.com"]
    ],
    expectedVendorGuess: "Generic",
    expectedHeaderRowIndex: 0,
    expectedFieldMap: {
      "first_name": "Name",
      "phone": "Phone",
      "email": "Info", // Should detect email pattern in data
      "notes": null
    }
  },

  {
    name: "Invalid Pincode Formats",
    description: "Should reject 5/7 digit pincodes and mark as INVALID_PINCODE",
    input: [
      ["Name", "Phone", "Pincode"],
      ["John Doe", "9876543210", "12345"], // 5 digits - invalid
      ["Jane Smith", "9876543211", "1234567"], // 7 digits - invalid
      ["Bob Wilson", "9876543212", "123456"] // 6 digits - valid
    ],
    expectedVendorGuess: "Generic",
    expectedHeaderRowIndex: 0,
    expectedFieldMap: {
      "first_name": "Name",
      "phone": "Phone",
      "pincode": "Pincode"
    },
    expectedNormalizedOutput: [
      {
        "First Name*": "John",
        "Last Name": "Doe",
        "Mobile Number*": "9876543210",
        "Pincode": "",
        "_confidence_overall": 0.84,
        "_reasons": ["INVALID_PINCODE"]
      },
      {
        "First Name*": "Jane", 
        "Last Name": "Smith",
        "Mobile Number*": "9876543211",
        "Pincode": "",
        "_confidence_overall": 0.84,
        "_reasons": ["INVALID_PINCODE"]
      },
      {
        "First Name*": "Bob",
        "Last Name": "Wilson", 
        "Mobile Number*": "9876543212",
        "Pincode": "123456",
        "_confidence_overall": 0.96,
        "_reasons": []
      }
    ]
  },

  {
    name: "Fuel Type Synonyms",
    description: "Should map fuel type synonyms correctly using domain context",
    input: [
      ["Name", "Phone", "Fuel Type"],
      ["John Doe", "9876543210", "petrol"],
      ["Jane Smith", "9876543211", "diesel"],
      ["Bob Wilson", "9876543212", "ev"],
      ["Alice Brown", "9876543213", "hybrid"]
    ],
    expectedVendorGuess: "Generic",
    expectedHeaderRowIndex: 0,
    expectedFieldMap: {
      "first_name": "Name",
      "phone": "Phone",
      "fuel": "Fuel Type"
    },
    expectedNormalizedOutput: [
      {
        "First Name*": "John",
        "Last Name": "Doe",
        "Mobile Number*": "9876543210",
        "Fuel": "Petrol",
        "_confidence_overall": 0.96,
        "_reasons": []
      },
      {
        "First Name*": "Jane",
        "Last Name": "Smith", 
        "Mobile Number*": "9876543211",
        "Fuel": "Diesel",
        "_confidence_overall": 0.96,
        "_reasons": []
      },
      {
        "First Name*": "Bob",
        "Last Name": "Wilson",
        "Mobile Number*": "9876543212", 
        "Fuel": "Electric",
        "_confidence_overall": 0.96,
        "_reasons": []
      },
      {
        "First Name*": "Alice",
        "Last Name": "Brown",
        "Mobile Number*": "9876543213",
        "Fuel": "Hybrid", 
        "_confidence_overall": 0.96,
        "_reasons": []
      }
    ]
  },

  {
    name: "Transmission Type Mapping",
    description: "Should map transmission synonyms correctly",
    input: [
      ["Name", "Phone", "Transmission"],
      ["John Doe", "9876543210", "Manual"],
      ["Jane Smith", "9876543211", "Automatic"],
      ["Bob Wilson", "9876543212", "iMT"],
      ["Alice Brown", "9876543213", "IVT"]
    ],
    expectedVendorGuess: "Generic",
    expectedHeaderRowIndex: 0,
    expectedFieldMap: {
      "first_name": "Name",
      "phone": "Phone",
      "transmission": "Transmission"
    },
    expectedNormalizedOutput: [
      {
        "First Name*": "John",
        "Last Name": "Doe",
        "Mobile Number*": "9876543210",
        "Transmission": "MT",
        "_confidence_overall": 0.96,
        "_reasons": []
      },
      {
        "First Name*": "Jane",
        "Last Name": "Smith",
        "Mobile Number*": "9876543211", 
        "Transmission": "AT",
        "_confidence_overall": 0.96,
        "_reasons": []
      },
      {
        "First Name*": "Bob",
        "Last Name": "Wilson",
        "Mobile Number*": "9876543212",
        "Transmission": "MT",
        "_confidence_overall": 0.96,
        "_reasons": []
      },
      {
        "First Name*": "Alice",
        "Last Name": "Brown",
        "Mobile Number*": "9876543213",
        "Transmission": "CVT",
        "_confidence_overall": 0.96,
        "_reasons": []
      }
    ]
  },

  {
    name: "Single Token Names",
    description: "Single token names should go to First Name only, Last Name empty",
    input: [
      ["Name", "Phone"],
      ["John", "9876543210"],
      ["Jane", "9876543211"],
      ["Bob Wilson", "9876543212"]
    ],
    expectedVendorGuess: "Generic",
    expectedHeaderRowIndex: 0,
    expectedFieldMap: {
      "first_name": "Name",
      "phone": "Phone"
    },
    expectedNormalizedOutput: [
      {
        "First Name*": "John",
        "Last Name": "",
        "Mobile Number*": "9876543210",
        "_confidence_overall": 0.96,
        "_reasons": []
      },
      {
        "First Name*": "Jane",
        "Last Name": "",
        "Mobile Number*": "9876543211",
        "_confidence_overall": 0.96,
        "_reasons": []
      },
      {
        "First Name*": "Bob",
        "Last Name": "Wilson",
        "Mobile Number*": "9876543212",
        "_confidence_overall": 0.96,
        "_reasons": []
      }
    ]
  }
];

/**
 * Run all test scenarios against the AI parser
 */
export async function runTestMatrix(aiParser: any): Promise<{
  passed: number;
  failed: number;
  results: Array<{
    scenario: string;
    passed: boolean;
    errors: string[];
  }>;
}> {
  const results: Array<{
    scenario: string;
    passed: boolean;
    errors: string[];
  }> = [];

  let passed = 0;
  let failed = 0;

  for (const scenario of TEST_SCENARIOS) {
    try {
      console.log(`Testing scenario: ${scenario.name}`);
      
      // Test profiling
      const profile = await aiParser.callGPTProfile(scenario.input);
      
      const errors: string[] = [];
      
      // Check vendor guess
      if (scenario.expectedVendorGuess && profile.vendor_guess !== scenario.expectedVendorGuess) {
        errors.push(`Vendor guess mismatch: expected ${scenario.expectedVendorGuess}, got ${profile.vendor_guess}`);
      }
      
      // Check header row index
      if (profile.header_row_index !== scenario.expectedHeaderRowIndex) {
        errors.push(`Header row index mismatch: expected ${scenario.expectedHeaderRowIndex}, got ${profile.header_row_index}`);
      }
      
      // Check field map
      if (scenario.expectedFieldMap) {
        for (const [key, expectedValue] of Object.entries(scenario.expectedFieldMap)) {
          const actualValue = profile.field_map[key];
          if (actualValue !== expectedValue) {
            errors.push(`Field map mismatch for ${key}: expected ${expectedValue}, got ${actualValue}`);
          }
        }
      }
      
      const passedScenario = errors.length === 0;
      if (passedScenario) {
        passed++;
      } else {
        failed++;
      }
      
      results.push({
        scenario: scenario.name,
        passed: passedScenario,
        errors
      });
      
    } catch (error) {
      failed++;
      results.push({
        scenario: scenario.name,
        passed: false,
        errors: [`Test execution failed: ${error}`]
      });
    }
  }
  
  return { passed, failed, results };
}

/**
 * Validate that all critical test scenarios pass
 */
export function validateTestMatrix(results: Array<{scenario: string; passed: boolean; errors: string[]}>): boolean {
  const criticalScenarios = [
    "OLX Title-Only Format",
    "CarTrade Split Fields", 
    "Header Offset Detection",
    "Two Phone Columns",
    "Invalid Pincode Formats"
  ];
  
  return criticalScenarios.every(scenarioName => {
    const result = results.find(r => r.scenario === scenarioName);
    return result?.passed === true;
  });
}
