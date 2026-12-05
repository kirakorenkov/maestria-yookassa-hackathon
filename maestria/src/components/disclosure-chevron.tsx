import { ChevronDown } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Animated, Platform, View } from 'react-native';

import { useReducedMotion } from '@/components/motion';

export function DisclosureChevron({ open, color }: { open: boolean; color: string }) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(open ? 1 : 0));

  useEffect(() => {
    if (Platform.OS === 'web' || reduced) return;
    const animation = Animated.timing(progress, {
      toValue: open ? 1 : 0,
      duration: 160,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [open, progress, reduced]);

  const icon = <ChevronDown size={16} color={color} strokeWidth={2} />;
  if (Platform.OS === 'web') {
    return <View {...{ dataSet: { disclosure: open ? 'open' : 'closed' } }}>{icon}</View>;
  }

  return (
    <Animated.View style={{
      transform: [{
        rotate: reduced
          ? (open ? '180deg' : '0deg')
          : progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }),
      }],
    }}>
      {icon}
    </Animated.View>
  );
}
