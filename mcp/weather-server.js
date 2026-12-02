import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod/v4';

// WMO 天气代码转中文
const WEATHER = {
  0: '晴', 1: '大部晴朗', 2: '多云', 3: '阴',
  45: '雾', 48: '雾凇',
  51: '小毛毛雨', 53: '毛毛雨', 55: '大毛毛雨',
  56: '冻毛毛雨', 57: '强冻毛毛雨',
  61: '小雨', 63: '中雨', 65: '大雨',
  66: '冻雨', 67: '强冻雨',
  71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
  80: '小阵雨', 81: '阵雨', 82: '强阵雨',
  85: '小阵雪', 86: '强阵雪',
  95: '雷雨', 96: '雷雨伴小冰雹', 99: '雷雨伴大冰雹',
};

const server = new McpServer({ name: 'weather', version: '1.0.0' });

server.registerTool(
  'get_weather',
  {
    title: '查询城市天气',
    description: '查询指定城市的当前天气，例如：北京、上海、广州',
    inputSchema: {
      city: z.string().describe('城市名称，例如：北京'),
    },
  },
  async ({ city }) => {
    try {
      // 1. 城市名转经纬度
      const geo = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=zh&format=json`,
      ).then((res) => res.json());

      if (!geo.results?.length) {
        return { content: [{ type: 'text', text: `没有找到城市：${city}` }] };
      }

      const { name, admin1, country, latitude, longitude } = geo.results[0];

      // 2. 用经纬度查询当前天气
      const weather = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
          '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto',
      ).then((res) => res.json());

      const current = weather.current;
      const location = [name, admin1, country].filter(Boolean).join('，');
      const text =
        `${location}当前天气：${WEATHER[current.weather_code] || '未知'}，` +
        `气温 ${current.temperature_2m}°C，体感 ${current.apparent_temperature}°C，` +
        `湿度 ${current.relative_humidity_2m}%，风速 ${current.wind_speed_10m} km/h。` +
        `更新时间：${current.time}。`;

      return { content: [{ type: 'text', text }] };
    } catch (err) {
      return {
        content: [{ type: 'text', text: `天气查询失败：${err.message}` }],
        isError: true,
      };
    }
  },
);

await server.connect(new StdioServerTransport());
