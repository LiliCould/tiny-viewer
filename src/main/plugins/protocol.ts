import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PLUGIN_ASSET_PROTOCOL } from '../../shared/constants/plugin';

const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

function notFound(): Response {
  return new Response(null, { status: 404 });
}

export async function handlePluginRequest(
  request: Request,
  pluginsRoot: string,
): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (url.protocol !== `${PLUGIN_ASSET_PROTOCOL}:` || url.hostname !== 'plugin')
      return notFound();
    const segments = url.pathname.split('/').filter(Boolean);
    const [id, version, ...rest] = segments;
    if (!id || !version || rest.length === 0) return notFound();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
      return notFound();
    }
    if (
      rest.some((segment) => segment === '..' || segment.includes('\\') || segment.includes('\0'))
    ) {
      return notFound();
    }
    const base = path.resolve(pluginsRoot, id, version);
    const target = path.resolve(base, ...rest);
    if (!target.startsWith(`${base}${path.sep}`)) return notFound();
    const ext = path.extname(target).toLowerCase();
    const mime = MIME[ext];
    if (!mime) return notFound();
    const data = await readFile(target);
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        'content-type': mime,
        'cache-control': 'no-cache',
        'access-control-allow-origin': '*',
      },
    });
  } catch {
    return notFound();
  }
}
