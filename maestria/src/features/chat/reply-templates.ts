import { supabase } from '@/lib/supabase';

/**
 * Заготовки ответов мастера — его собственные, а не шаблоны площадки.
 *
 * Мастер отвечает одно и то же по двадцать раз в неделю: «пришлите фото
 * изделия целиком», «сроки от двух недель», «ткань ваша или моя?». Каждый
 * раз он набирает это с телефона заново, и чем чаще набирает, тем короче и
 * суше становится ответ — а первое сообщение решает, останется человек или
 * уйдёт к следующему.
 *
 * Заготовка не отправляется сама: она подставляется в строку ответа, и
 * мастер дописывает имя или деталь. Отправлять готовый текст одним
 * нажатием — быстрый способ ответить не на тот вопрос.
 *
 * Клиент о заготовках не знает: он видит обычное сообщение (см. правило
 * доступа в supabase/MASTER_REPLY_TEMPLATES.sql).
 */

export interface ReplyTemplate {
  id: string;
  text: string;
}

/**
 * Пусто — это и «заготовок нет», и «таблицы нет».
 *
 * Различать их экрану незачем: в обоих случаях показывать нечего. Так
 * переписка продолжает работать на базе, где SQL заготовок ещё не
 * применён, — просто без ряда заготовок, а не с ошибкой во всю ширину.
 */
export async function getReplyTemplates(masterId: string): Promise<ReplyTemplate[]> {
  const { data, error } = await supabase
    .from('master_reply_templates')
    .select('id, text')
    .eq('master_id', masterId)
    .order('created_at');

  if (error || !data) return [];
  return data as ReplyTemplate[];
}

export async function addReplyTemplate(
  masterId: string,
  text: string,
): Promise<{ template: ReplyTemplate | null; error: Error | null }> {
  const clean = text.trim();
  if (!clean) return { template: null, error: new Error('пустая заготовка') };

  const { data, error } = await supabase
    .from('master_reply_templates')
    .insert({ master_id: masterId, text: clean })
    .select('id, text')
    .single();

  if (error || !data) return { template: null, error: (error as Error) ?? new Error('нет данных') };
  return { template: data as ReplyTemplate, error: null };
}

export async function removeReplyTemplate(id: string): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('master_reply_templates').delete().eq('id', id);
  return { error: error as Error | null };
}

/**
 * С чего начать, когда заготовок ещё нет.
 *
 * Пустой экран со строкой «добавьте первую заготовку» перекладывает работу
 * на человека ровно там, где он ещё не понял, зачем она ему. Готовые фразы
 * добавляются одним нажатием и правятся как свои — это предложение, а не
 * набор площадки: ни одна из них не появится у мастера сама.
 *
 * Фразы вежливые и в его голосе, а не служебные: заготовка, звучащая как
 * автоответчик, отпугивает сильнее, чем молчание.
 */
export const TEMPLATE_SUGGESTIONS = [
  'Здравствуйте! Пришлите, пожалуйста, фото изделия целиком и на фигуре.',
  'Ткань ваша или мне закупить? От этого зависят сроки и цена.',
  'Сейчас беру работы в срок от двух недель. Вам к какой дате нужно?',
  'Нужны мерки: обхват груди, талии и бёдер, рост. Их можно заполнить в приложении.',
  'Спасибо! Посмотрю и вернусь с ценой сегодня.',
];
