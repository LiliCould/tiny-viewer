import { AppError } from '../../shared/errors';
import type { Eol, TextEncoding } from '../../shared/types';

export type { Eol, TextEncoding } from '../../shared/types';

export interface DecodedText {
  text: string;
  encoding: TextEncoding;
  eol: Eol;
}

interface EncodeMeta {
  encoding: TextEncoding;
  eol: Eol;
}

const BOM_UTF8 = [0xef, 0xbb, 0xbf] as const;
const BOM_UTF16LE = [0xff, 0xfe] as const;
const BOM_UTF16BE = [0xfe, 0xff] as const;

const EOL_SEQUENCES: Record<Eol, string> = {
  lf: '\n',
  crlf: '\r\n',
  cr: '\r',
};

function startsWithBytes(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.length < prefix.length) {
    return false;
  }
  return prefix.every((value, index) => bytes[index] === value);
}

/** 检测首个出现的换行风格；无换行时默认 lf。 */
export function detectEol(text: string): Eol {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 0x0d) {
      return text.charCodeAt(index + 1) === 0x0a ? 'crlf' : 'cr';
    }
    if (code === 0x0a) {
      return 'lf';
    }
  }
  return 'lf';
}

/** 严格解码：识别 BOM 编码，遇到非法字节序列抛出 UNSUPPORTED_ENCODING。 */
export function decodeText(bytes: Uint8Array): DecodedText {
  let encoding: TextEncoding;
  let payload: Uint8Array;

  if (startsWithBytes(bytes, BOM_UTF8)) {
    encoding = 'utf8-bom';
    payload = bytes.subarray(BOM_UTF8.length);
  } else if (startsWithBytes(bytes, BOM_UTF16LE)) {
    encoding = 'utf16le';
    payload = bytes.subarray(BOM_UTF16LE.length);
  } else if (startsWithBytes(bytes, BOM_UTF16BE)) {
    encoding = 'utf16be';
    payload = bytes.subarray(BOM_UTF16BE.length);
  } else {
    encoding = 'utf8';
    payload = bytes;
  }

  let text: string;
  try {
    if (encoding === 'utf8' || encoding === 'utf8-bom') {
      text = new TextDecoder('utf-8', { fatal: true }).decode(payload);
    } else if (encoding === 'utf16le') {
      if (payload.byteLength % 2 !== 0) {
        throw new TypeError('Odd UTF-16LE byte length');
      }
      text = new TextDecoder('utf-16le', { fatal: true }).decode(payload);
    } else {
      if (payload.byteLength % 2 !== 0) {
        throw new TypeError('Odd UTF-16BE byte length');
      }
      const swapped = new Uint8Array(payload.byteLength);
      for (let index = 0; index < payload.byteLength; index += 2) {
        swapped[index] = payload[index + 1];
        swapped[index + 1] = payload[index];
      }
      text = new TextDecoder('utf-16le', { fatal: true }).decode(swapped);
    }
  } catch (error) {
    throw new AppError('UNSUPPORTED_ENCODING', undefined, error);
  }

  return { text, encoding, eol: detectEol(text) };
}

/** 按指定编码与 EOL 编码文本；保存前统一换行风格。 */
export function encodeText(text: string, meta: EncodeMeta): Buffer {
  const normalized = text.replace(/\r\n|\r|\n/g, EOL_SEQUENCES[meta.eol]);

  if (meta.encoding === 'utf8') {
    return Buffer.from(normalized, 'utf8');
  }
  if (meta.encoding === 'utf8-bom') {
    return Buffer.concat([Buffer.from(BOM_UTF8), Buffer.from(normalized, 'utf8')]);
  }
  if (meta.encoding === 'utf16le') {
    return Buffer.concat([Buffer.from(BOM_UTF16LE), Buffer.from(normalized, 'utf16le')]);
  }

  const le = Buffer.from(normalized, 'utf16le');
  const be = Buffer.allocUnsafe(le.length);
  for (let index = 0; index < le.length; index += 2) {
    be[index] = le[index + 1];
    be[index + 1] = le[index];
  }
  return Buffer.concat([Buffer.from(BOM_UTF16BE), be]);
}
