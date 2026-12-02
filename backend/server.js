import express from 'express';
import multer from 'multer';
import { fileURLToPath } from 'node:url';
import { ask } from '../agent/agent.js';
import { addDocument } from '../agent/rag.js';
import { extractText } from '../agent/parse.js';

const app = express();
app.use(express.json());
app.use(express.static(fileURLToPath(new URL('../front', import.meta.url))));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// 上传文档，提取文本、切分后写入 Chroma
app.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '请选择文件' });

    const text = await extractText(req.file);
    if (!text.trim()) return res.status(400).json({ error: '未从文件中提取到文本' });

    // multipart 文件名默认按 latin1 解码，转回 UTF-8 以支持中文文件名
    const source = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const chunks = await addDocument(source, text);
    res.json({ chunks });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 前端把问题发到这里，后端边生成边返回，每行一个 JSON
app.post('/api/chat', async (req, res) => {
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  try {
    await ask(req.body.question, (text) => {
      res.write(JSON.stringify({ text }) + '\n');
    });
    res.write(JSON.stringify({ done: true }) + '\n');
  } catch (err) {
    res.write(JSON.stringify({ error: err.message }) + '\n');
  } finally {
    res.end();
  }
});

app.use((err, req, res, next) => {
  res.status(500).json({ error: err.message });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`打开 http://localhost:${port}`));
