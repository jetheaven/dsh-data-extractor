# dsh-data-extractor

> DeepSeek Harness 插件：结构化数据提取

## 功能

- 从非结构化文本中提取指定字段（姓名、公司、电话、邮箱、订单号等）
- 支持输出 **JSON / CSV / 表格** 三种格式
- 自动标记**缺失字段**（文本中未出现的信息）
- 支持多条记录提取（如多个联系人、多笔订单，输出为数组）

适合：从邮件、聊天记录、简历、名片、报表文本中批量提取结构化数据。

## 安装

```bash
dsh plugin add dsh-data-extractor
```

或在 DSH profile 的 bundles 中手动添加。

## 使用

对话式：

```
从这段话中提取联系人信息：李雷是XX公司CEO，电话13800000000，邮箱 lilei@example.com
字段：{"name":"姓名","company":"公司","phone":"电话","email":"邮箱"}
```

工具调用：

```json
{
  "name": "extract_data",
  "arguments": {
    "text": "李雷是XX公司CEO，电话13800000000，邮箱 lilei@example.com",
    "fields": "{\"name\":\"姓名\",\"company\":\"公司\",\"phone\":\"电话\",\"email\":\"邮箱\"}",
    "output_format": "json"
  }
}
```

## 参数说明

| 参数 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| text | 是 | - | 要提取信息的原始文本 |
| fields | 是 | - | 字段描述（JSON对象，键为字段标识、值为含义） |
| output_format | 否 | json | json / csv / table |

## 开发

```bash
pnpm install
pnpm run build
```

## License

MIT
