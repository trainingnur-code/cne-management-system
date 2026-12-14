// Keep private historical installer attachments in the workspace, not in dist.
const fs = require('node:fs');
const path = require('node:path');
const installer = /^CNE_ZIP[0-9A-Za-z_]+_SINGLE_Exact_Installation_PROMPT(?:_[0-9a-f]+)?\.txt$/;
// Also recognise later release installers and lockfile transfer attachments.
const laterInstaller = /^(?:CNE_V1(?:\.0)?(?:_[A-Za-z0-9.-]+)+|ZIP[0-9]+[A-Za-z0-9_]*|Stage[1-5](?:_Retry[0-9]*)?(?:_[0-9a-f]+)?|CNE_V1_0(?:_[A-Za-z0-9.-]+)*)(?:_[0-9a-f]+)?\.txt$/;
function isInstallerFilename(name) { return installer.test(name) || laterInstaller.test(name); }
function excludeInstallers(outDir) {
  const dir = path.join(outDir, 'assets', 'aistudio');
  if (!fs.existsSync(dir)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
    if (entry.isFile() && isInstallerFilename(entry.name)) {
      fs.unlinkSync(path.join(dir, entry.name));
      removed++;
    }
  }
  return removed;
}
module.exports = {excludeInstallers, isInstallerFilename};
