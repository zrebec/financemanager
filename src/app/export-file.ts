// Uloženie súboru zálohy (9.2): zdieľanie, ak ho prehliadač vie so súborom; inak stiahnutie.
export interface ExportFileDeps {
  canShare?: (data: { files: File[] }) => boolean;
  share?: (data: { files: File[] }) => Promise<void>;
  download: (file: File) => void;
}

export type ExportFile = (file: { name: string; text: string }) => Promise<boolean>;

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

// share sa volá ešte synchrónne v obsluhe ťuknutia, inak ho prehliadač odmietne.
export function createExportFile(deps: ExportFileDeps): ExportFile {
  return async ({ name, text }) => {
    const { canShare, share, download } = deps;
    const file = new File([text], name, { type: 'application/json' });
    const data = { files: [file] };
    if (share !== undefined && canShare?.(data) === true) {
      try {
        await share(data);
        return true;
      } catch (error) {
        // Zrušenie používateľom nemení nič. Pri inej chybe zdieľania sa súbor stiahne.
        if (isAbort(error)) return false;
      }
    }
    download(file);
    return true;
  };
}
