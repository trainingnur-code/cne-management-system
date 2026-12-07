// Follow local stylesheet imports in actual cascade order for source-contract tests.
const fs = require('node:fs');
const path = require('node:path');
function readUiStyleSource(root = process.cwd()) {
  const active = new Set();
  function expand(file) {
    if (active.has(file)) throw new Error('CSS import cycle: ' + file);
    active.add(file);
    const text = fs.readFileSync(file, 'utf8').replace(/^@import "(\.\/styles\/[^"\n]+)";$/gm, (_, relative) => expand(path.resolve(path.dirname(file), relative)));
    active.delete(file);
    return text;
  }
  return expand(path.join(root, 'src/index.css'));
}
module.exports = {readUiStyleSource};
