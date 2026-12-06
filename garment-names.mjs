// Единые названия изделий для состава заказа, цены в переписке и отмены.
// Джинсы — самостоятельное изделие без каталожного тарифа на обычные брюки.
export const customGarments = [
  ['сорочка', /сорочк|рубашк/iu], ['джинсы', /джинс/iu], ['пальто', /пальто/iu], ['блуза', /блуз/iu],
  ['плащ', /плащ/iu], ['жилет', /жилет/iu], ['куртка', /куртк/iu], ['шорты', /шорт/iu], ['комбинезон', /комбинезон/iu],
  ['доставка', /доставк|курьер/iu],
];
export const customGarmentKey = name => customGarments.find(([, pattern]) => pattern.test(name))?.[0] ?? name.toLowerCase();
export const garmentPattern = /костюм[а-яё-]*(?:\s*[-—]?\s*(?:двойк|тройк)[а-яё]*)?|пиджак[а-яё]*|жакет[а-яё]*|брюк[а-яё]*|джинс[а-яё]*|юбк[а-яё]*|плать[а-яё]*|сорочк[а-яё]*|рубашк[а-яё]*|пальто|блуз[а-яё]*|плащ[а-яё]*|жилет[а-яё]*|куртк[а-яё]*|шорт[а-яё]*|комбинезон[а-яё]*|доставк[а-яё]*|курьер[а-яё]*/giu;

export function extraGarmentMentions(text, names) {
  const words = [...text.matchAll(/[а-яё]+/giu)];
  return names.flatMap(name => {
    const stem = name.toLowerCase().replace(/ё/gu, 'е').replace(/[а-я]{1,2}$/u, '');
    if (stem.length < 4) return [];
    const word = words.find(word => word[0].toLowerCase().replace(/ё/gu, 'е').startsWith(stem));
    return word ? [{ key: name, index: word.index, end: word.index + word[0].length }] : [];
  });
}
