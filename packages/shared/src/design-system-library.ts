import type { Design } from './snapshot';

export type LibraryDesignSystemSampleMode = 'generated' | 'custom';

export type DesignSystemImportExampleKind =
  | 'clamped'
  | 'unsupported'
  | 'unresolved'
  | 'other-theme'
  | 'shadowed'
  | 'skipped';

export interface DesignSystemImportExample {
  kind: DesignSystemImportExampleKind;
  label: string;
  detail: string;
}

export interface DesignSystemImportSummary {
  sourceKind: 'codebase' | 'file' | 'design';
  visitedFiles: number;
  matchedFiles: number;
  truncated: boolean;
  extractedCounts: {
    colors: number;
    typography: number;
    rounded: number;
    spacing: number;
    bodySections: number;
  };
  reportCounts: {
    clamped: number;
    unsupported: number;
    unresolved: number;
    otherThemes: number;
    shadowed: number;
    skippedFiles: number;
  };
  completenessWarnings: string[];
  examples: DesignSystemImportExample[];
}

export interface LibraryDesignSystem {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  category?: string;
  builtin: boolean;
  status: 'draft' | 'ready';
  source: { name: string; url?: string; license?: string; systemId?: string };
  sessionDesignId: string | null;
  workspacePath: string;
  thumbnail: string | null;
  issues: string[];
  sampleMode?: LibraryDesignSystemSampleMode;
  warnings?: string[];
  importSummary?: DesignSystemImportSummary;
}

export interface LibraryDesignSystemDetail {
  system: LibraryDesignSystem;
  designMd: string;
  previewSource: string;
  fingerprint: string;
}

export type ImportDirectoryResult =
  | {
      status: 'imported';
      detail: LibraryDesignSystemDetail;
      summary: DesignSystemImportSummary;
    }
  | {
      status: 'empty';
      directoryName: string;
      analysisToken: string;
      summary: DesignSystemImportSummary;
    }
  | {
      status: 'canceled';
    };

export interface AnalyzeCodebaseResult {
  design: Design;
  systemId: string;
  prompt: string;
  referenceText: string;
}

export interface CreateLibraryDesignSystemInput {
  name: string;
  description?: string;
}

export interface ImportLibraryDesignSystemInput {
  designId?: string;
}
