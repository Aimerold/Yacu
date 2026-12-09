

const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const SOUND_FILES = ['ringtone.mp3', 'ringback.mp3'];

module.exports = function withCallSounds(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const projectRoot = config.modRequest.projectRoot;

      const sourceDir = path.join(projectRoot, 'assets', 'sounds');
      const targetDir = path.join(
        projectRoot,
        'android',
        'app',
        'src',
        'main',
        'res',
        'raw'
      );

      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      for (const fileName of SOUND_FILES) {
        const sourceFile = path.join(sourceDir, fileName);
        const targetFile = path.join(targetDir, fileName);

        if (!fs.existsSync(sourceFile)) {
          console.warn(`[withCallSounds] Fichier manquant : ${sourceFile}`);
          continue;
        }

        fs.copyFileSync(sourceFile, targetFile);
        console.log(`[withCallSounds] Copié : ${fileName}`);
      }

      return config;
    },
  ]);
};


