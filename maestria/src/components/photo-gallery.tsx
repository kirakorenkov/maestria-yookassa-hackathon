import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { measureOrigin, PhotoViewer, type PhotoOrigin } from '@/components/photo-viewer';
import { useResolvedPhotos } from '@/hooks/use-resolved-photos';
import { makeStyles } from '@/features/theme/theme';

// Ряд миниатюр; нажатие открывает фото на весь экран (общий PhotoViewer).
// Ссылки на фото заказов переводятся в подписанные (приватный бакет) — тем же
// хуком, что и превью в формах: правило одно, значит и место одно.
export function PhotoGallery({ urls }: { urls: string[] }) {
  const styles = useStyles();
  const resolved = useResolvedPhotos(urls);
  const [openUrl, setOpenUrl] = useState<string | null>(null);
  /**
   * Откуда фотография открылась — чтобы она выросла из своей плитки.
   *
   * Меряем по нажатию, а не при отрисовке: ряд миниатюр живёт внутри
   * прокрутки, и координаты, снятые заранее, к моменту нажатия врут ровно
   * на величину прокрутки.
   */
  const [from, setFrom] = useState<PhotoOrigin | null>(null);
  const tiles = useRef<Record<string, View | null>>({});

  if (urls.length === 0) return null;
  const shown = resolved.filter((u): u is string => !!u);

  const open = (uri: string) =>
    measureOrigin(tiles.current[uri], (at) => {
      setFrom(at);
      setOpenUrl(uri);
    });

  return (
    <>
      <View style={styles.row}>
        {shown.map((uri) => (
          <Pressable
            key={uri}
            ref={(node) => {
              tiles.current[uri] = node;
            }}
            onPress={() => open(uri)}
          >
            <Image source={{ uri }} style={styles.thumb} contentFit="cover" />
          </Pressable>
        ))}
      </View>

      <PhotoViewer url={openUrl} from={from} onClose={() => setOpenUrl(null)} />
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 64, height: 64, borderRadius: 8, backgroundColor: P.line },
}));
