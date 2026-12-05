// Настройки сборщика: стандартные для Expo плюс одна замена — иконки lucide
// подключаются поштучно (почему — в scripts/babel-lucide-imports.js).
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [require.resolve('./scripts/babel-lucide-imports')],
  };
};
