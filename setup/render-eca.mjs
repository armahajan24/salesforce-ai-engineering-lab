// Renders the External Client App metadata into a temporary SFDX project with the local
// certificate injected, so neither the cert nor the admin's email is committed.
// Usage: node setup/render-eca.mjs <outDir> <contactEmail>
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [outDir, email] = process.argv.slice(2);
const cert = readFileSync('certs/hal-jwt.crt', 'utf8').trim();
const base = path.join(outDir, 'force-app', 'main', 'default');
for (const f of readdirSync('setup/eca-template')) {
  const [folder, file] = f.split('__');
  mkdirSync(path.join(base, folder), { recursive: true });
  const xml = readFileSync(path.join('setup/eca-template', f), 'utf8').replace('__CERTIFICATE__', cert).replace('__CONTACT_EMAIL__', email);
  writeFileSync(path.join(base, folder, file), xml);
}
writeFileSync(path.join(outDir, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '66.0' }));
console.log('rendered ECA metadata into', outDir);
