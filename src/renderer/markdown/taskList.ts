const TASK_LINE_PATTERN = /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\])/u;

/** Toggle the task checkbox marker on a 0-based source line; keeps EOL style. */
export function toggleTaskLine(text: string, lineIndex: number): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/u);
  const line = lines[lineIndex];
  if (line === undefined) {
    return text;
  }
  const replaced = line.replace(
    TASK_LINE_PATTERN,
    (_match, prefix: string, mark: string, suffix: string) =>
      `${prefix}${mark === ' ' ? 'x' : ' '}${suffix}`,
  );
  if (replaced === line) {
    return text;
  }
  lines[lineIndex] = replaced;
  return lines.join(eol);
}
