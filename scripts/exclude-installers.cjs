// Keep private historical installer attachments in the workspace, not in dist.
const fs = require('node:fs');
const path = require('node:path');
const installer = /^CNE_ZIP[0-9A-Za-z_]+_SINGLE_Exact_Installation_PROMPT(?:_[0-9a-f]+)?\.txt$/;
function excludeInstallers(outDir) {
  const dir = path.join(outDir, 'assets', 'aistudio');
  if (!fs.existsSync(dir)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
    if (entry.isFile() && installer.test(entry.name)) {
      fs.unlinkSync(path.join(dir, entry.name));
      removed++;
    }
  }
  return removed;
}
module.exports = {excludeInstallers};
