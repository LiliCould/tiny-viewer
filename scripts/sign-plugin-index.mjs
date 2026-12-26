import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const indexPath = path.join(root, 'plugins', 'index.json');
const keySource = process.env.PLUGIN_CATALOG_SIGNING_KEY;
const keyPath = path.join(root, '.superpowers', 'private', 'plugin-index-signing-key.pem');
const pem = keySource ? keySource.replace(/\n/g, '\n') : readFileSync(keyPath, 'utf8');
const signature = sign(null, readFileSync(indexPath), createPrivateKey(pem)).toString('base64');
writeFileSync(`${indexPath}.sig`, `${signature}\n`, 'utf8');
console.log('signed plugins/index.json');
