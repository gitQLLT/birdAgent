import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod/v4';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

// 解码 HTML 实体
function decode(text = '') {
  const named = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    ensp: ' ', emsp: ' ', middot: '·', hellip: '…', ndash: '–', mdash: '—',
  };
  return String(text).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x'
        ? parseInt(entity.slice(2), 16)
        : parseInt(entity.slice(1), 10);
      return String.fromCodePoint(code);
    }
    return named[entity.toLowerCase()] ?? match;
  });
}

// 去掉 HTML 标签，保留可读文本
function htmlToText(html = '') {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/li)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  return decode(text)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// 用 360 搜索结果页做联网搜索
async function search360(query, count) {
  const res = await fetch(`https://www.so.com/s?q=${encodeURIComponent(query)}`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`搜索服务返回 ${res.status}`);

  const html = await res.text();
  const results = [];

  for (const block of html.split('class="res-list"').slice(1)) {
    const url = block.match(/data-mdurl="([^"]+)"/)?.[1];
    const title = block.match(/<h3[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/)?.[1];
    const summary = block.match(/data-result-summary[^>]*>([\s\S]*?)<\/span>/)?.[1] || '';

    if (!url || !title) continue;

    const item = {
      title: htmlToText(title),
      url: decode(url),
      summary: htmlToText(summary).slice(0, 300),
    };

    if (!results.some((r) => r.url === item.url)) results.push(item);
    if (results.length >= count) break;
  }

  return results;
}

// 用 Bing 搜索结果页做备用搜索
async function searchBing(query, count) {
  const res = await fetch(`https://cn.bing.com/search?q=${encodeURIComponent(query)}`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`搜索服务返回 ${res.status}`);

  const html = await res.text();
  const results = [];

  for (const block of html.split('class="b_algo"').slice(1)) {
    const heading = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1];
    const anchor = heading?.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const summary = block.match(/<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1] || '';

    if (!anchor) continue;

    const item = {
      title: htmlToText(anchor[2]),
      url: decode(anchor[1]),
      summary: htmlToText(summary).slice(0, 300),
    };

    if (!results.some((r) => r.url === item.url)) results.push(item);
    if (results.length >= count) break;
  }

  return results;
}

// 360 被限流时自动换 Bing
async function searchWeb(query, count) {
  for (const provider of [search360, searchBing]) {
    try {
      const results = await provider(query, count);
      if (results.length) return results;
    } catch {
      // 换下一个搜索源
    }
  }
  return [];
}

// 读取网页正文
async function fetchPage(url) {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('只支持 http/https 链接');

  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`网页返回 ${res.status}`);

  const contentType = res.headers.get('content-type') || '';
  const body = await res.text();
  const title = htmlToText(body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const text = contentType.includes('html') ? htmlToText(body) : body.trim();

  return `标题：${title || '无'}\n链接：${res.url}\n\n${text.slice(0, 12000)}`;
}

const server = new McpServer({ name: 'web', version: '1.0.0' });

server.registerTool(
  'search',
  {
    title: '联网搜索',
    description: '联网搜索互联网，适合查询新闻、最新信息或不确定的事实，返回标题、链接和摘要',
    inputSchema: {
      query: z.string().describe('搜索关键词'),
      count: z.number().int().min(1).max(8).optional().describe('返回条数，默认 5'),
    },
  },
  async ({ query, count = 5 }) => {
    try {
      const results = await searchWeb(query, count);
      if (!results.length) {
        return { content: [{ type: 'text', text: `没有找到“${query}”的搜索结果。` }] };
      }

      const text = results
        .map((r, i) => `${i + 1}. ${r.title}\n${r.url}\n${r.summary || '（无摘要）'}`)
        .join('\n\n');

      return { content: [{ type: 'text', text }] };
    } catch (err) {
      return {
        content: [{ type: 'text', text: `联网搜索失败：${err.message}` }],
        isError: true,
      };
    }
  },
);

server.registerTool(
  'fetch_url',
  {
    title: '读取网页',
    description: '读取一个网页的正文内容，适合在搜索后查看结果详情',
    inputSchema: {
      url: z.string().describe('网页地址，例如：https://example.com'),
    },
  },
  async ({ url }) => {
    try {
      return { content: [{ type: 'text', text: await fetchPage(url) }] };
    } catch (err) {
      return {
        content: [{ type: 'text', text: `读取网页失败：${err.message}` }],
        isError: true,
      };
    }
  },
);

await server.connect(new StdioServerTransport());
