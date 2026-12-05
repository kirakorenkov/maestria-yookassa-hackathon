import { ScrollView, Text, View } from 'react-native';

import { PageMeta } from '@/components/page-meta';
import { FontFamily, Space } from '@/constants/design';
import { POLICY_VERSION, PRIVACY_POLICY } from '@/features/legal/documents';
import { makeStyles } from '@/features/theme/theme';

/**
 * Политика обработки персональных данных — публичная страница.
 *
 * Должна открываться без входа: человек читает её ДО того, как согласиться,
 * то есть до регистрации. Ссылка на неё стоит у галочки согласия.
 */
export default function PrivacyScreen() {
  const styles = useStyles();

  return (
    <>
      <PageMeta
        title="Политика обработки персональных данных"
        description="Какие данные собирает Maestria, зачем они нужны, кто их видит и как их удалить."
      />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.heading}>Политика обработки персональных данных</Text>
        <Text style={styles.version}>Редакция от {POLICY_VERSION}</Text>

        {PRIVACY_POLICY.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            {section.body.map((p, i) => (
              <Text key={i} style={styles.paragraph}>
                {p}
              </Text>
            ))}
          </View>
        ))}
      </ScrollView>
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  container: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    paddingHorizontal: Space.xl,
    paddingTop: Space.xl,
    paddingBottom: 64,
  },
  heading: { ...T.h1, fontSize: 26 },
  version: { ...T.meta, marginTop: Space.xs },
  section: { marginTop: Space.xxl, gap: Space.md },
  sectionTitle: { ...T.h2, fontSize: 18 },
  paragraph: { ...T.body, fontFamily: FontFamily.regular, color: P.ink2 },
}));
