// Связи строк сметы задаются данными заказа: дочерняя услуга -> изделие.
export function expandRemovedItems(order, labels = []) {
  const available = new Set(order.estimate.items.map(([label]) => label));
  if (!Array.isArray(labels) || labels.some(label => !available.has(label))) throw new Error('Проверьте удаляемые позиции сметы.');
  const removed = new Set(labels);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [child, parent] of Object.entries(order.estimate.itemDependencies ?? {})) {
      if (available.has(child) && removed.has(parent) && !removed.has(child)) { removed.add(child); changed = true; }
    }
  }
  return [...removed];
}

const roots = /жакет|пиджак|брюк|джинс|юбк|плать|сорочк|рубашк|костюм|пальто|блуз|плащ|жилет|куртк|шорт|комбинезон|подклад|срочност|молни/iu;
export function requestedRemovals(order, discussion) {
  const removed = new Set();
  for (const line of discussion.filter(line => line.author === 'Клиент')) {
    if (/если|возможно/iu.test(line.text)) continue;
    for (const clause of line.text.split(/[.!?;,]|\s+но\s+|\s+(?:и\s+)?(?:добав(?:ить|ьте|им)|а\s+добав|но\s+добав)|\s+на\s+/iu)) {
      if (/если|возможно|пока\s+не|не\s+(?:отмен|убира|убер|исключ|сним)|не\s+надо\s+(?:отмен|убир)/iu.test(clause)) continue;
      const cancel = /отмен|убер|убир|исключ|сним|вместо|замен|не\s+(?:нуж|надо|хочу|будем)/iu.test(clause);
      const restore = /верн[её]м|верните|остав|снова\s+добав/iu.test(clause);
      if (!cancel && !restore) continue;
      for (const [label] of order.estimate.items) {
        const root = label.match(roots)?.[0];
        if (!root || !new RegExp(root, 'iu').test(clause)) continue;
        if (cancel) removed.add(label);
        else for (const child of expandRemovedItems(order, [label])) removed.delete(child);
      }
    }
  }
  return expandRemovedItems(order, [...removed]);
}
