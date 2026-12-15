import { homedir } from 'node:os';
import { join } from 'node:path';
import { journalServer } from './app.js';

const directory = process.env.COFFEE_BACKUP_DIR || join(homedir(), '.coffee-journal', 'backups');
const server = journalServer(directory);
server.listen(Number(process.env.PORT || 8080), '127.0.0.1', () => {
  console.log('咖啡手账 http://localhost:' + server.address().port);
  console.log('备份目录 ' + directory);
});
