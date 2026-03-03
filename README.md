# AI Lead Normalizer - Next.js App

A modern Next.js application that replicates the Streamlit AI lead normalization functionality with an enhanced UI using shadcn/ui. The app handles file uploads, AI-powered data normalization, validation, and export with server-side processing for security and scalability.

## Features

- 🚀 **Modern UI**: Built with Next.js 14, TypeScript, and shadcn/ui
- 🤖 **AI-Powered**: Uses OpenAI GPT-4o-mini for intelligent data profiling and normalization
- 📁 **File Support**: Handles CSV and XLSX files with drag-and-drop upload
- 🔍 **Smart Analysis**: Automatically detects vendor types and field mappings
- ⚡ **Batch Processing**: Efficient parallel processing with progress tracking
- ✅ **Validation**: Comprehensive data validation with issue categorization
- 📊 **Export Options**: Download results in XLSX and JSONL formats
- 📱 **Responsive**: Works on desktop, tablet, and mobile devices

## Tech Stack

- **Frontend**: Next.js 14, React, TypeScript
- **UI Components**: shadcn/ui, Tailwind CSS
- **AI Integration**: OpenAI GPT-4o-mini
- **File Processing**: xlsx, papaparse
- **State Management**: React Context API
- **Styling**: Tailwind CSS with custom animations

## Getting Started

### Prerequisites

- Node.js 18+ 
- npm or yarn
- OpenAI API key

### Installation

1. **Clone and navigate to the project:**
   ```bash
   cd nextjs-app
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Set up environment variables:**
   ```bash
   cp .env.example .env.local
   ```
   
   Edit `.env.local` and add your OpenAI API key:
   ```env
   OPENAI_API_KEY=your_openai_api_key_here
   OPENAI_MODEL=gpt-4o-mini
   ```

4. **Run the development server:**
   ```bash
   npm run dev
   ```

5. **Open your browser:**
   Navigate to [http://localhost:3000](http://localhost:3000)

## Usage

### 5-Step Process

1. **Upload**: Drag and drop your CSV/XLSX file
2. **Analyze**: AI profiles the file structure and detects vendor type
3. **Process**: AI normalizes data in batches with progress tracking
4. **Review**: Review results with issue categorization
5. **Export**: Download clean data in XLSX or JSONL format

### Supported File Types

- **CSV**: Comma-separated values
- **XLSX**: Excel files (2007+)
- **XLS**: Excel files (legacy) - converted to XLSX recommended

### File Requirements

- Maximum file size: 50MB
- Recommended: < 10,000 rows for best performance
- Headers should be visible (no hidden rows/filters)
- Remove passwords or macros before upload

## API Endpoints

### POST /api/upload
Upload and validate files
- **Input**: FormData with file
- **Output**: File metadata and preview data

### POST /api/profile
AI-powered vendor profiling
- **Input**: Preview data from upload
- **Output**: Vendor detection and field mapping

### POST /api/normalize
AI-powered data normalization
- **Input**: Rows data and field mapping
- **Output**: Normalized data with validation issues

## Project Structure

```
src/
├── app/
│   ├── api/                 # API routes
│   │   ├── upload/          # File upload handler
│   │   ├── profile/         # AI profiling
│   │   └── normalize/       # Data normalization
│   ├── globals.css          # Global styles
│   ├── layout.tsx           # Root layout
│   └── page.tsx             # Main app page
├── components/
│   ├── ui/                  # shadcn/ui components
│   ├── ProgressStepper.tsx  # Step navigation
│   ├── UploadZone.tsx       # File upload component
│   └── MetricCard.tsx       # Metrics display
├── contexts/
│   └── AppContext.tsx       # State management
├── lib/
│   ├── ai-parser.ts         # OpenAI integration
│   ├── file-processor.ts    # File parsing utilities
│   ├── normalization.ts     # Data normalization logic
│   ├── validation.ts        # Validation rules
│   └── utils.ts             # Utility functions
└── types/
    └── index.ts             # TypeScript type definitions
```

## Configuration

### Environment Variables

- `OPENAI_API_KEY`: Your OpenAI API key (required)
- `OPENAI_MODEL`: OpenAI model to use (default: gpt-4o-mini)
- `NEXT_PUBLIC_APP_NAME`: Application name
- `NEXT_PUBLIC_MAX_FILE_SIZE`: Maximum file size in bytes
- `NEXT_PUBLIC_MAX_ROWS`: Maximum number of rows to process

### AI Model Configuration

The app uses GPT-4o-mini by default for cost efficiency. You can change this in the environment variables:

```env
OPENAI_MODEL=gpt-4o-mini  # or gpt-4, gpt-3.5-turbo
```

## Development

### Available Scripts

- `npm run dev`: Start development server
- `npm run build`: Build for production
- `npm run start`: Start production server
- `npm run lint`: Run ESLint

### Adding New Components

1. Use shadcn/ui CLI to add components:
   ```bash
   npx shadcn@latest add [component-name]
   ```

2. Create custom components in `src/components/`

### Styling

- Uses Tailwind CSS for styling
- Custom animations and gradients in `globals.css`
- shadcn/ui components for consistent design

## Deployment

### Vercel (Recommended)

1. Push to GitHub
2. Connect to Vercel
3. Add environment variables in Vercel dashboard
4. Deploy

### Other Platforms

1. Build the application:
   ```bash
   npm run build
   ```

2. Deploy the `.next` folder to your hosting platform

3. Ensure environment variables are set

## Troubleshooting

### Common Issues

1. **OpenAI API Key Error**
   - Ensure `OPENAI_API_KEY` is set in `.env.local`
   - Verify the API key is valid and has credits

2. **File Upload Issues**
   - Check file size (max 50MB)
   - Ensure file format is supported (CSV, XLSX)
   - Try with a smaller sample file first

3. **Build Errors**
   - Run `npm install` to ensure all dependencies are installed
   - Check TypeScript errors with `npm run lint`

### Performance Tips

- Use smaller files (< 10,000 rows) for faster processing
- Ensure stable internet connection for AI API calls
- Close other browser tabs to free up memory

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## License

This project is licensed under the MIT License.

## Support

For support, email: data-ops@cyepro.com