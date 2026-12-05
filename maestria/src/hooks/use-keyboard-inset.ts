import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * Сколько экрана съела экранная клавиатура — для веба на телефоне.
 *
 * На телефоне приложение живёт в блоке ровно в высоту экрана, и когда
 * браузер поднимает клавиатуру, он не уменьшает этот блок, а надвигает
 * клавиатуру поверх. Строка ответа оказывается под ней: человек пишет
 * вслепую и не видит, что набрал. На своём устройстве это лечит
 * KeyboardAvoidingView, но на вебе он ничего не знает про клавиатуру
 * браузера.
 *
 * Настоящую видимую высоту знает visualViewport — та часть страницы, что
 * реально видна поверх клавиатуры. Разница с высотой окна и есть то, на
 * сколько надо приподнять строку ввода.
 */

/**
 * Ниже этого порога считаем, что клавиатуры нет.
 *
 * Разница в несколько десятков точек возникает и без клавиатуры — от
 * панелей самого браузера, которые появляются и прячутся при прокрутке.
 * Реагировать на них значило бы дёргать строку ввода на каждое движение
 * пальцем. Клавиатура же занимает треть экрана и меньше сотни точек не
 * бывает.
 */
const KEYBOARD_MIN = 120;

export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;

    const measure = () => {
      const hidden = window.innerHeight - vv.height - vv.offsetTop;
      setInset(hidden > KEYBOARD_MIN ? Math.round(hidden) : 0);
    };

    measure();
    vv.addEventListener('resize', measure);
    // Прокрутка нужна не меньше: на iOS клавиатура сдвигает видимую область,
    // не меняя её высоты
    vv.addEventListener('scroll', measure);

    return () => {
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
    };
  }, []);

  return inset;
}
