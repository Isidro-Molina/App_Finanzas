const fs = require('fs');
const path = require('path');

const scriptPath = path.resolve(
  __dirname,
  '..',
  'node_modules',
  'expo-modules-jsi',
  'apple',
  'scripts',
  'build-xcframework.sh'
);

if (!fs.existsSync(scriptPath)) {
  process.exit(0);
}

const original = fs.readFileSync(scriptPath, 'utf8');
const target = '    -configuration "$CONFIGURATION" \\\n    -quiet \\\n';
const replacement = '    -configuration "$CONFIGURATION" \\\n';

if (!original.includes(target)) {
  process.exit(0);
}

const updated = original.replace(target, replacement);
fs.writeFileSync(scriptPath, updated, 'utf8');
console.log(
  '[patch-expo-modules-jsi] Removed -quiet flag from build-xcframework.sh (Xcode 27 workaround).'
);
