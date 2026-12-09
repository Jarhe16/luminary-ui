// Reads a document's text in the browser, so large files never have to be
// uploaded whole. Vercel rejects request bodies over about 4.5 MB, but the
// text of even a very large brochure is a small fraction of its file size.

export const DIRECT_UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024;

export async function extractTextInBrowser(file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase();

  if (ext === 'txt') {
    return await file.text();
  }

  if (ext === 'pdf') {
    const { extractText } = await import('unpdf');
    const { text } = await extractText(new Uint8Array(await file.arrayBuffer()));
    return Array.isArray(text) ? text.join('\n') : text;
  }

  if (ext === 'docx') {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value;
  }

  throw new Error('Unsupported file type: .' + ext);
}
