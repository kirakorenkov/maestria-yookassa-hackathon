import { supabase } from '@/lib/supabase';

import { type Profile, type UserRole } from './types';

export async function getProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, role, full_name, city, avatar_url, created_at, profile_contacts(phone)')
    .eq('id', userId)
    .single();

  // Пока новый SQL не применён, телефон по-прежнему хранится в профиле.
  if (error?.code === 'PGRST200') {
    const legacy = await supabase.from('profiles').select('*').eq('id', userId).single();
    return legacy.error ? null : (legacy.data as Profile | null);
  }
  if (error || !data) return null;
  const { profile_contacts: contact, ...profile } = data as unknown as Omit<Profile, 'phone'> & {
    profile_contacts: { phone: string | null } | null;
  };
  return { ...profile, phone: contact?.phone ?? null };
}

export async function createProfile(
  userId: string,
  role: UserRole,
  fullName: string,
  city: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('profiles').insert({
    id: userId,
    role,
    full_name: fullName,
    city,
  });
  return { error: error as Error | null };
}

/**
 * Поставить или снять фото профиля.
 *
 * `null` — снять: человек имеет право убрать своё лицо с площадки, и до
 * сих пор сделать это можно было только заменой на другое фото.
 */
export async function updateAvatar(
  userId: string,
  avatarUrl: string | null,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('profiles')
    .update({ avatar_url: avatarUrl })
    .eq('id', userId);
  return { error: error as Error | null };
}

/**
 * Сменить роль.
 *
 * Роль выбиралась один раз при регистрации, и ошибиться было необратимо:
 * человек, случайно нажавший «Принимать заказы», не мог заказать пошив.
 *
 * Ничего не удаляем и не переносим: заказы хранят client_id и master_id
 * отдельными колонками, портфолио и отзывы висят на человеке. Поэтому смена
 * роли — это смена того, в каком разделе человек находится, а не переезд
 * данных. Вернулся обратно — всё на месте.
 */
export async function updateRole(userId: string, role: UserRole): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('profiles').update({ role }).eq('id', userId);
  return { error: error as Error | null };
}

/**
 * Обновить личные данные профиля (RLS разрешает править свою строку).
 *
 * Телефон трогаем, только если его передали. Раньше стояло `phone ?? null`,
 * и любая форма, которая про телефон не знает, стирала его молча: мастер
 * сохранял «Мою карточку» — и терял номер, который сам же вписал когда-то.
 * Незаполненное поле и «поля здесь нет» — разные вещи.
 */
export async function updateProfileInfo(
  userId: string,
  fields: { full_name: string; city: string; phone?: string | null },
): Promise<{ error: Error | null }> {
  const { error } = await supabase.rpc('update_my_profile', {
    p_full_name: fields.full_name,
    p_city: fields.city,
    p_phone: fields.phone ?? null,
    p_change_phone: fields.phone !== undefined,
  });
  if (error?.code !== 'PGRST202') return { error: error as Error | null };

  const patch: Record<string, string | null> = {
    full_name: fields.full_name,
    city: fields.city,
  };
  if (fields.phone !== undefined) patch.phone = fields.phone;

  const legacy = await supabase.from('profiles').update(patch).eq('id', userId);
  return { error: legacy.error as Error | null };
}
