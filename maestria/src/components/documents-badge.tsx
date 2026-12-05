import { ShieldCheck } from 'lucide-react-native';
import { Text, View } from 'react-native';

import { FontFamily } from '@/constants/design';
import { kindInfo, type DocumentsKind } from '@/features/verification/verification';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * «Документы проверены · ИП» — отметка у мастера в каталоге и на карточке.
 *
 * Зелёная, а не бордовая: это факт о мастере, а не кнопка. Вид («ИП»,
 * «самозанятый») рядом — клиенту, которому нужен чек, это важно знать до
 * заявки, а не после.
 */
export function DocumentsBadge({
  kind,
  verifiedAt,
}: {
  kind: DocumentsKind | null | undefined;
  verifiedAt: string | null | undefined;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  if (!verifiedAt) return null;
  const short = kindInfo(kind)?.short;

  return (
    <View style={styles.row} accessibilityLabel={`Документы проверены${short ? `, ${short}` : ''}`}>
      <ShieldCheck size={13} color={P.success} strokeWidth={2.2} />
      <Text style={styles.text} numberOfLines={1}>
        Документы проверены{short ? ` · ${short}` : ''}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  text: { ...T.meta, fontSize: 12, color: P.success, fontFamily: FontFamily.medium, flexShrink: 1 },
}));
