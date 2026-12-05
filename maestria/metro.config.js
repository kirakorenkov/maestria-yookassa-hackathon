const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

/**
 * Файлы отдельных иконок lucide.
 *
 * Карта exports пакета открывает наружу только главный файл со всеми
 * иконками, и путь `lucide-react-native/dist/esm/icons/heart.mjs` сборщик
 * отклоняет. Нам нужен именно он — иконки подключаются поштучно (см.
 * scripts/babel-lucide-imports.js), поэтому такие пути отдаём файлом
 * напрямую.
 */
const LUCIDE_ICONS = 'lucide-react-native/dist/esm/icons/';
// package.json пакета тоже закрыт картой exports — корень берём от главного файла (dist/cjs/…)
const lucideRoot = path.resolve(path.dirname(require.resolve('lucide-react-native')), '../..');

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith(LUCIDE_ICONS)) {
    return {
      type: 'sourceFile',
      filePath: path.join(lucideRoot, 'dist/esm/icons', moduleName.slice(LUCIDE_ICONS.length)),
    };
  }
  return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
