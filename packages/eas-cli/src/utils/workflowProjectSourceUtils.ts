import { createGzip } from 'node:zlib';
import { pack as tarPack } from 'tar-stream';

import { ExpoGraphqlClient } from '../commandUtils/context/contextUtils/createGraphqlClient';
import { AccountUploadSessionType } from '../graphql/generated';
import { uploadAccountScopedBufferToGCSAsync } from '../uploads';

export async function packProjectTarGzInMemoryAsync(
  entries: ReadonlyArray<readonly [name: string, content: string]>
): Promise<Buffer> {
  const tar = tarPack();
  const gzip = createGzip();
  tar.pipe(gzip);

  const bufferPromise = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    gzip.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    gzip.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    gzip.on('error', reject);
    tar.on('error', reject);
  });

  for (const [name, content] of entries) {
    tar.entry({ name }, content);
  }
  tar.finalize();

  return bufferPromise;
}

export async function packAndUploadWorkflowProjectSourceAsync(
  graphqlClient: ExpoGraphqlClient,
  {
    accountId,
    files,
    prefix,
  }: {
    accountId: string;
    files: ReadonlyArray<{ fileName: string; fileContents: string }>;
    prefix: string;
  }
): Promise<{
  archiveBucketKey: string;
  easJsonBucketKey: string;
  packageJsonBucketKey: string;
}> {
  const easJsonFile = files.find(f => f.fileName === 'eas.json');
  const packageJsonFile = files.find(f => f.fileName === 'package.json');

  const tarball = await packProjectTarGzInMemoryAsync(
    files.map(f => [`${prefix}/${f.fileName}`, f.fileContents] as const)
  );

  const [archiveBucketKey, easJsonBucketKey, packageJsonBucketKey] = await Promise.all([
    uploadAccountScopedBufferToGCSAsync(graphqlClient, {
      type: AccountUploadSessionType.WorkflowsProjectSources,
      accountId,
      buffer: tarball,
    }),
    uploadAccountScopedBufferToGCSAsync(graphqlClient, {
      type: AccountUploadSessionType.WorkflowsProjectSources,
      accountId,
      buffer: Buffer.from(easJsonFile!.fileContents),
    }),
    uploadAccountScopedBufferToGCSAsync(graphqlClient, {
      type: AccountUploadSessionType.WorkflowsProjectSources,
      accountId,
      buffer: Buffer.from(packageJsonFile!.fileContents),
    }),
  ]);

  return { archiveBucketKey, easJsonBucketKey, packageJsonBucketKey };
}
