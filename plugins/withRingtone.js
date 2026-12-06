


const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

module.exports = function withRingtone(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const projectRoot = config.modRequest.projectRoot;
      const sourceFile = path.join(projectRoot, 'assets', 'sounds', 'ringtone.mp3');
      const targetDir = path.join(projectRoot, 'android', 'app', 'src', 'main', 'res', 'raw');
      const targetFile = path.join(targetDir, 'ringtone.mp3');

      // Créer le dossier raw s'il n'existe pas
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      // Copier le fichier
      if (fs.existsSync(sourceFile)) {
        fs.copyFileSync(sourceFile, targetFile);
      }

      return config;
    },
  ]);
};



