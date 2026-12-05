/**
 * Иконки lucide — поштучно, а не всем набором.
 *
 * `import { Heart } from 'lucide-react-native'` тянет в сборку главный файл
 * пакета, а он перечисляет все 1745 иконок. Сборщик (Metro) неиспользуемое
 * не выбрасывает, и в код сайта попадало около 1,25 МБ иконок, которых нет ни
 * на одном экране, — четверть всего кода. Телефон качал и разбирал их при
 * каждом первом заходе. Используем мы меньше сотни.
 *
 * Этот плагин переписывает такой импорт на файл самой иконки:
 * `import Heart from 'lucide-react-native/dist/esm/icons/heart.mjs'`.
 * Имя файла берём из главного файла пакета, а не выводим из имени иконки:
 * у lucide есть старые имена-синонимы (AlertCircle → circle-alert), и
 * угадывание по буквам на них ломалось бы.
 *
 * Всё, что не иконка (типы, createLucideIcon, LucideProvider), остаётся
 * импортом из пакета как было. Путь `dist/esm/icons/...` закрыт картой
 * exports пакета — его открывает resolveRequest в metro.config.js.
 */
const fs = require('fs');
const path = require('path');

const PKG = 'lucide-react-native';

function loadIconFiles() {
  // package.json пакета закрыт картой exports — идём от главного файла (dist/cjs/…)
  const root = path.resolve(path.dirname(require.resolve(PKG)), '../..');
  const entry = path.join(root, 'dist/esm/lucide-react-native.mjs');
  const text = fs.readFileSync(entry, 'utf8');
  const map = new Map();
  const line = /export \{([^}]+)\} from '\.\/icons\/([^']+)';/g;
  let m;
  while ((m = line.exec(text))) {
    for (const part of m[1].split(',')) {
      const name = part.trim().replace(/^default as /, '');
      if (name) map.set(name, m[2]);
    }
  }
  return map;
}

let files = null;

module.exports = function lucideImports({ types: t }) {
  return {
    name: 'lucide-per-icon-imports',
    visitor: {
      ImportDeclaration(p) {
        if (p.node.source.value !== PKG || p.node.importKind === 'type') return;
        if (!files) files = loadIconFiles();

        const keep = [];
        const icons = [];
        for (const s of p.node.specifiers) {
          const imported = s.type === 'ImportSpecifier' ? s.imported.name ?? s.imported.value : null;
          const file = imported && s.importKind !== 'type' ? files.get(imported) : null;
          if (file) icons.push({ local: s.local.name, file });
          else keep.push(s);
        }
        if (!icons.length) return;

        const replacements = icons.map(({ local, file }) =>
          t.importDeclaration(
            [t.importDefaultSpecifier(t.identifier(local))],
            t.stringLiteral(`${PKG}/dist/esm/icons/${file}`),
          ),
        );
        if (keep.length) {
          p.node.specifiers = keep;
          p.insertAfter(replacements);
        } else {
          p.replaceWithMultiple(replacements);
        }
      },
    },
  };
};
