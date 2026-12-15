import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { backups, respond } from './backups.js';

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};
const asset = /^\/(?:index\.html|sw\.js|manifest\.json|icon\.svg|(?:js|css|methods|vendor|art)\/[\w/-]+\.[\w]+)$/;

export function journalServer(directory) {
  return createServer(async (req, res) => {
    try {
      const port = req.socket.localPort;
      const hosts = ['127.0.0.1', 'localhost'].map(name => port === 80 ? name : name + ':' + port);
      const { host, origin } = req.headers;
      if (!hosts.includes(host) || (origin && origin !== 'http://' + host)) {
        return respond(res, 403, { error: '仅限本机同源访问' });
      }
      const url = new URL(req.url, 'http://' + host);
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      if (path.startsWith('/api/')) return await backups(req, res, path, directory);
      if (!asset.test(path) || !types[extname(path)] || !['GET', 'HEAD'].includes(req.method)) {
        return respond(res, 404, { error: '没有此页面' });
      }
      let content = await readFile(new URL('..' + path, import.meta.url));
      if (path === '/index.html') content = content.toString().replace('<head>', '<head><meta name="journal-api" content="1">');
      res.writeHead(200, { 'Content-Type': types[extname(path)], 'Cache-Control': 'no-cache' });
      res.end(content);
    } catch (error) {
      if (error.code === 'ENOENT') return respond(res, 404, { error: '文件不存在' });
      console.error(error.code || error.name);
      respond(res, 500, { error: '无法读写文件，请检查本机备份目录' });
    }
  });
}
