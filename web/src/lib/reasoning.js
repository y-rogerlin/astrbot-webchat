// AstrBot 对推理模型会把思考内容拼在正文前面：
//   🤔 思考: {reasoning}\n\n────\n{body}
// 这里负责把它拆出来做折叠展示。前缀不匹配时原样返回，保证兼容。
export const REASONING_PREFIX = '🤔 思考:';
export const REASONING_SEPARATOR = '────';

export function parseReasoning(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trimStart();
  if (!trimmed.startsWith(REASONING_PREFIX)) return null;
  const cut = trimmed.indexOf(REASONING_SEPARATOR);
  const reasoning = (
    cut === -1
      ? trimmed.slice(REASONING_PREFIX.length)
      : trimmed.slice(REASONING_PREFIX.length, cut)
  ).trim();
  const body =
    cut === -1
      ? ''
      : trimmed
          .slice(cut + REASONING_SEPARATOR.length)
          .replace(/^[ \t]*\n+/, '')
          .trimStart();
  return { reasoning, body };
}

export function splitReasoning(segments) {
  const list = Array.isArray(segments) ? segments : [];
  const index = list.findIndex(
    (segment) =>
      segment && segment.type === 'text' && parseReasoning(segment.text)
  );
  if (index === -1) return { reasoning: '', segments: list };
  const parsed = parseReasoning(list[index].text);
  const next = [...list];
  if (parsed.body) {
    next[index] = { ...list[index], text: parsed.body };
  } else {
    next.splice(index, 1);
  }
  return { reasoning: parsed.reasoning, segments: next };
}
