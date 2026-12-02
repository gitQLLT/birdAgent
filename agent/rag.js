import { randomUUID } from 'node:crypto';
import { ChromaClient } from 'chromadb';

const client = new ChromaClient({
  host: process.env.CHROMA_HOST || '127.0.0.1',
  port: Number(process.env.CHROMA_PORT || 8000),
});

const DIM = 256;
let collection;

async function getCollection() {
  if (!collection) {
    // 向量由本地哈希函数生成，不需要额外的 embedding 模型或 API Key
    collection = await client.getOrCreateCollection({
      name: 'documents',
      embeddingFunction: null,
    });
  }
  return collection;
}

// 极简哈希向量：中文按字、英文按词，并加入相邻二元组
function embed(text) {
  const vector = new Array(DIM).fill(0);
  const tokens = String(text).toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fa5]/g) || [];
  const features = [...tokens];

  for (let i = 1; i < tokens.length; i++) {
    features.push(tokens[i - 1] + tokens[i]);
  }

  for (const token of features) {
    let hash = 0;
    for (const char of token) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
    vector[hash % DIM] += 1;
  }

  const length = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / length);
}

function splitText(text) {
  const clean = String(text).replace(/\r\n/g, '\n').trim();
  const chunks = [];
  const size = 500;
  const overlap = 50;

  for (let i = 0; i < clean.length; i += size - overlap) {
    const chunk = clean.slice(i, i + size);
    if (chunk.trim()) chunks.push(chunk);
    if (i + size >= clean.length) break;
  }

  return chunks;
}

export async function addDocument(source, text) {
  const chunks = splitText(text);
  if (!chunks.length) return 0;

  const collection = await getCollection();
  await collection.add({
    ids: chunks.map(() => randomUUID()),
    embeddings: chunks.map(embed),
    documents: chunks,
    metadatas: chunks.map((_, index) => ({ source, chunk: index })),
  });

  return chunks.length;
}

export async function searchDocuments(question, count = 3) {
  try {
    const collection = await getCollection();
    const result = await collection.query({
      queryEmbeddings: [embed(question)],
      nResults: count,
    });

    return (result.documents?.[0] || []).map((text, index) => ({
      text,
      source: result.metadatas?.[0]?.[index]?.source || '未知来源',
    }));
  } catch (err) {
    console.error('RAG 检索失败:', err.message);
    return [];
  }
}
