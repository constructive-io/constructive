const fs = require('node:fs');
const path = require('node:path');

const dist = path.join(__dirname, 'dist');
const manifestPath = path.join(dist, 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

for (const [name, range] of Object.entries(manifest.dependencies)) {
  if (range !== 'workspace:^') continue;
  const dependency = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'node_modules', name, 'package.json'), 'utf8')
  );
  manifest.dependencies[name] = `^${dependency.version}`;
}

delete manifest.scripts;
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
fs.writeFileSync(path.join(dist, 'esm', 'package.json'), '{"type":"module"}\n');
