// Мерки клиента (таблица client_measurements). Все числовые поля — в сантиметрах,
// все необязательные: клиент заполняет постепенно.
export interface Measurements {
  id: string;
  user_id: string;
  height: number | null;
  chest: number | null;
  waist: number | null;
  hips: number | null;
  shoulder_width: number | null;
  arm_length: number | null;
  leg_length: number | null;
  neck: number | null;
  notes: string | null;
  updated_at: string;
}

// Поля мерок для формы: ключ в БД + подпись. Порядок = порядок в форме.
export const MEASUREMENT_FIELDS = [
  { key: 'height', label: 'Рост' },
  { key: 'chest', label: 'Обхват груди' },
  { key: 'waist', label: 'Обхват талии' },
  { key: 'hips', label: 'Обхват бёдер' },
  { key: 'shoulder_width', label: 'Ширина плеч' },
  { key: 'arm_length', label: 'Длина руки' },
  { key: 'leg_length', label: 'Длина ноги' },
  { key: 'neck', label: 'Обхват шеи' },
] as const;

export type MeasurementKey = (typeof MEASUREMENT_FIELDS)[number]['key'];
