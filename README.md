# 小型智能问答系统

一个最小可运行的智能问答示例：

- `front/`：HTML 页面，包含文档上传、输入框和回答框
- `backend/`：Node.js + Express，提供聊天流式接口和文档上传接口
- `agent/`：LangChain Agent，通过 MCP 调用天气、联网搜索和网页读取工具，并保存最近 5 轮对话
- `agent/rag.js`：文档切分、哈希向量和 Chroma 读写
- `agent/parse.js`：PDF、Word、TXT 等文档的文本提取
- `mcp/`：本地 MCP 服务，包括天气服务 `weather-server.js` 和网页服务 `web-server.js`
- `skills/`：Agent Skill，包含客服口吻和价格分析统计规范

## 运行

```bash
npm install
```

在项目根目录创建 `.env`（没有时可执行 `cp .env.example .env`），填入你的 `DEEPSEEK_API_KEY`。

先启动 Chroma 向量数据库：

```bash
npm run chroma
```

当前工作区已创建 `.venv` 并安装 Chroma。换环境时需要 Python 3.10+ 重新安装：

```bash
python3 -m venv .venv
.venv/bin/pip install chromadb
```

也可以用自己的 Chroma 服务或 Docker，只要地址是 `127.0.0.1:8000`。

另开一个终端启动应用：

```bash
npm start
```

浏览器访问 <http://localhost:3000>，上传文档后即可提问。

修改代码后需要重启服务，MCP 工具、RAG 和流式接口才会重新加载。

试试问：

```text
北京现在天气怎么样？
最近 AI 领域有什么新闻？
帮我搜索 LangChain MCP 的教程
打开 https://example.com 并总结
一件商品原价 299 元，打 8 折，买 3 件一共多少钱？
```

## 最小 RAG

- 前端可上传 `.pdf`、`.doc`、`.docx`、`.txt`、`.md`、`.csv`、`.json`，单文件上限 10MB
- 后端先用 `pdf-parse` 解析 PDF，用 `mammoth` / `word-extractor` 解析 Word，再按约 500 字切块、50 字重叠，写入 Chroma 的 `documents` collection
- 使用本地 256 维哈希向量，不依赖额外的 embedding 模型或 API Key
- 每次提问先检索最相关的 3 个片段，再注入 Agent 提示词
- 回答会注明资料文件名

扫描版 PDF 需要 OCR，当前未做 OCR；哈希向量只做基础的字符/词重合检索，不追求语义准确率，符合“最小 RAG”的定位。

## MCP 工具

| 服务 | 工具 | 说明 |
| --- | --- | --- |
| 天气 | `weather_get_weather` | 查询城市当前天气，数据来自 Open-Meteo，无需 Key |
| 网页 | `web_search` | 联网搜索，返回标题、链接和摘要 |
| 网页 | `web_fetch_url` | 读取指定网页的正文内容 |

天气和网页 MCP 服务都会随应用以 stdio 方式自动启动，不需要单独运行。搜索使用 360/Bing 的公开结果页，频繁调用可能被限流；生产环境建议替换为带 Key 的搜索 API。

## Agent Skills

应用启动时会读取 `skills/` 下的 Skill 文件，去掉 YAML 元信息后注入 Agent 的系统提示词。

| Skill | 触发条件 | 作用 |
| --- | --- | --- |
| `customer-service` | 所有回答 | 客服口吻和统一回答模板 |
| `price-analysis` | 涉及价格、金额、费用、折扣、预算、成本、统计等金钱内容 | 结构化价格计算、折扣、涨跌幅、均价和方案对比 |

价格 Skill 只在金钱相关问题时执行，非金钱问题仍使用普通客服回答。两个 Skill 都要求：

- 使用“您”，语气礼貌、耐心、专业
- 不编造价格、来源、时效或处理结果
- 涉及实时行情时先搜索核实并保留来源

修改 Skill 后需要重启服务。

## 流式输出

`POST /api/chat` 返回 NDJSON 流（`application/x-ndjson`），每行一个 JSON：

```text
{"text":"模型生成的片段"}
{"done":true}
{"error":"错误信息"}
```

前端边接收边把 `text` 追加到回答框，首字到达后立即显示，不用等完整回答。

## 短期记忆

对话历史保存在进程内存中，只保留最近 5 轮，重启服务后清空。

## 配置

| 变量 | 说明 |
| --- | --- |
| `DEEPSEEK_API_KEY` | 必填，DeepSeek API Key |
| `DEEPSEEK_MODEL` | 可选，默认 `deepseek-chat` |
| `DEEPSEEK_BASE_URL` | 可选，默认 `https://api.deepseek.com` |
| `CHROMA_HOST` | 可选，默认 `127.0.0.1` |
| `CHROMA_PORT` | 可选，默认 `8000` |

> 需要 Node.js 20.16 或更高版本。Chroma 服务未启动时聊天仍可用，但文档上传会失败。
