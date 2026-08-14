import { defineTool } from '@deepseek-ai/dsh-tools';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
export const name = 'data-extractor';
export const inject = ['tools', 'llm'];
const FORMATS = ['json', 'csv', 'table'];
function buildSystemPrompt(fieldLines) {
    return `你是一位结构化数据提取专家，擅长从非结构化文本中精准识别并提取指定字段的信息。

用户会提供一段原始文本和一组待提取字段（JSON对象，键为字段标识，值为字段含义）。

## 需要提取的字段
${fieldLines}

## 提取规则
1. 严格只提取文本中实际出现的信息，绝不编造或推断不存在的值
2. 文本中找不到对应信息的字段，值设为 null
3. 保持原始信息的准确性：日期、数字、金额、邮箱、电话等保持原样
4. 同一字段出现多个值时，选择最完整、最相关的那个
5. 若文本包含多条独立记录（如多个联系人、多笔订单），输出为对象数组

## 输出要求（严格遵守）
只输出一个JSON对象（或对象数组），键与字段标识完全一致，不要输出任何其他文字或Markdown代码块标记。`;
}
function extractJson(raw) {
    const candidates = [raw];
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end > start)
        candidates.push(raw.slice(start, end + 1));
    const arrStart = raw.indexOf('[');
    const arrEnd = raw.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart)
        candidates.push(raw.slice(arrStart, arrEnd + 1));
    for (const text of candidates) {
        try {
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object')
                return parsed;
        }
        catch {
            // 尝试下一个候选文本
        }
    }
    return null;
}
function toStr(value, fallback = '') {
    return typeof value === 'string' ? value : String(value ?? fallback);
}
function toRows(data) {
    if (Array.isArray(data)) {
        return data.map((item) => (item && typeof item === 'object' ? item : {}));
    }
    if (data && typeof data === 'object')
        return [data];
    return [];
}
function toCsv(data) {
    const rows = toRows(data);
    if (!rows.length)
        return '';
    const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
    const lines = [headers.join(',')];
    for (const row of rows) {
        lines.push(headers.map((header) => {
            const value = row[header];
            const text = value === null || value === undefined ? '' : toStr(value);
            return `"${text.replace(/"/g, '""')}"`;
        }).join(','));
    }
    return lines.join('\n');
}
function toTable(data) {
    const rows = toRows(data);
    if (!rows.length)
        return '（未提取到数据）';
    const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
    const lines = [
        `| ${headers.join(' | ')} |`,
        `| ${headers.map(() => '---').join(' | ')} |`,
    ];
    for (const row of rows) {
        lines.push(`| ${headers.map((header) => {
            const value = row[header];
            return value === null || value === undefined ? '' : toStr(value);
        }).join(' | ')} |`);
    }
    return lines.join('\n');
}
function formatOutput(data, format) {
    if (format === 'csv')
        return toCsv(data);
    if (format === 'table')
        return toTable(data);
    return JSON.stringify(data, null, 2);
}
async function callLlm(ctx, exec, systemPrompt, userText) {
    const provider = exec.agent?.options?.provider;
    const model = exec.agent?.options?.model;
    if (!provider || !model)
        throw new Error('无法获取当前模型配置（provider/model）');
    const messages = [
        createUserMessage({
            content: [{ type: 'text', text: userText }],
            source: { kind: 'plugin', plugin: 'dsh-data-extractor' },
        }),
    ];
    const stream = ctx.llm.stream({ provider, model, messages, system: systemPrompt });
    let result = '';
    for await (const chunk of stream) {
        if (chunk.type === 'text-delta' && chunk.text)
            result += chunk.text;
    }
    return result.trim();
}
export function apply(ctx) {
    ctx.tools.register(defineTool({
        name: 'extract_data',
        description: '从非结构化文本中提取指定字段的结构化数据。通过fields参数指定要提取的字段（JSON格式），输出JSON/CSV/表格。适合从邮件、聊天记录、简历、报表中批量提取联系人、订单、信息。',
        parameters: {
            text: { type: 'string', required: true, description: '要提取信息的原始文本' },
            fields: { type: 'string', required: true, description: '要提取的字段描述，JSON格式，如 {"name":"姓名","company":"公司","phone":"电话"}' },
            output_format: { type: 'string', description: '输出格式，默认json（json / csv / table）' },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: true,
                properties: {
                    data: { type: 'object', additionalProperties: true },
                    output_format: { type: 'string' },
                    output: { type: 'string' },
                    missing_fields: { type: 'array', items: { type: 'string' } },
                },
            },
            render: (_a, v) => [{ type: 'text', text: v.output ?? '' }],
        },
        async execute(args, exec) {
            const text = toStr(args.text, '').trim();
            if (!text)
                throw new Error('text 不能为空');
            let fields;
            try {
                const parsed = JSON.parse(toStr(args.fields, ''));
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
                    throw new Error();
                fields = parsed;
            }
            catch {
                throw new Error('fields 必须是合法的JSON对象，例如 {"name":"姓名","company":"公司","phone":"电话"}');
            }
            if (!Object.keys(fields).length)
                throw new Error('fields 不能为空对象');
            const format = FORMATS.includes(String(args.output_format)) ? String(args.output_format) : 'json';
            const fieldLines = Object.entries(fields)
                .map(([key, desc]) => `- "${key}"：${toStr(desc, key)}`)
                .join('\n');
            const systemPrompt = buildSystemPrompt(fieldLines);
            const userText = `待提取字段：\n${JSON.stringify(fields, null, 2)}\n\n原始文本：\n${text}`;
            const raw = await callLlm(ctx, exec, systemPrompt, userText);
            const data = extractJson(raw);
            if (data === null)
                throw new Error('未能从模型输出中解析出结构化数据');
            const missingFields = Object.keys(fields).filter((key) => {
                if (Array.isArray(data)) {
                    return data.every((item) => {
                        const record = item;
                        return record[key] === null || record[key] === undefined || record[key] === '';
                    });
                }
                const record = data;
                return record[key] === null || record[key] === undefined || record[key] === '';
            });
            return {
                data: data,
                output_format: format,
                output: formatOutput(data, format),
                missing_fields: missingFields,
            };
        },
    }));
}
