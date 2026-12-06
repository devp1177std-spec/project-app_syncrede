export interface UploadedFileResult {
  fileKey: string;
  filePath: string;
  publicUrl: string;
  mimetype: string;
  size: number;
}

export interface IStorageProvider {
  upload(
    file: { originalname: string; buffer: Buffer; mimetype: string; size: number },
    subfolder?: string,
  ): Promise<UploadedFileResult>;
  uploadBuffer(
    filename: string,
    buffer: Buffer,
    mimetype: string,
    subfolder?: string,
  ): Promise<UploadedFileResult>;
  getFilePath(fileKey: string): string | null;
  delete(fileKey: string): Promise<boolean>;
  getPublicUrl(fileKey: string): string;
}

