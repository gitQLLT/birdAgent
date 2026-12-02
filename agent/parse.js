import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import { PDFParse } from 'pdf-parse';

// 从上传文件中提取纯文本
export async function extractText(file) {
  const ext = file.originalname.split('.').pop()?.toLowerCase();
  const buffer = file.buffer;

  if (ext === 'pdf') {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      return result.text;
    } finally {
      await parser.destroy();
    }
  }

  if (ext === 'docx') {
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  if (ext === 'doc') {
    const document = await new WordExtractor().extract(buffer);
    return document.getBody();
  }

  if (['txt', 'md', 'csv', 'json'].includes(ext)) {
    return buffer.toString('utf8');
  }

  throw new Error(`不支持的文件格式：.${ext || '未知'}`);
}
