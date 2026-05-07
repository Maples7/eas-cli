import { createGunzip } from 'node:zlib';
import { extract as tarExtract } from 'tar-stream';

import { packProjectTarGzInMemoryAsync } from '../workflowProjectSourceUtils';

async function extractTarGzAsync(buffer: Buffer): Promise<Record<string, string>> {
  return await new Promise((resolve, reject) => {
    const entries: Record<string, string> = {};
    const gunzip = createGunzip();
    const extract = tarExtract();

    extract.on('entry', (header, stream, next) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => {
        entries[header.name] = Buffer.concat(chunks).toString('utf8');
        next();
      });
      stream.resume();
    });

    extract.on('finish', () => resolve(entries));
    extract.on('error', reject);
    gunzip.on('error', reject);

    gunzip.pipe(extract);
    gunzip.end(buffer);
  });
}

describe('packProjectTarGzInMemoryAsync', () => {
  it('returns a non-empty Buffer', async () => {
    const result = await packProjectTarGzInMemoryAsync([['project/app.json', '{"expo":{}}']]);
    expect(result).toBeInstanceOf(Buffer);
    expect(result.length).toBeGreaterThan(0);
  });

  it('produces a valid gzip archive (starts with gzip magic bytes)', async () => {
    const result = await packProjectTarGzInMemoryAsync([['project/app.json', '{}']]);
    // gzip magic: 0x1f 0x8b
    expect(result[0]).toBe(0x1f);
    expect(result[1]).toBe(0x8b);
  });

  it('round-trips: all entries are recoverable with correct content', async () => {
    const entries: ReadonlyArray<readonly [string, string]> = [
      ['project/app.json', '{"expo":{"name":"test"}}'],
      ['project/eas.json', '{"build":{}}'],
      ['project/package.json', '{"name":"expo-go"}'],
    ];

    const buffer = await packProjectTarGzInMemoryAsync(entries);
    const extracted = await extractTarGzAsync(buffer);

    for (const [name, content] of entries) {
      expect(extracted[name]).toBe(content);
    }
  });

  it('handles an empty entries list', async () => {
    const result = await packProjectTarGzInMemoryAsync([]);
    expect(result).toBeInstanceOf(Buffer);
    const extracted = await extractTarGzAsync(result);
    expect(Object.keys(extracted)).toHaveLength(0);
  });

  it('preserves entry order', async () => {
    const entries: ReadonlyArray<readonly [string, string]> = [
      ['a.txt', 'first'],
      ['b.txt', 'second'],
      ['c.txt', 'third'],
    ];
    const buffer = await packProjectTarGzInMemoryAsync(entries);
    const extracted = await extractTarGzAsync(buffer);
    expect(extracted['a.txt']).toBe('first');
    expect(extracted['b.txt']).toBe('second');
    expect(extracted['c.txt']).toBe('third');
  });
});
