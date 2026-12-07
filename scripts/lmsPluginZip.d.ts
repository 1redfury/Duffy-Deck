export interface ZipEntryInput {
  name: string;
  data: Buffer;
  mtime?: Date;
}

export function createZipBuffer(entries: ZipEntryInput[]): Buffer;

export function buildLmsPluginArchive(
  projectRoot: string,
  distDirOverride?: string
): {
  zipBuffer: Buffer;
  sha1: string;
  fileCount: number;
  version: string;
};

export function buildRadioParadisePluginArchive(
  projectRoot: string
): {
  zipBuffer: Buffer;
  sha1: string;
  fileCount: number;
  version: string;
};

export function buildSmartLibraryPluginArchive(
  projectRoot: string
): {
  zipBuffer: Buffer;
  sha1: string;
  fileCount: number;
  version: string;
};

export function buildRepoXml(options: {
  zipUrl: string;
  sha1: string;
  version?: string;
  rpPlugin?: {
    zipUrl: string;
    sha1: string;
    version?: string;
  };
  smartLibraryPlugin?: {
    zipUrl: string;
    sha1: string;
    version?: string;
  };
}): string;
