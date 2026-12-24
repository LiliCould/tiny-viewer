import { describe, expect, it } from 'vitest';
import { decodeText, detectEol, encodeText } from '../../src/main/files/encoding';
import { AppError } from '../../src/shared/errors';

function expectUnsupportedEncoding(bytes: Uint8Array): void {
  let caught: unknown;
  try {
    decodeText(bytes);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  expect((caught as AppError).code).toBe('UNSUPPORTED_ENCODING');
}

describe('detectEol', () => {
  it('returns the first line-ending style that appears in the text', () => {
    expect(detectEol('a\r\nb\nc\rd')).toBe('crlf');
    expect(detectEol('a\nb\r\nc\rd')).toBe('lf');
    expect(detectEol('a\rb\nc\r\n')).toBe('cr');
  });

  it('defaults to lf when the text contains no line break or is empty', () => {
    expect(detectEol('')).toBe('lf');
    expect(detectEol('single line')).toBe('lf');
  });
});

describe('encodeText and decodeText', () => {
  it('round-trips UTF-8 without BOM and has no BOM prefix', () => {
    const text = '# 标题\n\nHello 世界\n';
    const bytes = encodeText(text, { encoding: 'utf8', eol: 'lf' });

    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    const decoded = decodeText(bytes);
    expect(decoded).toEqual({ text, encoding: 'utf8', eol: 'lf' });
  });

  it('round-trips UTF-8 with BOM and strips the BOM from returned text', () => {
    const text = '你好，世界\nsecond line';
    const bytes = encodeText(text, { encoding: 'utf8-bom', eol: 'lf' });

    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const decoded = decodeText(bytes);
    expect(decoded).toEqual({ text, encoding: 'utf8-bom', eol: 'lf' });
    expect(decoded.text.startsWith('\uFEFF')).toBe(false);
  });

  it('round-trips UTF-16LE with BOM', () => {
    const text = 'UTF-16LE 文本\nemoji 😀';
    const bytes = encodeText(text, { encoding: 'utf16le', eol: 'lf' });

    expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xfe]);
    const decoded = decodeText(bytes);
    expect(decoded).toEqual({ text, encoding: 'utf16le', eol: 'lf' });
  });

  it('round-trips UTF-16BE with BOM', () => {
    const text = 'UTF-16BE 文本\nemoji 😀';
    const bytes = encodeText(text, { encoding: 'utf16be', eol: 'lf' });

    expect([...bytes.subarray(0, 2)]).toEqual([0xfe, 0xff]);
    const decoded = decodeText(bytes);
    expect(decoded).toEqual({ text, encoding: 'utf16be', eol: 'lf' });
  });

  it('detects CRLF, LF and CR on decode and preserves them on save', () => {
    const crlf = decodeText(Buffer.from('one\r\ntwo\r\n', 'utf8'));
    expect(crlf.eol).toBe('crlf');
    expect(crlf.text).toBe('one\r\ntwo\r\n');
    expect(encodeText(crlf.text, { encoding: 'utf8', eol: 'crlf' }).toString('utf8')).toBe(
      'one\r\ntwo\r\n',
    );

    const lf = decodeText(Buffer.from('one\ntwo\n', 'utf8'));
    expect(lf.eol).toBe('lf');
    expect(encodeText(lf.text, { encoding: 'utf8', eol: 'lf' }).toString('utf8')).toBe(
      'one\ntwo\n',
    );

    const cr = decodeText(Buffer.from('one\rtwo\r', 'utf8'));
    expect(cr.eol).toBe('cr');
    expect(encodeText(cr.text, { encoding: 'utf8', eol: 'cr' }).toString('utf8')).toBe(
      'one\rtwo\r',
    );
  });

  it('normalizes mixed line endings to the requested EOL on encode', () => {
    const mixed = 'a\r\nb\nc\rd';

    expect(encodeText(mixed, { encoding: 'utf8', eol: 'lf' }).toString('utf8')).toBe('a\nb\nc\nd');
    expect(encodeText(mixed, { encoding: 'utf8', eol: 'crlf' }).toString('utf8')).toBe(
      'a\r\nb\r\nc\r\nd',
    );
    expect(encodeText(mixed, { encoding: 'utf8', eol: 'cr' }).toString('utf8')).toBe('a\rb\rc\rd');
  });

  it('preserves UTF-16 encoding and CRLF line endings across decode/encode', () => {
    const original = encodeText('第一行\r\n第二行\r\n', { encoding: 'utf16be', eol: 'crlf' });
    const decoded = decodeText(original);

    expect(decoded).toEqual({
      text: '第一行\r\n第二行\r\n',
      encoding: 'utf16be',
      eol: 'crlf',
    });
    expect(encodeText(decoded.text, decoded).equals(original)).toBe(true);
  });

  it('rejects invalid UTF-8 bytes without silent replacement', () => {
    expectUnsupportedEncoding(Uint8Array.from([0x61, 0xff]));
    expectUnsupportedEncoding(Uint8Array.from([0x61, 0xc3, 0x28]));
    expectUnsupportedEncoding(Uint8Array.from([0x61, 0x62, 0xff, 0xfe]));
    expectUnsupportedEncoding(Uint8Array.from([0xe2, 0x82]));
    expectUnsupportedEncoding(Uint8Array.from([0xed, 0xa0, 0x80]));
    expectUnsupportedEncoding(Uint8Array.from([0xff, 0xfe, 0x61]));
  });

  it('rejects malformed UTF-16 streams with BOM', () => {
    expectUnsupportedEncoding(Uint8Array.from([0xff, 0xfe, 0x61]));
    expectUnsupportedEncoding(Uint8Array.from([0xfe, 0xff, 0xd8, 0x00]));
    expectUnsupportedEncoding(Uint8Array.from([0xff, 0xfe, 0x00, 0xd8]));
    expectUnsupportedEncoding(Uint8Array.from([0xfe, 0xff, 0xdc, 0x00]));
  });
});
