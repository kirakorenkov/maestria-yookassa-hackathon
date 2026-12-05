import { useRoute } from 'expo-router/react-navigation';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { GridWidth, Space } from '@/constants/design';

type HeaderFrame = Pick<ViewStyle, 'maxWidth' | 'alignSelf' | 'paddingHorizontal'>;

const defaultFrame: HeaderFrame = { maxWidth: GridWidth, alignSelf: 'center', paddingHorizontal: Space.lg };
const frames = new Map<string, HeaderFrame>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyHeaders() {
  for (const listener of listeners) listener();
}

export function useHeaderFrame(routeKey: string): HeaderFrame {
  return useSyncExternalStore(subscribe, () => frames.get(routeKey) ?? defaultFrame, () => defaultFrame);
}

/** Шапка и содержимое используют одну раму. Ключ отделяет экраны, оставшиеся в стеке. */
export function useScreenFrame(style: StyleProp<ViewStyle>): void {
  const { key } = useRoute();
  const frame = StyleSheet.flatten(style);
  const { maxWidth, alignSelf } = frame;
  const paddingHorizontal = frame.paddingHorizontal ?? frame.padding ?? 0;

  useLayoutEffect(() => {
    const next = { maxWidth, alignSelf, paddingHorizontal };
    frames.set(key, next);
    notifyHeaders();
    return () => {
      if (frames.get(key) !== next) return;
      frames.delete(key);
      notifyHeaders();
    };
  }, [key, maxWidth, alignSelf, paddingHorizontal]);
}
