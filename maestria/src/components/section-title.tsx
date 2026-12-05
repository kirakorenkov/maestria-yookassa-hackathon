import { Stack } from 'expo-router';
import { useWindowDimensions, View } from 'react-native';

import { ScreenHeading } from '@/components/app-header';
import { Space, WideScreen } from '@/constants/design';

/** Один заголовок раздела: на мониторе в содержимом, на телефоне в шапке стека. */
export function SectionTitle({ title, subtitle, right }: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;

  return (
    <>
      <Stack.Screen options={{ title, headerShown: !wide }} />
      {wide ? (
        <View style={{ marginBottom: Space.lg }}>
          <ScreenHeading title={title} subtitle={subtitle} right={right} />
        </View>
      ) : null}
    </>
  );
}
