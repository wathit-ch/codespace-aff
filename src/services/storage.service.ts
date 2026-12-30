import { Storage } from '@google-cloud/storage';

const storage = new Storage();

export interface UploadResult {
  gcsUri: string;
  url: string;
  objectName: string;
}

/**
 * Uploads an MP4 video file to Google Cloud Storage and returns either a public URL
 * (when GCS_PUBLIC_URL=true) or a V4 Signed URL.
 */
export async function uploadVideoToGcs(
  localFilePath: string,
  destinationObjectName: string,
): Promise<UploadResult> {
  const bucketName = process.env.GCS_BUCKET_NAME;
  if (!bucketName) {
    throw new Error('GCS_BUCKET_NAME environment variable is not set');
  }

  const bucket = storage.bucket(bucketName);
  await bucket.upload(localFilePath, {
    destination: destinationObjectName,
    metadata: {
      contentType: 'video/mp4',
      cacheControl: 'public, max-age=31536000',
    },
  });

  const file = bucket.file(destinationObjectName);
  const gcsUri = `gs://${bucketName}/${destinationObjectName}`;
  const usePublicUrl = process.env.GCS_PUBLIC_URL === 'true';

  if (usePublicUrl) {
    const publicUrl = `https://storage.googleapis.com/${bucketName}/${encodeURI(destinationObjectName)}`;
    return {
      gcsUri,
      url: publicUrl,
      objectName: destinationObjectName,
    };
  }

  const expiresHours = Number(process.env.GCS_SIGNED_URL_EXPIRES_HOURS || '168');
  const [signedUrl] = await file.getSignedUrl({
    version: 'v4',
    action: 'read',
    expires: Date.now() + expiresHours * 60 * 60 * 1000,
  });

  return {
    gcsUri,
    url: signedUrl,
    objectName: destinationObjectName,
  };
}
