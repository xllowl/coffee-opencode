import { mkdir, writeFile, rename, readFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseBackup } from '../js/domain/backup.js';

const fileId = /^\d{13}-[a-f0-9-]{36}$/;
const limit = 64 * 1024 * 1024;

export function respond(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function decode(req) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) throw new RangeError();
    chunks.push(chunk);
  }
  return parseBackup(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}

export async function backups(req, res, path, directory) {
  const match = /^\/api\/backups(?:\/([^/]+))?$/.exec(path);
  if (!match || (match[1] && !fileId.test(match[1]))) return respond(res, 404, { error: '备份不存在' });
  const id = match[1];
  if (req.headers['x-coffee-journal'] !== '1') return respond(res, 403, { error: '请从本机手账操作' });

  if (req.method === 'GET' && !id) {
    const files = await readdir(directory).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const ids = files.filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).filter(f => fileId.test(f));
    return respond(res, 200, ids.sort().reverse().map(id => ({ id, createdAt: Number(id.slice(0, 13)) })));
  }
  if (req.method === 'GET' && id) {
    const data = await readFile(join(directory, id + '.json'), 'utf8');
    return respond(res, 200, JSON.parse(data));
  }
  if (req.method === 'POST' && !id) {
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return respond(res, 415, { error: '仅接受 JSON' });
    let data;
    try {
      data = await decode(req);
    } catch (error) {
      if (error instanceof RangeError) return respond(res, 413, { error: '备份超过 64 MiB，请改为导出 JSON' });
      return respond(res, 400, { error: '备份数据格式有误' });
    }
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const key = Date.now() + '-' + randomUUID();
    const temp = join(directory, key + '.tmp');
    try {
      await writeFile(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx', flush: true });
      await rename(temp, join(directory, key + '.json'));
    } catch (error) {
      await unlink(temp).catch(() => {});
      throw error;
    }
    return respond(res, 201, { id: key });
  }
  respond(res, 405, { error: '不支持该操作' });
}
