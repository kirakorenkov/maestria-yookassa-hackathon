import { type PortfolioPreview } from './masters';
import { type MasterCard } from './types';

/**
 * Карта мастеров — только для веба.
 *
 * На телефоне её нет намеренно: Яндекс.Карты в React Native требуют
 * нативной сборки (`react-native-yamap`), а приложение пока собирается без
 * неё. Городить это ради одной кнопки рано — в приложении человек и так
 * видит станцию в карточке, а карта нужна тем, кто выбирает мастера
 * «поближе к дому» с компьютера.
 *
 * Реализация лежит рядом в `MastersMap.web.tsx`: сборщик подставит её для
 * веба, а сюда попадёт натив, где мы просто ничего не рисуем.
 */
export function MastersMap(_props: {
  masters: MasterCard[];
  previews?: Record<string, PortfolioPreview>;
  onOpenMaster: (id: string) => void;
}): React.ReactElement | null {
  return null;
}
